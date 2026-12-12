import { CATALOG, catalogSlugs, type CatalogNode } from './catalog-data';
import { matchCategoryName } from '../product/category-matcher';
import {
  getSubcategoriesForCategory,
  matchSubcategoryName,
} from '../product/category-taxonomy';

function flattenNodes(nodes: CatalogNode[]): CatalogNode[] {
  const out: CatalogNode[] = [];
  for (const node of nodes) {
    out.push(node);
    if (node.children?.length) {
      out.push(...flattenNodes(node.children));
    }
  }
  return out;
}

describe('Category catalog integrity & Jumia-scale expansion', () => {
  it('ensures every category and subcategory has a globally unique name and slug', () => {
    const all = flattenNodes(CATALOG);
    const seenNames = new Map<string, string>();
    const seenSlugs = new Map<string, string>();

    for (const node of all) {
      const nameKey = node.name.trim().toLowerCase();
      const slugKey = node.slug.trim().toLowerCase();

      expect(nameKey.length).toBeGreaterThan(0);
      expect(slugKey).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      expect(seenNames.has(nameKey)).toBe(false);
      expect(seenSlugs.has(slugKey)).toBe(false);

      seenNames.set(nameKey, node.name);
      seenSlugs.set(slugKey, node.slug);

      const attrKeys = new Set<string>();
      for (const attr of node.attributes) {
        expect(attrKeys.has(attr.key)).toBe(false);
        attrKeys.add(attr.key);
      }
    }

    expect(catalogSlugs().length).toBe(all.length);
    expect(CATALOG.length).toBeGreaterThanOrEqual(24);
    expect(all.length).toBeGreaterThanOrEqual(190);
  });

  it('matches new marketplace categories and subcategories accurately', () => {
    const dbCategories = CATALOG.map((c) => c.name);

    expect(
      matchCategoryName(undefined, dbCategories, {
        title: 'Hisense 200L Double Door Refrigerator Chest Freezer',
      }),
    ).toBe('Appliances');

    expect(
      matchCategoryName(undefined, dbCategories, {
        title: 'PlayStation 5 Slim Console with DualSense Controller',
      }),
    ).toBe('Gaming');

    expect(
      matchCategoryName(undefined, dbCategories, {
        title: '3-Piece Hardshell Trolley Suitcase Luggage Set with TSA Lock',
      }),
    ).toBe('Luggage & Travel');

    expect(
      matchCategoryName(undefined, dbCategories, {
        title: 'Automatic 48 Egg Incubator Poultry Feeder Kit',
      }),
    ).toBe('Agriculture & Farming');

    expect(
      matchSubcategoryName(undefined, 'Appliances', {
        title: 'Nasco 1.5HP Inverter Split AC Air Conditioner',
      }),
    ).toBe('Air Conditioners');

    expect(
      matchSubcategoryName(undefined, 'Gaming', {
        title: 'Sony PS5 DualSense Wireless Controller',
      }),
    ).toBe('PlayStation Consoles & Games');

    expect(
      matchSubcategoryName(undefined, 'Luggage & Travel', {
        title: '24-Inch Hardshell Carry-On Suitcase Trolley Bag',
      }),
    ).toBe('Suitcases & Trolley Bags');

    expect(
      getSubcategoriesForCategory('Shoes & Footwear').map((s) => s.name),
    ).toEqual(
      expect.arrayContaining([
        'Sneakers',
        'Loafers & Formal Shoes',
        'Heels & Wedges',
        'Work & Safety Boots',
      ]),
    );
  });
});
