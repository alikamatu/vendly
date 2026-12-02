import { BadRequestException } from '@nestjs/common';
import type { AttributeType, SizeScheme } from './catalog-data';

export const SIZE_VALUES: Record<SizeScheme, string[]> = {
  alpha: ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL'],
  numeric_shoe: [
    '36',
    '37',
    '38',
    '39',
    '40',
    '41',
    '42',
    '43',
    '44',
    '45',
    '46',
  ],
  numeric_waist: ['28', '30', '32', '34', '36', '38', '40'],
  kids_age: ['0–3M', '3–6M', '6–12M', '1–2Y', '3–4Y', '5–6Y', '7–8Y', '9–10Y'],
  one_size: ['One Size'],
  none: [],
};

export const DIMENSION_KEYS = [
  'length',
  'width',
  'height',
  'dimension_unit',
  'dimensions',
];

export interface AttributeRule {
  key: string;
  name: string;
  type: AttributeType;
  options?: string[] | null;
  unit?: string | null;
  is_required?: boolean;
}

export interface SizeStockInput {
  size_label?: string | null;
  quantity: number;
  price_override?: number | string | null;
  sku?: string | null;
}

export function sizesForScheme(
  scheme: SizeScheme | null | undefined,
): string[] {
  if (!scheme || scheme === 'none') return [];
  return SIZE_VALUES[scheme] ?? [];
}

export function schemeUsesSizes(
  scheme: SizeScheme | null | undefined,
): boolean {
  return Boolean(scheme && scheme !== 'none');
}

function scalarText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean')
    return String(value);
  return '';
}

export function assertAttributes(input: {
  attributes: Record<string, unknown>;
  definitions: AttributeRule[];
  hasDimensions: boolean;
  publishing: boolean;
}) {
  const { attributes, definitions, hasDimensions, publishing } = input;
  const allowed = new Set(definitions.map((def) => def.key));
  allowed.add('subcategory');
  allowed.add('warranty');
  allowed.add('sku');
  allowed.add('brand');

  if (!hasDimensions) {
    for (const key of DIMENSION_KEYS) {
      if (attributes[key] != null && attributes[key] !== '') {
        throw new BadRequestException(
          'Dimensions do not apply to this category.',
        );
      }
    }
  }

  for (const key of Object.keys(attributes)) {
    if (DIMENSION_KEYS.includes(key)) continue;
    if (!allowed.has(key)) {
      throw new BadRequestException(
        `"${key}" does not apply to this category.`,
      );
    }
  }

  for (const def of definitions) {
    const value = attributes[def.key];
    const empty =
      value == null ||
      value === '' ||
      (Array.isArray(value) && value.length === 0);
    if (def.is_required && publishing && empty) {
      throw new BadRequestException(`${def.name} is required.`);
    }
    if (empty) continue;
    if (
      def.type === 'select' &&
      def.options &&
      !def.options.includes(scalarText(value))
    ) {
      throw new BadRequestException(
        `${def.name} must be one of: ${def.options.join(', ')}.`,
      );
    }
    if (def.type === 'multi_select' && def.options) {
      const values = Array.isArray(value)
        ? value.map((item) => scalarText(item))
        : scalarText(value)
            .split(',')
            .map((item) => item.trim());
      if (def.key === 'colour' || def.key === 'color') {
        if (values.some((item) => item.length > 40)) {
          throw new BadRequestException(
            `${def.name} must be 40 characters or less.`,
          );
        }
        continue;
      }
      const invalid = values.filter(
        (item) => item && !def.options!.includes(item),
      );
      if (invalid.length) {
        throw new BadRequestException(
          `${def.name} includes a value that does not apply.`,
        );
      }
    }
    if (def.type === 'number' && Number.isNaN(Number(value))) {
      throw new BadRequestException(`${def.name} must be a number.`);
    }
    if (
      def.type === 'boolean' &&
      typeof value !== 'boolean' &&
      value !== 'true' &&
      value !== 'false'
    ) {
      throw new BadRequestException(`${def.name} must be yes or no.`);
    }
  }
}

export function assertSizeStocks(input: {
  scheme: SizeScheme | null;
  sizes: SizeStockInput[];
  publishing: boolean;
}) {
  const { sizes, publishing } = input;
  if (!sizes.length) {
    if (publishing && schemeUsesSizes(input.scheme)) {
      throw new BadRequestException(
        'Add at least one size with stock before publishing.',
      );
    }
    return;
  }

  const seen = new Set<string>();
  for (const row of sizes) {
    const label = (row.size_label || '').trim();
    if (!label) throw new BadRequestException('Each size needs a label.');
    if (label.length > 40) {
      throw new BadRequestException(
        'Each size label must be 40 characters or less.',
      );
    }
    const key = label.toLowerCase();
    if (seen.has(key))
      throw new BadRequestException(`Size ${label} is listed more than once.`);
    seen.add(key);
    if (!Number.isInteger(row.quantity) || row.quantity < 0) {
      throw new BadRequestException(
        `Quantity for ${label} must be a whole number of 0 or more.`,
      );
    }
  }

  if (publishing && !sizes.some((row) => row.quantity > 0)) {
    throw new BadRequestException(
      'Add at least one size with stock before publishing.',
    );
  }
}
