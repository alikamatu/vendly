import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  assertAttributes,
  assertSizeStocks,
  schemeUsesSizes,
  type SizeStockInput,
} from './catalog-rules';
import type { SizeScheme } from './catalog-data';

type Db = PrismaService | Prisma.TransactionClient;

export async function loadCatalogSchema(
  prisma: PrismaService,
  categoryId: string,
) {
  const category = await prisma.category.findUnique({
    where: { id: categoryId },
    include: {
      attributes: { orderBy: { sort_order: 'asc' } },
      parent: { include: { attributes: { orderBy: { sort_order: 'asc' } } } },
    },
  });
  if (!category) throw new BadRequestException('Choose a valid category.');

  const merged = new Map<string, (typeof category.attributes)[number]>();
  for (const attr of category.parent?.attributes ?? [])
    merged.set(attr.key, attr);
  for (const attr of category.attributes) merged.set(attr.key, attr);
  const scheme = (category.size_scheme ||
    category.parent?.size_scheme ||
    'none') as SizeScheme;

  return {
    id: category.id,
    name: category.name,
    parentName: category.parent?.name ?? null,
    size_scheme: scheme,
    has_dimensions: category.has_dimensions,
    definitions: [...merged.values()].map((attr) => ({
      key: attr.key,
      name: attr.name,
      type: attr.type as
        | 'text'
        | 'number'
        | 'select'
        | 'multi_select'
        | 'boolean',
      options: Array.isArray(attr.options) ? (attr.options as string[]) : null,
      unit: attr.unit,
      is_required: attr.is_required,
    })),
  };
}

export function parseSizeStocks(raw: unknown): SizeStockInput[] {
  const list = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!Array.isArray(list)) return [];
  return list.map((row) => ({
    size_label: row?.size_label ?? row?.attributes?.size ?? null,
    quantity: Number(row?.quantity ?? row?.quantity_available ?? 0),
    price_override: row?.price_override ?? row?.price ?? null,
    sku: row?.sku ?? null,
  }));
}

export async function syncProductQuantity(db: Db, productId: string) {
  const variants = await db.productVariant.findMany({
    where: { product_id: productId, is_active: true },
    select: { quantity_available: true },
  });
  if (!variants.length) return;
  const quantity = variants.reduce(
    (sum, row) => sum + row.quantity_available,
    0,
  );
  await db.product.update({
    where: { id: productId },
    data: { quantity_available: quantity },
  });
}

export async function applyCatalogProduct(
  prisma: PrismaService,
  productId: string,
  input: {
    categoryId?: string | null;
    attributes?: Record<string, unknown>;
    variants?: SizeStockInput[];
    publishing: boolean;
  },
) {
  if (!input.categoryId && !input.variants?.length) return;

  let scheme: SizeScheme | null = null;
  const attributes = { ...(input.attributes ?? {}) };

  if (input.categoryId) {
    const schema = await loadCatalogSchema(prisma, input.categoryId);
    scheme = schema.size_scheme;
    assertAttributes({
      attributes,
      definitions: schema.definitions,
      hasDimensions: schema.has_dimensions,
      publishing: input.publishing,
    });
    if (schema.parentName) attributes.subcategory = schema.name;
    await prisma.product.update({
      where: { id: productId },
      data: {
        category_id: schema.id,
        category: schema.parentName || schema.name,
        attributes: attributes as Prisma.InputJsonValue,
      },
    });
  }

  const sizes = input.variants ?? [];
  if (input.categoryId) {
    assertSizeStocks({
      scheme,
      sizes,
      publishing: input.publishing && schemeUsesSizes(scheme),
    });
  }

  if (!sizes.length) return;

  const existing = await prisma.productVariant.findMany({
    where: { product_id: productId },
    include: { _count: { select: { order_items: true } } },
  });
  const wanted = new Map<string, (typeof sizes)[number]>();
  for (const size of sizes) {
    const label = size.size_label?.trim();
    if (label) wanted.set(label.toLowerCase(), size);
  }

  for (const row of existing) {
    const key = (row.size_label || '').trim().toLowerCase();
    if (key && wanted.has(key)) continue;
    if (row._count.order_items > 0) {
      await prisma.productVariant.update({
        where: { id: row.id },
        data: { is_active: false },
      });
    } else {
      await prisma.productVariant.delete({ where: { id: row.id } });
    }
  }

  for (const size of wanted.values()) {
    const label = size.size_label!.trim();
    const match = existing.find(
      (row) =>
        (row.size_label || '').trim().toLowerCase() === label.toLowerCase(),
    );
    const data = {
      size_label: label,
      sku: size.sku || null,
      attributes: { size: label },
      quantity_available: size.quantity,
      price:
        size.price_override != null && size.price_override !== ''
          ? new Prisma.Decimal(size.price_override)
          : null,
      is_active: true,
    };
    if (match) {
      await prisma.productVariant.update({ where: { id: match.id }, data });
    } else {
      await prisma.productVariant.create({
        data: { product_id: productId, ...data },
      });
    }
  }
  await syncProductQuantity(prisma, productId);
}
