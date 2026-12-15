import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { CloudinaryService } from '../common/cloudinary.service';
import { Prisma, Role } from '@prisma/client';
import { PaymentsService } from '../payments/payments.service';
import { AuditLogService } from '../audit/audit-log.service';
import {
  PUBLIC_IN_STOCK_PRODUCT_WHERE,
  PUBLIC_PRODUCT_STATUSES,
  PUBLIC_PRODUCT_STATUS_FILTER,
  PUBLIC_PRODUCT_WHERE,
  isPubliclyVisibleProduct,
} from './product-visibility';
import {
  attachProductSlugs,
  buildBaseProductSlug,
  buildProductSlug,
  isUuid,
} from './product-slug';
import {
  findSubcategoryDefinition,
  normalizeProductAttributes,
} from './category-taxonomy';
import { liveOrderItemFilter } from './product-order-guard';
import {
  canStoreReceiveOrders,
  resolveShopAvailability,
} from '../store/shop-availability';
import {
  applyCatalogProduct,
  parseSizeStocks,
} from '../category/catalog-apply';
import { assertPublicUrlSyntax } from '../common/network/safe-fetch.util';

type Decimal = Prisma.Decimal;
const Decimal = Prisma.Decimal;

function normalizeTextInput(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

function normalizeTags(tags: string[] = []): string[] {
  const seen = new Set<string>();
  const normalized: string[] = [];

  for (const rawTag of tags) {
    const tag = normalizeTextInput(rawTag);
    const key = tag.toLowerCase();
    if (!tag || seen.has(key)) {
      continue;
    }
    seen.add(key);
    normalized.push(tag);
  }

  return normalized;
}

export interface RankableSellerShape {
  id?: string | null;
  user?: {
    is_pro?: boolean | null;
    pro_expires_at?: Date | string | null;
    is_verified?: boolean | null;
  } | null;
}

export interface RankableProductShape {
  id: string;
  seller_id?: string | null;
  is_featured?: boolean | null;
  quantity_available?: number | null;
  created_at?: Date | string | null;
  seller?: RankableSellerShape | null;
}

export function isActiveProSeller(
  seller: RankableSellerShape | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!seller?.user?.is_pro) return false;
  if (!seller.user.pro_expires_at) return true;
  const expiresAt =
    seller.user.pro_expires_at instanceof Date
      ? seller.user.pro_expires_at
      : new Date(seller.user.pro_expires_at);
  return !Number.isNaN(expiresAt.getTime()) && expiresAt > now;
}

function toCreatedTimestamp(value: Date | string | null | undefined): number {
  if (!value) return 0;
  const d = value instanceof Date ? value : new Date(value);
  const ts = d.getTime();
  return Number.isNaN(ts) ? 0 : ts;
}

function compareWithinPool<T extends RankableProductShape>(a: T, b: T): number {
  const featDiff =
    Number(Boolean(b.is_featured)) - Number(Boolean(a.is_featured));
  if (featDiff !== 0) return featDiff;

  const timeDiff =
    toCreatedTimestamp(b.created_at) - toCreatedTimestamp(a.created_at);
  if (timeDiff !== 0) return timeDiff;

  return String(a.id).localeCompare(String(b.id));
}

function spreadBySellerRoundRobin<T extends RankableProductShape>(
  sortedPool: T[],
): T[] {
  if (sortedPool.length <= 1) return sortedPool;

  const buckets = new Map<string, T[]>();
  for (const item of sortedPool) {
    const sellerKey = String(item.seller_id || item.seller?.id || item.id);
    const list = buckets.get(sellerKey);
    if (list) {
      list.push(item);
    } else {
      buckets.set(sellerKey, [item]);
    }
  }

  if (buckets.size <= 1) return sortedPool;

  const queues = Array.from(buckets.values());
  const diversified: T[] = [];
  let pass = 0;
  while (diversified.length < sortedPool.length) {
    let addedInPass = false;
    for (const queue of queues) {
      if (pass < queue.length) {
        diversified.push(queue[pass]);
        addedInPass = true;
      }
    }
    if (!addedInPass) break;
    pass++;
  }

  return diversified;
}

function interleaveStockTier<T extends RankableProductShape>(
  tierItems: T[],
  now: Date,
  proBatchSize: number,
): T[] {
  if (tierItems.length <= 1) return [...tierItems];

  const proPool: T[] = [];
  const standardPool: T[] = [];

  for (const item of tierItems) {
    if (isActiveProSeller(item.seller, now) || Boolean(item.is_featured)) {
      proPool.push(item);
    } else {
      standardPool.push(item);
    }
  }

  proPool.sort(compareWithinPool);
  standardPool.sort(compareWithinPool);

  const diversifiedPro = spreadBySellerRoundRobin(proPool);
  const diversifiedStandard = spreadBySellerRoundRobin(standardPool);

  const batch = Math.max(1, Math.floor(proBatchSize));
  const result: T[] = [];
  let pIdx = 0;
  let sIdx = 0;

  while (pIdx < diversifiedPro.length || sIdx < diversifiedStandard.length) {
    for (let k = 0; k < batch && pIdx < diversifiedPro.length; k++) {
      result.push(diversifiedPro[pIdx++]);
    }
    if (sIdx < diversifiedStandard.length) {
      result.push(diversifiedStandard[sIdx++]);
    }
  }

  return result;
}

/**
 * Deterministic Pro-first interleaved discovery ranking:
 * - In-stock items always rank ahead of out-of-stock items.
 * - Within each stock tier, active Pro sellers' products (plus boosted `is_featured` items)
 *   lead in a deterministic `proBatchSize : 1` mix (default `3 : 1`) with other sellers'
 *   products, using per-seller round-robin diversity so a single seller doesn't monopolize
 *   consecutive slots.
 */
export function interleaveProFirstProducts<T extends RankableProductShape>(
  items: T[],
  now: Date = new Date(),
  proBatchSize = 3,
): T[] {
  if (items.length <= 1) return [...items];

  const inStockItems: T[] = [];
  const outOfStockItems: T[] = [];

  for (const item of items) {
    const qty =
      typeof item.quantity_available === 'number' ? item.quantity_available : 1;
    if (qty > 0) {
      inStockItems.push(item);
    } else {
      outOfStockItems.push(item);
    }
  }

  return [
    ...interleaveStockTier(inStockItems, now, proBatchSize),
    ...interleaveStockTier(outOfStockItems, now, proBatchSize),
  ];
}

@Injectable()
export class ProductService {
  constructor(
    private prisma: PrismaService,
    private cloudinaryService: CloudinaryService,
    private paymentsService: PaymentsService,
    private auditLogs: AuditLogService,
  ) {}

  async createProduct(
    userId: string,
    dto: CreateProductDto,
    images: Express.Multer.File[],
    video?: Express.Multer.File,
  ) {
    // 1. Get seller profile
    const seller = await this.prisma.sellerProfile.findUnique({
      where: { user_id: userId },
    });

    if (!seller) {
      throw new NotFoundException(
        'Seller profile not found. Please create a store first.',
      );
    }

    const normalizedTitle = normalizeTextInput(dto.title);
    const normalizedTags = normalizeTags(dto.tags || []);

    const existingProduct = await this.prisma.product.findFirst({
      where: {
        seller_id: seller.id,
        title: {
          equals: normalizedTitle,
          mode: 'insensitive',
        },
      },
      select: { id: true },
    });

    if (existingProduct) {
      throw new BadRequestException(
        'You already have a product with this title. Please use a different title.',
      );
    }

    if (dto.is_featured === 'true') {
      throw new BadRequestException(
        'Hot Sales requires payment. Create the product first, then initialize Hot Sales payment.',
      );
    }

    // 2. Upload images (Max 3, <= 10 MB each) and optional video in parallel to Cloudinary
    if (images.length > 3) {
      throw new BadRequestException('Maximum 3 images allowed');
    }
    const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
    for (const file of images) {
      if (file.size > MAX_IMAGE_BYTES) {
        throw new BadRequestException(
          'Each product photo must be 10 MB or smaller.',
        );
      }
    }
    if (video) {
      const MAX_VIDEO_BYTES = 60 * 1024 * 1024;
      if (video.size > MAX_VIDEO_BYTES) {
        throw new BadRequestException('Product video is too large. Max 60MB.');
      }
    }

    const [uploadedImages, video_url] = await Promise.all([
      Promise.all(
        images.map((file) =>
          this.cloudinaryService
            .uploadImage(file, 'products', { quality: 'auto' })
            .then((res) => res.secure_url),
        ),
      ),
      video
        ? this.cloudinaryService
            .uploadVideo(video, 'products')
            .then((res) => res.secure_url)
            .catch((err: any) => {
              const message = (err && err.message) || '';
              if (
                message.toLowerCase().includes('file size too large') ||
                message.toLowerCase().includes('timeout')
              ) {
                throw new BadRequestException(
                  'Product video is too large or processing failed. Max 60MB.',
                );
              }
              throw err;
            })
        : Promise.resolve(undefined),
    ]);
    const image_urls: string[] = uploadedImages;

    // 5. Parse & normalize structured attributes (subcategory, dimensions, weight, color, material, warranty, sku)
    let rawAttributes: unknown = {};
    if (dto.attributes) {
      try {
        rawAttributes =
          typeof dto.attributes === 'string'
            ? JSON.parse(dto.attributes)
            : dto.attributes;
      } catch (err) {
        console.warn('Failed to parse product attributes', err);
      }
    }
    const parsedAttributes = normalizeProductAttributes(
      rawAttributes,
      dto.category,
      {
        title: normalizedTitle,
        description: dto.description,
        tags: normalizedTags,
      },
    );

    // 6. Validate & normalize original_price
    let originalPriceCreate: Decimal | null | undefined = undefined;
    if (dto.original_price !== undefined) {
      if (dto.original_price === '' || dto.original_price === null) {
        originalPriceCreate = null;
      } else {
        const op = new Decimal(dto.original_price);
        const pr = new Decimal(dto.price);
        if (op.lessThanOrEqualTo(pr)) {
          throw new BadRequestException(
            'original_price must be greater than price',
          );
        }
        originalPriceCreate = op;
      }
    }

    let sanitizedSourceUrl: string | null = null;
    if (dto.source_url?.trim()) {
      try {
        sanitizedSourceUrl = assertPublicUrlSyntax(
          dto.source_url.trim(),
        ).toString();
      } catch {
        sanitizedSourceUrl = null;
      }
    }

    // 7. Create product
    const product = await this.prisma.product.create({
      data: {
        seller_id: seller.id,
        title: normalizedTitle,
        description: dto.description,
        price: new Decimal(dto.price) as any,
        original_price: originalPriceCreate as any,
        currency: dto.currency || 'GHS',
        condition: dto.condition || 'new',
        quantity_available: dto.quantity_available
          ? parseInt(dto.quantity_available, 10)
          : 1,
        status: dto.status || 'draft',
        category: dto.category,
        brand: dto.brand,
        image_urls,
        video_url,
        tags: normalizedTags,
        is_featured: false,
        attributes: parsedAttributes,
        ...(dto.category_id ? { category_id: dto.category_id } : {}),
        ...(sanitizedSourceUrl
          ? {
              source_url: sanitizedSourceUrl,
              source_platform:
                dto.source_platform?.trim().toLowerCase().slice(0, 32) || null,
              source_external_id:
                dto.source_external_id?.trim().slice(0, 128) || null,
              last_synced_at: new Date(),
              last_sync_status: 'SYNCED',
            }
          : {}),
      } as any,
    });

    if (dto.category_id || dto.variants) {
      await applyCatalogProduct(this.prisma, (product as any).id, {
        categoryId: dto.category_id,
        attributes: parsedAttributes,
        variants: dto.variants ? parseSizeStocks(dto.variants) : [],
        publishing: (dto.status || 'draft') === 'active',
      });
    }

    this.auditLogs.record({
      actorId: userId,
      actorRole: Role.SELLER,
      action: 'product.create',
      entityType: 'product',
      entityId: (product as any).id.toString(),
      after: {
        title: (product as any).title,
        price: (product as any).price.toString(),
        status: (product as any).status,
      },
      metadata: { seller_id: seller.id },
    });

    return {
      message: 'Product created successfully',
      product: {
        id: (product as any).id.toString(),
        title: (product as any).title,
        price: (product as any).price.toString(),
        image_urls: (product as any).image_urls,
      },
    };
  }

  async getProducts(
    params: {
      page?: number;
      limit?: number;
      category?: string;
      subcategory?: string;
      size?: string;
      facet?: string;
      sellerId?: string;
      status?: string;
      minDiscount?: number;
      search?: string;
      brand?: string;
      minPrice?: number;
      maxPrice?: number;
      condition?: string;
      hasVideo?: boolean;
      inStock?: boolean;
      isFeatured?: boolean;
      region?: string;
      cityId?: string;
      serviceArea?: 'SAME_CITY' | 'NEARBY_STATES' | 'NATIONWIDE';
      avgDeliveryTime?:
        | 'SAME_DAY'
        | 'NEXT_DAY'
        | 'TWO_TO_THREE_DAYS'
        | 'FOUR_TO_SEVEN_DAYS'
        | 'MORE_THAN_ONE_WEEK';
      sort?:
        | 'featured'
        | 'newest'
        | 'oldest'
        | 'price_asc'
        | 'price_desc'
        | 'popular'
        | 'discount_desc';
    } = {},
  ) {
    const {
      page = 1,
      limit = 20,
      category,
      subcategory,
      size,
      facet,
      sellerId,
      status,
      search,
      brand,
      minPrice,
      maxPrice,
      condition,
      hasVideo,
      inStock,
      isFeatured,
      region,
      cityId,
      serviceArea,
      avgDeliveryTime,
      sort = 'featured',
    } = params;
    let { minDiscount } = params;
    const skip = (page - 1) * limit;

    const requestedStatus = status?.trim().toLowerCase();
    const safePublicStatus =
      requestedStatus &&
      (PUBLIC_PRODUCT_STATUSES as readonly string[]).includes(requestedStatus)
        ? requestedStatus
        : undefined;

    const shouldHideOutOfStock =
      inStock === true ||
      (inStock !== false &&
        (Boolean(search && search.trim().length > 0) ||
          isFeatured === true ||
          minDiscount !== undefined));

    const where: Prisma.ProductWhereInput = {
      ...(category && {
        category: { equals: category.trim(), mode: 'insensitive' },
      }),
      ...(sellerId && { seller_id: sellerId }),
      ...(safePublicStatus
        ? { status: { equals: safePublicStatus, mode: 'insensitive' } }
        : { status: PUBLIC_PRODUCT_STATUS_FILTER }),
      ...(brand && { brand: { equals: brand.trim(), mode: 'insensitive' } }),
      ...(condition && { condition }),
      ...(hasVideo === true && { video_url: { not: null } }),
      ...(shouldHideOutOfStock && { quantity_available: { gt: 0 } }),
      ...(typeof isFeatured === 'boolean' && { is_featured: isFeatured }),
    };

    // Seller-scoped filters (region, city, service area, delivery time)
    const sellerFilter: Prisma.SellerProfileWhereInput = {
      user: {
        is_suspended: false,
        disabled_at: null,
        deletion_scheduled_for: null,
      },
    };
    if (cityId) {
      sellerFilter.location_id = cityId;
    }
    if (region) {
      sellerFilter.structured_location = { region };
    }
    if (serviceArea) {
      sellerFilter.service_area = serviceArea;
    }
    if (avgDeliveryTime) {
      sellerFilter.avg_delivery_time = avgDeliveryTime;
    }
    if (Object.keys(sellerFilter).length > 0) {
      where.seller = sellerFilter;
    }

    if (typeof minPrice === 'number' || typeof maxPrice === 'number') {
      const priceFilter: Prisma.DecimalFilter = {};
      if (typeof minPrice === 'number' && !Number.isNaN(minPrice)) {
        priceFilter.gte = new Decimal(minPrice);
      }
      if (typeof maxPrice === 'number' && !Number.isNaN(maxPrice)) {
        priceFilter.lte = new Decimal(maxPrice);
      }
      if (Object.keys(priceFilter).length > 0) {
        where.price = priceFilter;
      }
    }

    if (search && search.trim().length > 0) {
      const term = search.trim();
      const tokens = term
        .split(/\s+/)
        .map((t) => t.toLowerCase())
        .filter(Boolean);
      const or: Prisma.ProductWhereInput[] = [
        { title: { contains: term, mode: 'insensitive' } },
        { description: { contains: term, mode: 'insensitive' } },
        { tags: { has: term.toLowerCase() } },
      ];
      if (tokens.length > 0) {
        or.push({ tags: { hasSome: tokens } });
      }
      where.OR = or;
    }

    if (facet && facet.includes(':')) {
      const splitAt = facet.indexOf(':');
      const facetKey = facet.slice(0, splitAt).trim();
      const facetValue = facet.slice(splitAt + 1).trim();
      if (/^[a-z0-9_]+$/i.test(facetKey) && facetValue) {
        const equals =
          facetValue === 'true'
            ? true
            : facetValue === 'false'
              ? false
              : facetValue;
        const existingAnd = Array.isArray(where.AND)
          ? where.AND
          : where.AND
            ? [where.AND]
            : [];
        where.AND = [
          ...existingAnd,
          { attributes: { path: [facetKey], equals } },
        ];
      }
    }

    if (size && size.trim().length > 0) {
      where.variants = {
        some: {
          is_active: true,
          quantity_available: { gt: 0 },
          OR: [
            { size_label: { equals: size.trim(), mode: 'insensitive' } },
            { attributes: { path: ['size'], equals: size.trim() } },
          ],
        },
      };
    }

    if (subcategory && subcategory.trim().length > 0) {
      const def = findSubcategoryDefinition(subcategory, category);
      const canonicalSub = def?.name || subcategory.trim();
      const subOr: Prisma.ProductWhereInput[] = [
        {
          attributes: {
            path: ['subcategory'],
            equals: canonicalSub,
          },
        },
      ];
      if (def && def.keywords.length > 0) {
        subOr.push({ tags: { hasSome: def.keywords } });
        for (const kw of def.keywords.slice(0, 8)) {
          subOr.push({ title: { contains: kw, mode: 'insensitive' } });
        }
      } else {
        subOr.push({ title: { contains: canonicalSub, mode: 'insensitive' } });
        subOr.push({ tags: { has: canonicalSub.toLowerCase() } });
      }
      const existingAnd = Array.isArray(where.AND)
        ? where.AND
        : where.AND
          ? [where.AND]
          : [];
      where.AND = [...existingAnd, { OR: subOr }];
    }

    if (sort === 'discount_desc') {
      const threshold =
        typeof minDiscount === 'number' && !Number.isNaN(minDiscount)
          ? Math.max(minDiscount, 0.01)
          : 0.01;
      minDiscount = threshold;
    }

    const hasDiscountFilter =
      typeof minDiscount === 'number' &&
      !Number.isNaN(minDiscount) &&
      minDiscount > 0;

    const now = new Date();
    const browseSellerSelect = {
      id: true,
      store_name: true,
      logo_url: true,
      store_link: true,
      is_seller_verified: true,
      is_shop_open: true,
      shop_closed_message: true,
      shop_reopens_at: true,
      user: {
        select: {
          is_pro: true,
          pro_expires_at: true,
          is_verified: true,
        },
      },
    } satisfies Prisma.SellerProfileSelect;

    const browseVariantSelect = {
      where: { is_active: true },
      select: {
        id: true,
        attributes: true,
        price: true,
        quantity_available: true,
        image_url: true,
        is_active: true,
        size_label: true,
      },
    } satisfies Prisma.Product$variantsArgs;

    const decorateBrowseProducts = <
      T extends {
        id: string;
        title?: string | null;
        seller_id?: string | null;
        seller?: (RankableSellerShape & Record<string, unknown>) | null;
      },
    >(
      rows: T[],
    ) =>
      attachProductSlugs(rows as any[]).map((item: any) => {
        if (!item.seller) return item;
        const sellerVerified =
          typeof item.seller.is_seller_verified === 'boolean'
            ? item.seller.is_seller_verified
            : Boolean(item.seller.user?.is_verified);
        const availability = resolveShopAvailability(item.seller, now);
        return {
          ...item,
          seller: {
            ...item.seller,
            is_pro: isActiveProSeller(item.seller, now),
            is_verified: sellerVerified,
            is_seller_verified: sellerVerified,
            ...availability,
            can_receive_orders: canStoreReceiveOrders(
              item.seller,
              sellerVerified,
              now,
            ),
          },
        };
      });

    if (hasDiscountFilter) {
      const allMatching = await this.prisma.product.findMany({
        where: { ...where, original_price: { not: null } },
        include: {
          seller: {
            select: browseSellerSelect,
          },
          variants: browseVariantSelect,
        },
        orderBy: this.resolveOrderBy(
          sort === 'discount_desc' || sort === 'featured' ? 'newest' : sort,
        ),
      });

      const withPct = allMatching
        .map((p) => {
          if (!p.original_price) return null;
          const op = Number(p.original_price);
          const pr = Number(p.price);
          if (op <= 0 || op <= pr) return null;
          const pct = ((op - pr) / op) * 100;
          return { product: p, pct };
        })
        .filter(
          (
            entry,
          ): entry is { product: (typeof allMatching)[number]; pct: number } =>
            entry !== null && entry.pct >= (minDiscount as number),
        );

      let orderedDiscountProducts: typeof allMatching;
      if (sort === 'discount_desc') {
        withPct.sort((a, b) => b.pct - a.pct);
        orderedDiscountProducts = withPct.map((e) => e.product);
      } else if (sort === 'featured') {
        orderedDiscountProducts = interleaveProFirstProducts(
          withPct.map((e) => e.product),
          now,
          3,
        );
      } else {
        orderedDiscountProducts = withPct.map((e) => e.product);
      }

      const total = orderedDiscountProducts.length;
      const pageSlice = orderedDiscountProducts.slice(skip, skip + limit);

      return {
        data: decorateBrowseProducts(pageSlice),
        meta: {
          total,
          page,
          limit,
          totalPages: Math.ceil(total / limit),
        },
      };
    }

    if (sort === 'featured') {
      const allMatching = await this.prisma.product.findMany({
        where,
        include: {
          seller: {
            select: browseSellerSelect,
          },
          variants: browseVariantSelect,
        },
        orderBy: [{ created_at: 'desc' }, { id: 'asc' }],
      });

      const ranked = interleaveProFirstProducts(allMatching, now, 3);
      const total = ranked.length;
      const pageSlice = ranked.slice(skip, skip + limit);

      return {
        data: decorateBrowseProducts(pageSlice),
        meta: {
          total,
          page,
          limit,
          totalPages: Math.ceil(total / limit),
        },
      };
    }

    const [data, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        include: {
          seller: {
            select: browseSellerSelect,
          },
          variants: browseVariantSelect,
        },
        orderBy: this.resolveOrderBy(sort),
        skip,
        take: limit,
      }),
      this.prisma.product.count({ where }),
    ]);

    return {
      data: decorateBrowseProducts(data),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  private resolveOrderBy(
    sort:
      | 'featured'
      | 'newest'
      | 'oldest'
      | 'price_asc'
      | 'price_desc'
      | 'popular'
      | 'discount_desc'
      | undefined,
  ): Prisma.ProductOrderByWithRelationInput {
    switch (sort) {
      case 'oldest':
        return { created_at: 'asc' };
      case 'price_asc':
        return { price: 'asc' };
      case 'price_desc':
        return { price: 'desc' };
      case 'popular':
        return { views_count: 'desc' };
      case 'featured':
      case 'newest':
      case 'discount_desc':
      default:
        return { created_at: 'desc' };
    }
  }

  async getRecentProducts() {
    const items = await this.prisma.product.findMany({
      where: PUBLIC_IN_STOCK_PRODUCT_WHERE,
      include: {
        seller: {
          select: {
            store_name: true,
            logo_url: true,
            store_link: true,
          },
        },
      },
      orderBy: { created_at: 'desc' },
      take: 20,
    });
    return attachProductSlugs(items);
  }

  async getProductById(
    idOrSlug: string,
    viewer?: { id?: string; role?: string } | null,
  ) {
    const detailInclude = {
      seller: {
        select: {
          id: true,
          // Needed by the seller dashboard's ownership check on the
          // manage page (/dashboard/products/[id]).
          user_id: true,
          store_name: true,
          logo_url: true,
          store_link: true,
          bio: true,
          location: true,
          service_area: true,
          avg_delivery_time: true,
          fulfillment_mode: true,
          delivery_free: true,
          delivery_bands: true,
          is_seller_verified: true,
          user: {
            select: {
              is_pro: true,
              pro_expires_at: true,
              is_verified: true,
              is_suspended: true,
              disabled_at: true,
              deletion_scheduled_for: true,
              created_at: true,
            },
          },
        },
      },
      variants: {
        where: { is_active: true },
        orderBy: { created_at: 'asc' },
      },
    };

    let product: any = null;
    let resolvedSlug: string | null = null;

    if (isUuid(idOrSlug)) {
      product = await (this.prisma.product as any).findUnique({
        where: { id: idOrSlug },
        include: detailInclude,
      });
    } else {
      const targetSlug = idOrSlug.trim().toLowerCase();
      const candidates: any[] = await this.prisma.product.findMany({
        where: PUBLIC_PRODUCT_WHERE,
        select: {
          id: true,
          title: true,
          seller: {
            select: {
              store_link: true,
              store_name: true,
            },
          },
        },
        take: 2000,
      });
      const withSlugs = attachProductSlugs(candidates);
      const match =
        withSlugs.find((c) => c.slug === targetSlug) ||
        withSlugs.find((c) => buildBaseProductSlug(c) === targetSlug);

      if (match) {
        resolvedSlug = match.slug;
        product = await (this.prisma.product as any).findUnique({
          where: { id: match.id },
          include: detailInclude,
        });
      }
    }

    if (!product) {
      throw new NotFoundException('Product not found');
    }

    const isOwner =
      Boolean(viewer?.id) && product.seller?.user_id === viewer?.id;
    const isAdmin = viewer?.role === 'ADMIN';
    if (!isPubliclyVisibleProduct(product) && !isOwner && !isAdmin) {
      throw new NotFoundException('Product not found');
    }

    if (!resolvedSlug) {
      const siblings: any[] =
        typeof this.prisma.product.findMany === 'function' && product.seller_id
          ? (await this.prisma.product.findMany({
              where: { seller_id: product.seller_id },
              select: {
                id: true,
                title: true,
                seller: {
                  select: { store_link: true, store_name: true },
                },
              },
            })) || []
          : [];
      const base = buildBaseProductSlug(product);
      const sameBaseCount = siblings.filter(
        (s) => buildBaseProductSlug(s) === base,
      ).length;
      resolvedSlug = buildProductSlug(product, sameBaseCount > 1);
    }

    // Bump views_count fire-and-forget (don't block the response)
    this.prisma.product
      .update({
        where: { id: product.id },
        data: { views_count: { increment: 1 } },
      })
      .catch(() => undefined);

    // Compute derived Pro flag (active subscription)
    const now = new Date();
    const proExpires = product.seller?.user?.pro_expires_at;
    const sellerIsPro =
      !!product.seller?.user?.is_pro && (!proExpires || proExpires > now);

    const sellerVerified =
      typeof product.seller?.is_seller_verified === 'boolean'
        ? product.seller.is_seller_verified
        : Boolean(product.seller?.user?.is_verified);
    const availability = resolveShopAvailability(product.seller, now);

    return {
      ...product,
      slug: resolvedSlug,
      seller: product.seller
        ? {
            ...product.seller,
            is_pro: sellerIsPro,
            is_verified: sellerVerified,
            is_seller_verified: sellerVerified,
            ...availability,
            can_receive_orders: canStoreReceiveOrders(
              product.seller,
              sellerVerified,
              now,
            ),
          }
        : product.seller,
    };
  }

  async getProductsByStoreLink(link: string) {
    const items = await this.prisma.product.findMany({
      where: {
        status: PUBLIC_PRODUCT_STATUS_FILTER,
        seller: {
          store_link: link,
          user: {
            is_suspended: false,
            disabled_at: null,
            deletion_scheduled_for: null,
          },
        },
      },
      include: {
        seller: {
          select: {
            store_name: true,
            logo_url: true,
            store_link: true,
            is_seller_verified: true,
            is_shop_open: true,
            shop_closed_message: true,
            shop_reopens_at: true,
          },
        },
      },
      orderBy: {
        created_at: 'desc',
      },
    });
    const now = new Date();
    return attachProductSlugs(items).map((item: any) => {
      if (!item.seller) return item;
      const availability = resolveShopAvailability(item.seller, now);
      return {
        ...item,
        seller: {
          ...item.seller,
          ...availability,
          can_receive_orders: canStoreReceiveOrders(
            item.seller,
            undefined,
            now,
          ),
        },
      };
    });
  }

  async getCategories() {
    return this.prisma.category.findMany({
      select: {
        id: true,
        name: true,
        image_url: true,
        fields: true,
      },
    });
  }

  /**
   * Returns the top N most-selling categories ranked by actual non-cancelled order
   * volume (units sold + order count), blended with active in-stock inventory and
   * views so new/growing categories still populate a rich Top 10 list.
   */
  async getTopSellingCategories(limit = 10, productsPerCategory = 10) {
    const [categoriesMeta, activeProducts, orderItems] = await Promise.all([
      this.prisma.category.findMany({
        select: { id: true, name: true, description: true, image_url: true },
      }),
      this.prisma.product.findMany({
        where: PUBLIC_IN_STOCK_PRODUCT_WHERE,
        include: {
          seller: {
            select: {
              store_name: true,
              logo_url: true,
              store_link: true,
              is_seller_verified: true,
              is_shop_open: true,
              shop_closed_message: true,
              shop_reopens_at: true,
              user: { select: { is_pro: true, pro_expires_at: true } },
            },
          },
        },
        orderBy: [
          { is_featured: 'desc' },
          { views_count: 'desc' },
          { created_at: 'desc' },
        ],
        take: 400,
      }),
      this.prisma.orderItem.findMany({
        where: {
          product_id: { not: null },
          order: {
            status: { notIn: ['CANCELLED', 'REFUNDED', 'AWAITING_PAYMENT'] },
          },
        },
        select: {
          quantity: true,
          order_id: true,
          product: { select: { category: true } },
        },
      }),
    ]);

    const metaByName = new Map<
      string,
      {
        id: string;
        name: string;
        description: string | null;
        image_url: string | null;
      }
    >();
    for (const c of categoriesMeta) {
      metaByName.set(c.name.toLowerCase(), c);
    }

    type Bucket = {
      name: string;
      id: string | null;
      description: string | null;
      image_url: string | null;
      units_sold: number;
      order_ids: Set<string>;
      views_total: number;
      subcategories: Map<string, number>;
      products: any[];
    };

    const buckets = new Map<string, Bucket>();
    const ensureBucket = (rawName: string): Bucket => {
      const clean = rawName.trim();
      const key = clean.toLowerCase();
      let bucket = buckets.get(key);
      if (!bucket) {
        const meta = metaByName.get(key);
        bucket = {
          name: meta?.name || clean,
          id: meta?.id || null,
          description: meta?.description || null,
          image_url: meta?.image_url || null,
          units_sold: 0,
          order_ids: new Set(),
          views_total: 0,
          subcategories: new Map(),
          products: [],
        };
        buckets.set(key, bucket);
      }
      return bucket;
    };

    for (const p of activeProducts) {
      if (!p.category) continue;
      const bucket = ensureBucket(p.category);
      bucket.views_total += p.views_count || 0;
      const attrs = (p.attributes || {}) as Record<string, any>;
      if (typeof attrs.subcategory === 'string' && attrs.subcategory.trim()) {
        const sub = attrs.subcategory.trim();
        bucket.subcategories.set(sub, (bucket.subcategories.get(sub) || 0) + 1);
      }
      bucket.products.push(p);
    }

    for (const item of orderItems) {
      const cat = item.product?.category;
      if (!cat) continue;
      const bucket = ensureBucket(cat);
      bucket.units_sold += item.quantity || 1;
      bucket.order_ids.add(item.order_id);
    }

    const now = Date.now();
    const isProSeller = (p: any) => {
      const u = p?.seller?.user;
      if (!u?.is_pro) return false;
      if (!u.pro_expires_at) return true;
      return new Date(u.pro_expires_at).getTime() > now;
    };

    const ranked = Array.from(buckets.values())
      .filter((b) => b.products.length > 0)
      .sort((a, b) => {
        const scoreA =
          a.units_sold * 120 +
          a.order_ids.size * 45 +
          a.products.length * 6 +
          Math.min(a.views_total, 800) * 0.15;
        const scoreB =
          b.units_sold * 120 +
          b.order_ids.size * 45 +
          b.products.length * 6 +
          Math.min(b.views_total, 800) * 0.15;
        return scoreB - scoreA;
      })
      .slice(0, limit);

    return ranked.map((b, idx) => {
      // Prioritize Pro sellers, featured items, and popularity inside each category rail
      const sortedProducts = [...b.products].sort((a, c) => {
        const proDiff = Number(isProSeller(c)) - Number(isProSeller(a));
        if (proDiff !== 0) return proDiff;
        const featDiff =
          Number(Boolean(c.is_featured)) - Number(Boolean(a.is_featured));
        if (featDiff !== 0) return featDiff;
        return (c.views_count || 0) - (a.views_count || 0);
      });

      const sample =
        productsPerCategory > 0
          ? attachProductSlugs(
              sortedProducts.slice(0, productsPerCategory).map((p) => {
                const { seller, ...rest } = p;
                const availability = resolveShopAvailability(seller);
                return {
                  ...rest,
                  seller: {
                    store_name: seller.store_name,
                    logo_url: seller.logo_url,
                    store_link: seller.store_link,
                    is_seller_verified: seller.is_seller_verified,
                    ...availability,
                    can_receive_orders: canStoreReceiveOrders(seller),
                  },
                };
              }),
            )
          : [];

      const topSubcategories = Array.from(b.subcategories.entries())
        .sort((x, y) => y[1] - x[1])
        .slice(0, 6)
        .map(([name, count]) => ({ name, count }));

      const fallbackImg = sortedProducts[0]?.image_urls?.[0] || null;
      return {
        rank: idx + 1,
        id: b.id,
        name: b.name,
        description: b.description,
        image_url: b.image_url || fallbackImg,
        units_sold: b.units_sold,
        order_count: b.order_ids.size,
        product_count: b.products.length,
        views_total: b.views_total,
        subcategories: topSubcategories,
        products: sample,
      };
    });
  }

  /**
   * Cookie-driven personalized recommendations engine.
   * Accepts lightweight, anonymous shopping-habit signals (categories, subcategories,
   * brands, tags, price comfort range) and scores active in-stock products.
   */
  async getPersonalizedRecommendations(params: {
    categories?: string[];
    subcategories?: string[];
    brands?: string[];
    tags?: string[];
    exclude?: string[];
    minPrice?: number;
    maxPrice?: number;
    limit?: number;
  }) {
    const limit = params.limit ?? 12;
    const cats = (params.categories || []).map((s) => s.toLowerCase());
    const subs = (params.subcategories || []).map((s) => s.toLowerCase());
    const brands = (params.brands || []).map((s) => s.toLowerCase());
    const tags = (params.tags || []).map((s) => s.toLowerCase());
    const excludeSet = new Set(params.exclude || []);

    const hasSignals =
      cats.length > 0 ||
      subs.length > 0 ||
      brands.length > 0 ||
      tags.length > 0;

    const candidates = await this.prisma.product.findMany({
      where: PUBLIC_IN_STOCK_PRODUCT_WHERE,
      include: {
        seller: {
          select: {
            store_name: true,
            logo_url: true,
            store_link: true,
            is_seller_verified: true,
            user: { select: { is_pro: true, pro_expires_at: true } },
          },
        },
      },
      orderBy: [
        { is_featured: 'desc' },
        { views_count: 'desc' },
        { created_at: 'desc' },
      ],
      take: 250,
    });

    const now = Date.now();
    const isPro = (p: any) => {
      const u = p?.seller?.user;
      if (!u?.is_pro) return false;
      if (!u.pro_expires_at) return true;
      return new Date(u.pro_expires_at).getTime() > now;
    };

    const scored = candidates
      .filter((p) => !excludeSet.has(p.id))
      .map((p) => {
        let score = 0;
        const pCat = (p.category || '').toLowerCase();
        const attrs = (p.attributes || {}) as Record<string, any>;
        const pSub =
          typeof attrs.subcategory === 'string'
            ? attrs.subcategory.toLowerCase()
            : '';
        const pBrand = (p.brand || '').toLowerCase();
        const pTags = (p.tags || []).map((t) => t.toLowerCase());
        const pTitle = (p.title || '').toLowerCase();
        const pPrice = Number(p.price || 0);

        if (pSub) {
          const subIdx = subs.findIndex(
            (s) => s === pSub || pSub.includes(s) || s.includes(pSub),
          );
          if (subIdx !== -1) {
            score += Math.max(24, 52 - subIdx * 7);
          }
        }

        if (pCat) {
          const catIdx = cats.findIndex(
            (c) => c === pCat || pCat.includes(c) || c.includes(pCat),
          );
          if (catIdx !== -1) {
            score += Math.max(15, 36 - catIdx * 5);
          }
        }

        if (pBrand) {
          const brandIdx = brands.findIndex((b) => b === pBrand);
          if (brandIdx !== -1) {
            score += Math.max(12, 24 - brandIdx * 3);
          }
        }

        if (tags.length > 0) {
          let tagHits = 0;
          for (const t of tags) {
            if (
              pTags.some((pt) => pt.includes(t) || t.includes(pt)) ||
              pTitle.includes(t) ||
              (pSub && pSub.includes(t))
            ) {
              tagHits++;
            }
          }
          score += Math.min(36, tagHits * 12);
        }

        if (
          params.minPrice !== undefined &&
          params.maxPrice !== undefined &&
          params.maxPrice > 0 &&
          pPrice >= params.minPrice * 0.65 &&
          pPrice <= params.maxPrice * 1.45
        ) {
          score += 10;
        }

        // Quality & freshness tie-breakers
        if (isPro(p)) score += 8;
        if (p.is_featured) score += 5;
        score += Math.min(8, Math.log10((p.views_count || 0) + 1) * 3);
        score += Math.min(5, Number(p.rating_avg || 0));

        return { product: p, score };
      })
      .sort((a, b) => b.score - a.score);

    const topItems = scored.slice(0, limit).map(({ product }) => {
      const { seller, ...rest } = product;
      return {
        ...rest,
        seller: {
          store_name: seller.store_name,
          logo_url: seller.logo_url,
          store_link: seller.store_link,
          is_seller_verified: seller.is_seller_verified,
        },
      };
    });

    const primarySub = params.subcategories?.[0] || null;
    const primaryCat = params.categories?.[0] || null;
    const primaryBrand = params.brands?.[0] || null;

    let focusLabel: string | null = null;
    let focusType: 'subcategory' | 'category' | 'brand' | null = null;
    let headline = 'Picked just for you';

    if (hasSignals) {
      if (primarySub) {
        focusLabel = primarySub;
        focusType = 'subcategory';
        headline = `${primarySub} picked just for you`;
      } else if (primaryCat) {
        focusLabel = primaryCat;
        focusType = 'category';
        headline = `${primaryCat} picked just for you`;
      } else if (primaryBrand) {
        focusLabel = primaryBrand;
        focusType = 'brand';
        headline = `${primaryBrand} picks just for you`;
      }
    }

    return {
      personalized: hasSignals,
      focus_label: focusLabel,
      focus_type: focusType,
      headline,
      items: attachProductSlugs(topItems),
    };
  }

  async getProductsBySeller(userId: string) {
    return this.prisma.product.findMany({
      where: {
        seller: {
          user_id: userId,
        },
      },
      include: {
        seller: {
          select: {
            store_name: true,
            logo_url: true,
            store_link: true,
          },
        },
      },
      orderBy: {
        created_at: 'desc',
      },
    });
  }

  async updateProduct(
    userId: string,
    id: string,
    dto: UpdateProductDto,
    images: Express.Multer.File[],
    video?: Express.Multer.File,
  ) {
    // 1. Get product and check ownership
    const product = await this.prisma.product.findUnique({
      where: { id },
      include: { seller: true },
    });

    if (!product) {
      throw new NotFoundException('Product not found');
    }

    if (product.seller.user_id !== userId) {
      throw new BadRequestException(
        'You do not have permission to update this product',
      );
    }

    const normalizedTitle = dto.title
      ? normalizeTextInput(dto.title)
      : undefined;
    const normalizedTags = dto.tags ? normalizeTags(dto.tags) : undefined;

    if (normalizedTitle) {
      const conflictingProduct = await this.prisma.product.findFirst({
        where: {
          seller_id: product.seller_id,
          id: { not: id },
          title: {
            equals: normalizedTitle,
            mode: 'insensitive',
          },
        },
        select: { id: true },
      });

      if (conflictingProduct) {
        throw new BadRequestException(
          'You already have another product with this title.',
        );
      }
    }

    if (dto.is_featured === 'true') {
      throw new BadRequestException(
        'Hot Sales requires payment. Use the Hot Sales payment flow from product management.',
      );
    }

    // 2. Handle images
    const image_urls = [...(dto.existing_images || product.image_urls || [])];

    if (images && images.length > 0) {
      if (image_urls.length + images.length > 3) {
        throw new BadRequestException('Maximum 3 images allowed');
      }
      const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
      for (const file of images) {
        if (file.size > MAX_IMAGE_BYTES) {
          throw new BadRequestException(
            'Each product photo must be 10 MB or smaller.',
          );
        }
      }

      const uploadedUrls = await Promise.all(
        images.map((file) =>
          this.cloudinaryService
            .uploadImage(file, 'products', { quality: 'auto' })
            .then((res) => res.secure_url),
        ),
      );
      image_urls.push(...uploadedUrls);
    }

    // 3. Handle video
    let video_url = product.video_url;
    if (video) {
      const MAX_VIDEO_BYTES = 60 * 1024 * 1024;
      if (video.size > MAX_VIDEO_BYTES) {
        throw new BadRequestException('Product video is too large. Max 60MB.');
      }

      try {
        const videoResult = await this.cloudinaryService.uploadVideo(
          video,
          'products',
        );
        video_url = videoResult.secure_url;
      } catch (err: any) {
        throw new BadRequestException('Failed to upload product video.');
      }
    }

    // 4. Parse attributes
    let parsedAttributes = product.attributes;
    if (dto.attributes) {
      try {
        parsedAttributes =
          typeof dto.attributes === 'string'
            ? JSON.parse(dto.attributes)
            : dto.attributes;
      } catch (err) {
        console.warn('Failed to parse product attributes', err);
      }
    }

    // 5. Validate & normalize original_price for update
    let originalPriceUpdate: Decimal | null | undefined = undefined;
    if (dto.original_price !== undefined) {
      if (dto.original_price === '' || dto.original_price === null) {
        originalPriceUpdate = null;
      } else {
        const op = new Decimal(dto.original_price);
        const pr = dto.price ? new Decimal(dto.price) : product.price;
        if (op.lessThanOrEqualTo(pr)) {
          throw new BadRequestException(
            'original_price must be greater than price',
          );
        }
        originalPriceUpdate = op;
      }
    }

    // 6. Update product
    const updatedProduct = await this.prisma.product.update({
      where: { id },
      data: {
        title: normalizedTitle,
        description: dto.description,
        price: dto.price ? new Decimal(dto.price) : undefined,
        original_price: originalPriceUpdate as any,
        currency: dto.currency,
        condition: dto.condition,
        quantity_available: dto.quantity_available
          ? parseInt(dto.quantity_available, 10)
          : undefined,
        status: dto.status,
        category: dto.category,
        brand: dto.brand,
        image_urls,
        video_url,
        tags: normalizedTags,
        is_featured:
          dto.is_featured !== undefined
            ? dto.is_featured === 'true'
            : undefined,
        attributes: parsedAttributes as Prisma.InputJsonValue,
        ...(dto.category_id ? { category_id: dto.category_id } : {}),
      },
    });

    if (dto.category_id || dto.variants) {
      await applyCatalogProduct(this.prisma, id, {
        categoryId:
          dto.category_id ||
          (product as { category_id?: string | null }).category_id,
        attributes: (parsedAttributes || product.attributes || {}) as Record<
          string,
          unknown
        >,
        variants: dto.variants ? parseSizeStocks(dto.variants) : [],
        publishing: (dto.status || product.status) === 'active',
      });
    }

    this.auditLogs.record({
      actorId: userId,
      actorRole: Role.SELLER,
      action: 'product.update',
      entityType: 'product',
      entityId: id,
      before: {
        title: product.title,
        price: product.price.toString(),
        status: product.status,
        quantity_available: product.quantity_available,
      },
      after: {
        title: updatedProduct.title,
        price: updatedProduct.price.toString(),
        status: updatedProduct.status,
        quantity_available: updatedProduct.quantity_available,
      },
    });

    return {
      message: 'Product updated successfully',
      product: {
        id: updatedProduct.id.toString(),
        title: updatedProduct.title,
        price: updatedProduct.price.toString(),
      },
    };
  }

  /**
   * Clone a product. The copy is created as a draft with " (Copy)"
   * appended to the title (and "(Copy 2)", "(Copy 3)" etc. if the seller
   * keeps duplicating). Variants are intentionally NOT copied — duplicated
   * products are meant to be tweaked, and most sellers want a clean slate
   * for SKUs / stock.
   */
  async duplicateProduct(userId: string, id: string) {
    const source: any = await (this.prisma.product as any).findUnique({
      where: { id },
      include: { seller: true },
    });
    if (!source) throw new NotFoundException('Product not found');
    if (source.seller.user_id !== userId) {
      throw new BadRequestException(
        'You do not have permission to duplicate this product',
      );
    }

    // Generate a non-colliding "(Copy N)" title.
    const baseTitle = source.title.replace(/\s*\(Copy(?:\s+\d+)?\)\s*$/i, '');
    let nextTitle = `${baseTitle} (Copy)`;
    let n = 2;
    // Cap the loop just in case.
    while (
      (await this.prisma.product.findFirst({
        where: {
          seller_id: source.seller_id,
          title: { equals: nextTitle, mode: 'insensitive' },
        },
        select: { id: true },
      })) &&
      n < 50
    ) {
      nextTitle = `${baseTitle} (Copy ${n})`;
      n++;
    }

    const copy = await (this.prisma.product as any).create({
      data: {
        seller_id: source.seller_id,
        title: nextTitle,
        description: source.description,
        price: source.price,
        original_price: source.original_price,
        currency: source.currency,
        condition: source.condition,
        quantity_available: source.quantity_available,
        // Always draft so the seller reviews before going live.
        status: 'draft',
        category: source.category,
        brand: source.brand,
        image_urls: source.image_urls || [],
        video_url: source.video_url,
        tags: source.tags || [],
        is_featured: false,
        attributes: source.attributes || {},
      },
    });

    return {
      message: 'Product duplicated as draft. Edit it before publishing.',
      product: {
        id: copy.id.toString(),
        title: copy.title,
      },
    };
  }

  async deleteProduct(userId: string, id: string) {
    // 1. Get product and check ownership
    const product = await this.prisma.product.findUnique({
      where: { id },
      include: { seller: true },
    });

    if (!product) {
      throw new NotFoundException('Product not found');
    }

    if (product.seller.user_id !== userId) {
      throw new BadRequestException(
        'You do not have permission to delete this product',
      );
    }

    const liveOrderCount = await this.prisma.orderItem.count({
      where: liveOrderItemFilter(id),
    });
    if (liveOrderCount > 0) {
      throw new BadRequestException(
        'This product is on an order that is paid, processing, or in escrow. It cannot be deleted until that order is finished.',
      );
    }

    const orderItemCount = await this.prisma.orderItem.count({
      where: { product_id: id },
    });
    if (orderItemCount > 0) {
      await this.prisma.product.update({
        where: { id },
        data: { status: 'archived' },
      });
      this.auditLogs.record({
        actorId: userId,
        actorRole: Role.SELLER,
        action: 'product.archive',
        entityType: 'product',
        entityId: id,
        before: {
          title: product.title,
          status: product.status,
          seller_id: product.seller_id,
        },
        after: { status: 'archived' },
      });
      return {
        message:
          'This product appears on past orders, so it was archived instead of deleted.',
        archived: true,
      };
    }

    await this.prisma.product.delete({
      where: { id },
    });

    this.auditLogs.record({
      actorId: userId,
      actorRole: Role.SELLER,
      action: 'product.delete',
      entityType: 'product',
      entityId: id,
      before: {
        title: product.title,
        status: product.status,
        seller_id: product.seller_id,
      },
    });

    return { message: 'Product deleted successfully', archived: false };
  }

  async toggleHotSales(userId: string, id: string, isFeatured: boolean) {
    const product = await this.prisma.product.findUnique({
      where: { id },
      include: { seller: true },
    });

    if (!product) {
      throw new NotFoundException('Product not found');
    }

    if (product.seller.user_id !== userId) {
      throw new BadRequestException(
        'You do not have permission to update this product',
      );
    }

    if (isFeatured && product.is_featured) {
      return {
        message: 'Hot Sales already enabled for this product',
        product: {
          id: product.id.toString(),
          is_featured: true,
        },
      };
    }

    if (isFeatured) {
      const paidPromotion = await this.prisma.productPromotionPayment.findFirst(
        {
          where: {
            seller_id: product.seller_id,
            product_id: product.id,
            status: 'SUCCESS',
          },
          orderBy: { paid_at: 'desc' },
        },
      );

      if (!paidPromotion) {
        throw new BadRequestException(
          'Payment is required before enabling Hot Sales for this product.',
        );
      }
    }

    const updatedProduct = await this.prisma.product.update({
      where: { id },
      data: { is_featured: isFeatured },
      select: { id: true, is_featured: true },
    });

    return {
      message: isFeatured
        ? 'Hot Sales enabled successfully'
        : 'Hot Sales disabled successfully',
      product: {
        id: updatedProduct.id.toString(),
        is_featured: updatedProduct.is_featured,
      },
    };
  }

  async initializeHotSalesPayment(userId: string, productId: string) {
    return this.initializePromotionPayment(userId, productId, 'BOOST');
  }

  async initializePromotionPayment(
    userId: string,
    productId: string,
    category: 'BOOST' | 'PLAN' | string = 'BOOST',
  ) {
    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      include: {
        seller: {
          include: {
            user: {
              select: { email: true },
            },
          },
        },
      },
    });

    if (!product) {
      throw new NotFoundException('Product not found');
    }

    if (product.seller.user_id !== userId) {
      throw new BadRequestException(
        'You do not have permission to initialize payment for this product',
      );
    }

    if (product.is_featured) {
      throw new BadRequestException('Product is already in Hot Sales');
    }

    const successfulPayment =
      await this.prisma.productPromotionPayment.findFirst({
        where: {
          seller_id: product.seller_id,
          product_id: product.id,
          status: 'SUCCESS',
        },
        orderBy: { paid_at: 'desc' },
      });

    if (successfulPayment) {
      throw new BadRequestException(
        'This product has already been paid for Hot Sales. You can enable it directly.',
      );
    }

    const normalizedCategory = category === 'PLAN' ? 'PLAN' : 'BOOST';
    const fee =
      normalizedCategory === 'PLAN'
        ? Number(process.env.PROMOTION_PLAN_FEE_GHS || 25)
        : Number(process.env.HOT_SALES_FEE_GHS || 7);
    if (!Number.isFinite(fee) || fee <= 0) {
      throw new BadRequestException('Promotion fee configuration is invalid');
    }

    const reference = `hotsales_${productId.toString()}_${Date.now()}_${Math.random()
      .toString(36)
      .slice(2, 8)}`;

    const webBaseUrl =
      process.env.WEB_APP_URL ||
      process.env.FRONTEND_URL ||
      'http://localhost:3000';

    const callbackUrl = `${webBaseUrl}/dashboard/products?hot_sale_payment=1&reference=${reference}&product_id=${productId.toString()}`;

    await this.prisma.productPromotionPayment.create({
      data: {
        seller_id: product.seller_id,
        product_id: product.id,
        reference,
        category: normalizedCategory,
        amount: new Decimal(fee) as any,
        currency: 'GHS',
        status: 'PENDING',
      } as any,
    });

    const initRes = await this.paymentsService.initializeTransaction({
      email: product.seller.user.email || 'seller@verndly.com',
      amount: fee,
      reference,
      callbackUrl,
    });

    return {
      message: `${normalizedCategory} payment initialized`,
      reference,
      amount: fee,
      category: normalizedCategory,
      checkout_url: initRes?.data?.authorization_url || null,
      access_code: initRes?.data?.access_code || null,
    };
  }

  async verifyHotSalesPayment(
    userId: string,
    reference: string,
    productId: string,
  ) {
    return this.verifyPromotionPayment(userId, reference, productId);
  }

  async verifyPromotionPayment(
    userId: string,
    reference: string,
    productId: string,
  ) {
    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      include: { seller: true },
    });

    if (!product) {
      throw new NotFoundException('Product not found');
    }

    if (product.seller.user_id !== userId) {
      throw new BadRequestException(
        'You do not have permission to verify payment for this product',
      );
    }

    if (!reference) {
      throw new BadRequestException('Payment reference is required');
    }

    await this.paymentsService.verifyTransaction(reference);

    const promotionPayment =
      await this.prisma.productPromotionPayment.findFirst({
        where: {
          reference,
          product_id: product.id,
          seller_id: product.seller_id,
        },
        orderBy: { created_at: 'desc' },
      });

    return {
      verified: promotionPayment?.status === 'SUCCESS',
      status: promotionPayment?.status || 'PENDING',
      category: promotionPayment?.category || 'BOOST',
      is_featured: Boolean(
        (
          await this.prisma.product.findUnique({
            where: { id: product.id },
            select: { is_featured: true },
          })
        )?.is_featured,
      ),
    };
  }

  async getPromotionPaymentsHistory(userId: string) {
    const seller = await this.prisma.sellerProfile.findUnique({
      where: { user_id: userId },
      select: { id: true },
    });
    if (!seller) {
      throw new NotFoundException('Seller profile not found');
    }

    return this.prisma.productPromotionPayment.findMany({
      where: { seller_id: seller.id },
      include: {
        product: {
          select: {
            id: true,
            title: true,
            is_featured: true,
          },
        },
      },
      orderBy: { created_at: 'desc' },
    });
  }

  async searchProducts(query: string) {
    if (!query || query.trim().length === 0) {
      return [];
    }

    const searchLower = query.toLowerCase();

    // Simple autocomplete/suggestion search
    const items = await this.prisma.product.findMany({
      where: {
        OR: [
          { title: { contains: searchLower, mode: 'insensitive' } },
          { description: { contains: searchLower, mode: 'insensitive' } },
          { category: { contains: searchLower, mode: 'insensitive' } },
          {
            seller: {
              store_name: { contains: searchLower, mode: 'insensitive' },
            },
          },
          { tags: { has: searchLower } },
        ],
        ...PUBLIC_IN_STOCK_PRODUCT_WHERE,
      },
      include: {
        seller: {
          select: {
            store_name: true,
            store_link: true,
          },
        },
      },
      take: 20, // Limit suggestions
    });
    return attachProductSlugs(items);
  }

  /**
   * Bulk-import products from a CSV buffer. Sellers create products without
   * media; images are added later via the edit page. Returns row-level
   * results so the UI can show what landed and what was rejected.
   *
   * Expected columns (header row required):
   *   title, price, original_price, currency, condition,
   *   quantity_available, category, brand, tags, description, status
   * `tags` is pipe-separated (e.g. "red|cotton|summer").
   */
  async bulkImportFromCsv(userId: string, csvBuffer: Buffer) {
    const seller = await this.prisma.sellerProfile.findUnique({
      where: { user_id: userId },
    });
    if (!seller) {
      throw new NotFoundException('Seller profile not found.');
    }

    const text = csvBuffer.toString('utf8').replace(/^\uFEFF/, '');
    const rows = parseCsv(text);
    if (rows.length < 2) {
      throw new BadRequestException(
        'CSV must contain a header row and at least one product row.',
      );
    }

    const header = rows[0].map((c) => c.trim().toLowerCase());
    const REQUIRED = ['title', 'price', 'category'];
    const missing = REQUIRED.filter((c) => !header.includes(c));
    if (missing.length) {
      throw new BadRequestException(
        `CSV is missing required columns: ${missing.join(', ')}`,
      );
    }
    const idx = (name: string) => header.indexOf(name);

    const results: Array<{
      row: number;
      ok: boolean;
      productId?: string;
      title?: string;
      error?: string;
    }> = [];
    const seenTitles = new Set<string>();
    let created = 0;
    let failed = 0;

    for (let r = 1; r < rows.length; r++) {
      const row = rows[r];
      if (row.every((c) => !c || !c.trim())) continue; // skip blank rows
      const rowNum = r + 1; // header is row 1 in human-counted CSVs

      try {
        const title = normalizeTextInput(row[idx('title')] || '');
        if (!title) throw new Error('title is required');
        const priceStr = (row[idx('price')] || '').trim();
        if (!priceStr) throw new Error('price is required');
        const price = new Decimal(priceStr);
        if (price.lessThanOrEqualTo(0)) throw new Error('price must be > 0');

        const category = (row[idx('category')] || '').trim();
        if (!category) throw new Error('category is required');

        if (seenTitles.has(title.toLowerCase())) {
          throw new Error('duplicate title within the CSV');
        }
        seenTitles.add(title.toLowerCase());

        const existing = await this.prisma.product.findFirst({
          where: {
            seller_id: seller.id,
            title: { equals: title, mode: 'insensitive' },
          },
          select: { id: true },
        });
        if (existing) throw new Error('product with this title already exists');

        const originalPriceStr =
          idx('original_price') >= 0
            ? (row[idx('original_price')] || '').trim()
            : '';
        let originalPrice: Decimal | null = null;
        if (originalPriceStr) {
          const op = new Decimal(originalPriceStr);
          if (op.lessThanOrEqualTo(price)) {
            throw new Error('original_price must be greater than price');
          }
          originalPrice = op;
        }

        const tagsRaw = idx('tags') >= 0 ? (row[idx('tags')] || '').trim() : '';
        const tags = normalizeTags(
          tagsRaw ? tagsRaw.split(/[|;]/).map((s) => s) : [],
        );

        const qty =
          idx('quantity_available') >= 0
            ? parseInt(row[idx('quantity_available')] || '1', 10)
            : 1;

        const product = await this.prisma.product.create({
          data: {
            seller_id: seller.id,
            title,
            description:
              idx('description') >= 0
                ? (row[idx('description')] || '').trim() || null
                : null,
            price: price as any,
            original_price: originalPrice as any,
            currency:
              (idx('currency') >= 0 && (row[idx('currency')] || '').trim()) ||
              'GHS',
            condition:
              (idx('condition') >= 0 && (row[idx('condition')] || '').trim()) ||
              'new',
            quantity_available: isNaN(qty) || qty < 0 ? 1 : qty,
            status:
              (idx('status') >= 0 && (row[idx('status')] || '').trim()) ||
              'draft',
            category,
            brand:
              idx('brand') >= 0
                ? (row[idx('brand')] || '').trim() || null
                : null,
            image_urls: [],
            tags,
            is_featured: false,
            attributes: {},
          } as any,
        });

        results.push({
          row: rowNum,
          ok: true,
          productId: (product as any).id.toString(),
          title,
        });
        created++;
      } catch (err: any) {
        results.push({
          row: rowNum,
          ok: false,
          error: err?.message || 'Unknown error',
        });
        failed++;
      }
    }

    return {
      summary: { created, failed, total: created + failed },
      results,
    };
  }
}

/**
 * Minimal RFC-4180-ish CSV parser. Handles double-quoted fields, escaped
 * quotes (""), commas inside quotes, and \r\n / \n line endings. No external
 * dependency.
 */
function parseCsv(input: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i++) {
    const c = input[i];

    if (inQuotes) {
      if (c === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
      continue;
    }

    if (c === '"') {
      inQuotes = true;
    } else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      // handle \r\n
      if (c === '\r' && input[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += c;
    }
  }
  // last field / row (no trailing newline)
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}
