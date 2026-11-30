import { BadRequestException } from '@nestjs/common';
import {
  assertAttributes,
  assertSizeStocks,
  sizesForScheme,
} from './catalog-rules';

describe('catalog rules', () => {
  const shirtDefs = [
    {
      key: 'fit',
      name: 'Fit',
      type: 'select' as const,
      options: ['Slim', 'Regular', 'Oversized'],
    },
    {
      key: 'material',
      name: 'Material',
      type: 'select' as const,
      options: ['Cotton'],
    },
  ];

  it('rejects dimensions on a shirt', () => {
    expect(() =>
      assertAttributes({
        attributes: { fit: 'Slim', dimensions: { length: 10 } },
        definitions: shirtDefs,
        hasDimensions: false,
        publishing: false,
      }),
    ).toThrow(BadRequestException);
  });

  it('rejects an attribute that does not belong to the category', () => {
    expect(() =>
      assertAttributes({
        attributes: { screen_size: 6 },
        definitions: shirtDefs,
        hasDimensions: false,
        publishing: false,
      }),
    ).toThrow(/does not apply/);
  });

  it('accepts a colour the seller typed themselves', () => {
    expect(() =>
      assertAttributes({
        attributes: { colour: ['Navy', 'Seafoam'] },
        definitions: [
          {
            key: 'colour',
            name: 'Colour',
            type: 'multi_select' as const,
            options: ['Black', 'White', 'Blue'],
          },
        ],
        hasDimensions: false,
        publishing: true,
      }),
    ).not.toThrow();
  });

  it('rejects a size outside the scheme and duplicate sizes', () => {
    expect(() =>
      assertSizeStocks({
        scheme: 'alpha',
        sizes: [{ size_label: '42', quantity: 1 }],
        publishing: true,
      }),
    ).toThrow(/not a size/);

    expect(() =>
      assertSizeStocks({
        scheme: 'alpha',
        sizes: [
          { size_label: 'M', quantity: 1 },
          { size_label: 'M', quantity: 2 },
        ],
        publishing: true,
      }),
    ).toThrow(/more than once/);
  });

  it('requires a stocked size to publish and lists preset sizes', () => {
    expect(() =>
      assertSizeStocks({
        scheme: 'numeric_shoe',
        sizes: [{ size_label: '42', quantity: 0 }],
        publishing: true,
      }),
    ).toThrow(/at least one size/);

    expect(sizesForScheme('numeric_waist')).toContain('32');
    expect(sizesForScheme('none')).toEqual([]);
  });

  it('rejects a quantity that is not a whole number', () => {
    expect(() =>
      assertSizeStocks({
        scheme: 'alpha',
        sizes: [{ size_label: 'L', quantity: 1.5 }],
        publishing: false,
      }),
    ).toThrow(/whole number/);
  });
});
