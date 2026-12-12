import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateCategoryDto } from './dto/create-category.dto';
import { UpdateCategoryDto } from './dto/update-category.dto';
import { seedCategoryCatalog } from './catalog-seed';
import { sizesForScheme } from './catalog-rules';
import type { SizeScheme } from './catalog-data';

const CATEGORY_SELECT = {
  id: true,
  name: true,
  description: true,
  image_url: true,
  fields: true,
  created_at: true,
  updated_at: true,
} as const;

function serializeCategory<T extends { id: string }>(category: T) {
  return { ...category, id: category.id.toString() };
}

function slugifyKey(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function normalizeFields(fields: any[] | undefined): any[] {
  if (!fields) return [];
  return fields.map((f) => {
    const { name, key, ...rest } = f || {};
    const resolvedKey = (key || name || slugifyKey(rest.label || '')) as string;
    return { ...rest, key: resolvedKey };
  });
}

@Injectable()
export class CategoryService {
  constructor(private prisma: PrismaService) {}

  async tree() {
    await seedCategoryCatalog(this.prisma);
    const parents = await this.prisma.category.findMany({
      where: { parent_id: null, slug: { not: null }, is_active: true },
      orderBy: { name: 'asc' },
      include: {
        children: {
          where: { is_active: true },
          orderBy: { name: 'asc' },
          select: {
            id: true,
            name: true,
            slug: true,
            size_scheme: true,
            has_dimensions: true,
          },
        },
      },
    });
    return parents.map((parent) => ({
      id: parent.id,
      name: parent.name,
      slug: parent.slug,
      size_scheme: parent.size_scheme,
      has_dimensions: parent.has_dimensions,
      children: parent.children,
    }));
  }

  async schemaFor(id: string) {
    await seedCategoryCatalog(this.prisma);
    const category = await this.prisma.category.findUnique({
      where: { id },
      include: {
        attributes: { orderBy: { sort_order: 'asc' } },
        parent: { include: { attributes: { orderBy: { sort_order: 'asc' } } } },
      },
    });
    if (!category || !category.slug) {
      throw new NotFoundException('Category not found');
    }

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
      slug: category.slug,
      parent: category.parent
        ? {
            id: category.parent.id,
            name: category.parent.name,
            slug: category.parent.slug,
          }
        : null,
      size_scheme: scheme,
      sizes: sizesForScheme(scheme),
      has_dimensions: category.has_dimensions,
      attributes: [...merged.values()].map((attr) => ({
        id: attr.id,
        key: attr.key,
        name: attr.name,
        type: attr.type,
        options: attr.options,
        unit: attr.unit,
        is_required: attr.is_required,
        is_filterable: attr.is_filterable,
      })),
    };
  }

  async list(rootsOnly = false) {
    await seedCategoryCatalog(this.prisma);
    const categories = await this.prisma.category.findMany({
      where: rootsOnly
        ? { parent_id: null, is_active: true, slug: { not: null } }
        : undefined,
      select: CATEGORY_SELECT,
      orderBy: { name: 'asc' },
    });
    return categories.map(serializeCategory);
  }

  async getById(id: string) {
    const category = await this.prisma.category.findUnique({
      where: { id },
      select: CATEGORY_SELECT,
    });
    if (!category) {
      throw new NotFoundException('Category not found');
    }
    return serializeCategory(category);
  }

  async create(dto: CreateCategoryDto) {
    try {
      const category = await this.prisma.category.create({
        data: {
          name: dto.name,
          description: dto.description,
          image_url: dto.image_url,
          fields: normalizeFields(dto.fields ?? []),
        },
        select: CATEGORY_SELECT,
      });
      return serializeCategory(category);
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        throw new ConflictException('Category name already exists');
      }
      throw err;
    }
  }

  async update(id: string, dto: UpdateCategoryDto) {
    await this.getById(id);
    try {
      const category = await this.prisma.category.update({
        where: { id },
        data: {
          name: dto.name,
          description: dto.description,
          image_url: dto.image_url,
          fields:
            dto.fields !== undefined
              ? (normalizeFields(
                  dto.fields,
                ) as unknown as Prisma.InputJsonValue)
              : undefined,
        },
        select: CATEGORY_SELECT,
      });
      return serializeCategory(category);
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        throw new ConflictException('Category name already exists');
      }
      throw err;
    }
  }

  async remove(id: string) {
    const existing = await this.prisma.category.findUnique({
      where: { id },
      select: { id: true, name: true },
    });
    if (!existing) {
      throw new NotFoundException('Category not found');
    }

    const productCount = await this.prisma.product.count({
      where: { category: existing.name },
    });
    if (productCount > 0) {
      throw new BadRequestException(
        `Cannot delete category: ${productCount} product(s) reference it`,
      );
    }

    await this.prisma.category.delete({ where: { id } });
    return { message: 'Category deleted successfully' };
  }
}
