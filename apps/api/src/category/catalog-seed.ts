import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CATALOG, catalogSlugs, type CatalogNode } from './catalog-data';

async function upsertNode(
  prisma: PrismaService,
  node: CatalogNode,
  parentId: string | null,
) {
  const existing = await prisma.category.findFirst({
    where: { OR: [{ slug: node.slug }, { name: node.name }] },
    select: { id: true },
  });

  const data = {
    name: node.name,
    slug: node.slug,
    parent_id: parentId,
    size_scheme: node.size_scheme,
    has_dimensions: node.has_dimensions,
    is_active: true,
  };

  const saved = existing
    ? await prisma.category.update({
        where: { id: existing.id },
        data,
        select: { id: true },
      })
    : await prisma.category.create({ data, select: { id: true } });

  await prisma.attributeDefinition.deleteMany({
    where: { category_id: saved.id },
  });
  if (node.attributes.length) {
    await prisma.attributeDefinition.createMany({
      data: node.attributes.map((attr, index) => ({
        category_id: saved.id,
        name: attr.name,
        key: attr.key,
        type: attr.type,
        options: attr.options
          ? (attr.options as unknown as Prisma.InputJsonValue)
          : undefined,
        unit: attr.unit,
        is_required: Boolean(attr.is_required),
        is_filterable: Boolean(attr.is_filterable),
        sort_order: index,
      })),
    });
  }

  for (const child of node.children ?? []) {
    await upsertNode(prisma, child, saved.id);
  }
}

export async function seedCategoryCatalog(prisma: PrismaService) {
  const slugs = catalogSlugs();
  const ready = await prisma.category.count({ where: { slug: { in: slugs } } });
  if (ready >= slugs.length) return { seeded: false, count: ready };

  for (const node of CATALOG) {
    await upsertNode(prisma, node, null);
  }

  await prisma.$executeRaw`
    UPDATE products AS p
    SET category_id = child.id
    FROM categories AS child
    JOIN categories AS parent ON parent.id = child.parent_id
    WHERE p.category_id IS NULL
      AND child.parent_id IS NOT NULL
      AND lower(p.attributes->>'subcategory') = lower(child.name)
      AND lower(p.category) = lower(parent.name)
  `;

  await prisma.$executeRaw`
    UPDATE products AS p
    SET category_id = c.id
    FROM categories AS c
    WHERE p.category_id IS NULL
      AND c.slug IS NOT NULL
      AND lower(p.category) = lower(c.name)
  `;

  await prisma.$executeRaw`
    INSERT INTO product_variants (id, product_id, attributes, quantity_available, is_active, created_at, updated_at)
    SELECT gen_random_uuid(), p.id, '{}'::jsonb, GREATEST(p.quantity_available, 0), true, NOW(), NOW()
    FROM products p
    WHERE NOT EXISTS (
      SELECT 1 FROM product_variants v WHERE v.product_id = p.id
    )
  `;

  return { seeded: true, count: slugs.length };
}
