import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  loadCatalogSchema,
  syncProductQuantity,
} from '../category/catalog-apply';
import { assertSizeStocks, schemeUsesSizes } from '../category/catalog-rules';

interface UpsertInput {
  id?: string;
  sku?: string | null;
  size_label?: string | null;
  attributes: Record<string, string>;
  price?: string | null;
  quantity_available: number;
  image_url?: string | null;
  is_active?: boolean;
}

@Injectable()
export class VariantService {
  constructor(private prisma: PrismaService) {}

  private async assertSellerOwns(userId: string, productId: string) {
    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      include: { seller: { select: { user_id: true } } },
    });
    if (!product) throw new NotFoundException('Product not found');
    if (product.seller.user_id !== userId) {
      throw new ForbiddenException('Not your product');
    }
    return product;
  }

  private wholeQuantity(value: number) {
    if (!Number.isInteger(value) || value < 0) {
      throw new BadRequestException(
        'Quantity must be a whole number of 0 or more.',
      );
    }
    return value;
  }

  private sizeLabel(input: UpsertInput) {
    return (input.size_label || input.attributes?.size || '').trim();
  }

  private async assertSizes(
    product: { category_id?: string | null },
    inputs: UpsertInput[],
    publishing = false,
  ) {
    if (!product.category_id) return;
    const schema = await loadCatalogSchema(this.prisma, product.category_id);
    if (!schemeUsesSizes(schema.size_scheme)) return;
    assertSizeStocks({
      scheme: schema.size_scheme,
      sizes: inputs.map((input) => ({
        size_label: this.sizeLabel(input),
        quantity: Number(input.quantity_available),
      })),
      publishing,
    });
  }

  private toPrice(p?: string | null): Prisma.Decimal | null {
    if (p === undefined || p === null || p === '') return null;
    return new Prisma.Decimal(p);
  }

  private normAttrs(a: Record<string, string> | undefined) {
    if (!a || typeof a !== 'object') return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(a)) {
      const key = String(k).trim().toLowerCase();
      const val = String(v ?? '').trim();
      if (key && val) out[key] = val;
    }
    return out;
  }

  async list(productId: string) {
    return (this.prisma as any).productVariant.findMany({
      where: { product_id: productId, is_active: true },
      orderBy: { created_at: 'asc' },
    });
  }

  async create(userId: string, productId: string, input: UpsertInput) {
    const product = await this.assertSellerOwns(userId, productId);
    await this.assertSizes(product, [input]);
    const attrs = this.normAttrs(input.attributes);
    const label = this.sizeLabel(input);
    if (!Object.keys(attrs).length && !label) {
      throw new BadRequestException(
        'Variant must have at least one attribute (e.g. size or color).',
      );
    }
    const created = await (this.prisma as any).productVariant.create({
      data: {
        product_id: productId,
        sku: input.sku || null,
        size_label: label || null,
        attributes: label ? { ...attrs, size: label } : attrs,
        price: this.toPrice(input.price),
        quantity_available: this.wholeQuantity(
          Number(input.quantity_available),
        ),
        image_url: input.image_url || null,
        is_active: input.is_active ?? true,
      },
    });
    await syncProductQuantity(this.prisma, productId);
    return created;
  }

  async update(
    userId: string,
    productId: string,
    variantId: string,
    input: UpsertInput,
  ) {
    const product = await this.assertSellerOwns(userId, productId);
    const existing = await (this.prisma as any).productVariant.findUnique({
      where: { id: variantId },
    });
    if (!existing || existing.product_id !== productId) {
      throw new NotFoundException('Variant not found');
    }
    const label = this.sizeLabel({
      ...input,
      size_label: input.size_label ?? existing.size_label,
    });
    await this.assertSizes(product, [
      {
        ...input,
        size_label: label,
        quantity_available: Number(input.quantity_available),
      },
    ]);
    const updated = await (this.prisma as any).productVariant.update({
      where: { id: variantId },
      data: {
        sku: input.sku ?? existing.sku,
        size_label: label || existing.size_label,
        attributes: label
          ? { ...this.normAttrs(input.attributes), size: label }
          : this.normAttrs(input.attributes),
        price: this.toPrice(input.price),
        quantity_available: this.wholeQuantity(
          Number(input.quantity_available),
        ),
        image_url: input.image_url ?? existing.image_url,
        is_active: input.is_active ?? existing.is_active,
      },
    });
    await syncProductQuantity(this.prisma, productId);
    return updated;
  }

  async remove(userId: string, productId: string, variantId: string) {
    await this.assertSellerOwns(userId, productId);
    await (this.prisma as any).productVariant.delete({
      where: { id: variantId },
    });
    await syncProductQuantity(this.prisma, productId);
    return { deleted: true };
  }

  /**
   * Replaces the variant set for a product. Existing variants referenced by
   * orders are kept (soft-deactivated if removed from the input) so we don't
   * orphan order_items.
   */
  async replaceAll(userId: string, productId: string, inputs: UpsertInput[]) {
    const product = await this.assertSellerOwns(userId, productId);
    await this.assertSizes(product, inputs, product.status === 'active');

    const incomingIds = new Set(inputs.map((i) => i.id).filter(Boolean));
    const existing = await (this.prisma as any).productVariant.findMany({
      where: { product_id: productId },
      select: { id: true, _count: { select: { order_items: true } } },
    });

    const toRemove = existing.filter((e: any) => !incomingIds.has(e.id));

    return this.prisma
      .$transaction(async (tx) => {
        // Soft-deactivate variants that have orders, hard-delete otherwise.
        for (const r of toRemove) {
          if (r._count.order_items > 0) {
            await (tx as any).productVariant.update({
              where: { id: r.id },
              data: { is_active: false },
            });
          } else {
            await (tx as any).productVariant.delete({ where: { id: r.id } });
          }
        }

        const upserted: any[] = [];
        for (const inp of inputs) {
          const attrs = this.normAttrs(inp.attributes);
          const label = this.sizeLabel(inp);
          if (!Object.keys(attrs).length && !label) continue;
          const data = {
            sku: inp.sku || null,
            size_label: label || null,
            attributes: label ? { ...attrs, size: label } : attrs,
            price: this.toPrice(inp.price),
            quantity_available: this.wholeQuantity(
              Number(inp.quantity_available),
            ),
            image_url: inp.image_url || null,
            is_active: inp.is_active ?? true,
          };

          if (inp.id) {
            upserted.push(
              await (tx as any).productVariant.update({
                where: { id: inp.id },
                data,
              }),
            );
          } else {
            upserted.push(
              await (tx as any).productVariant.create({
                data: { product_id: productId, ...data },
              }),
            );
          }
        }
        return upserted;
      })
      .then(async (upserted) => {
        await syncProductQuantity(this.prisma, productId);
        return upserted;
      });
  }
}
