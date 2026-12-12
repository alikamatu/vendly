export interface ProductDimensions {
  length?: number | null;
  width?: number | null;
  height?: number | null;
  unit?: 'cm' | 'mm' | 'in' | 'm';
}

export interface ProductWeight {
  value?: number | null;
  unit?: 'kg' | 'g' | 'lb';
}

export interface StructuredProductAttributes {
  subcategory?: string;
  dimensions?: ProductDimensions;
  weight?: ProductWeight;
  color?: string;
  material?: string;
  size?: string;
  warranty?: string;
  sku?: string;
  [key: string]: unknown;
}

export interface CategorySubtabGroup {
  bucket: string;
  categoryTokens: string[];
  subtabs: string[];
}

export const CATEGORY_SUBTAB_GROUPS: CategorySubtabGroup[] = [
  {
    bucket: 'electronics',
    categoryTokens: ['electronic', 'tech', 'gadget', 'computer', 'phone'],
    subtabs: [
      'Phones',
      'Laptops',
      'Tablets',
      'Desktops & PCs',
      'Audio & Headphones',
      'Smartwatches',
      'TVs & Monitors',
      'Cameras & Drones',
      'Gaming',
      'Solar & Power Solutions',
      'Networking & Wi-Fi',
      'Smart Home & Security',
      'Storage & Memory',
      'Printers & Scanners',
      'Feature Phones',
      'Phone Cases & Screen Protectors',
      'Power Banks',
      'Home Theater & Soundbars',
      'Projectors & Streaming Devices',
      'Chargers & Accessories',
    ],
  },
  {
    bucket: 'fashion',
    categoryTokens: ['fashion', 'clothing', 'apparel', 'wear', 'shoes'],
    subtabs: [
      "Women's Dresses",
      "Women's Clothing",
      "Men's Clothing",
      'Sneakers',
      'Shoes',
      'Sandals & Slippers',
      'Heels & Formal Shoes',
      'Bags & Handbags',
      'African Wear & Kente',
      'Hoodies & Streetwear',
      'Jeans & Denim',
      'Lingerie & Sleepwear',
      'Workwear & Suits',
      'Watches & Accessories',
      'Eyewear & Caps',
      'Sportswear',
      'Modest & Islamic Wear',
      'Jumpsuits & Co-ords',
      'Swimwear & Beachwear',
      'Thrift & Vintage',
    ],
  },
  {
    bucket: 'jewelry & watches',
    categoryTokens: ['jewelry', 'jewellery', 'watch'],
    subtabs: [
      'Watches',
      'Smart & Luxury Bands',
      'Necklaces & Chains',
      'Rings',
      'Bracelets',
      'Earrings',
      "Men's Jewelry",
      'Anklets & Body Jewelry',
      'Luxury Sets',
    ],
  },
  {
    bucket: 'beauty & personal care',
    categoryTokens: ['beauty', 'personal care', 'skincare', 'cosmetic'],
    subtabs: [
      'Perfumes & Fragrances',
      'Skincare',
      'Hair & Wigs',
      'Makeup',
      'Body Care',
      'Grooming & Shaving',
      'Nails & Manicure',
      'Bath & Spa',
      'Oral Care',
      'Beauty Tools & Brushes',
    ],
  },
  {
    bucket: 'home & kitchen',
    categoryTokens: ['home', 'kitchen', 'living', 'appliance', 'furniture'],
    subtabs: [
      'Kitchen Appliances',
      'Cookware & Dining',
      'Fans & Cooling',
      'Furniture',
      'Bedding & Decor',
      'Lighting & Lamps',
      'Bathroom Essentials',
      'Garden & Outdoor Living',
      'Generators & Backup Power',
      'Storage & Cleaning',
    ],
  },
  {
    bucket: 'health & wellness',
    categoryTokens: ['health', 'wellness', 'medical', 'pharma'],
    subtabs: [
      'Vitamins & Supplements',
      'Medical Devices',
      'Fitness Recovery',
      'Aromatherapy',
      'Herbal & Natural Remedies',
      'Personal Hygiene',
      'Weight Management',
    ],
  },
  {
    bucket: 'sports & outdoors',
    categoryTokens: ['sport', 'outdoor', 'fitness', 'gym'],
    subtabs: [
      'Gym & Fitness',
      'Football & Team Sports',
      'Running & Training',
      'Outdoor & Camping',
      'Cycling & Mobility',
      'Swimming & Water Sports',
    ],
  },
  {
    bucket: 'food & beverages',
    categoryTokens: ['food', 'beverage', 'grocery', 'drink', 'snack'],
    subtabs: [
      'Local Staples & Spices',
      'Snacks & Sweets',
      'Coffee & Tea',
      'Drinks & Juices',
      'Oils & Pantry',
      'Fresh Produce & Groceries',
      'Baked Goods & Cakes',
      'Organic & Health Foods',
    ],
  },
  {
    bucket: 'baby & kids',
    categoryTokens: ['baby', 'kid', 'infant', 'toddler'],
    subtabs: [
      'Baby Gear & Strollers',
      'Diapers & Care',
      'Feeding',
      'Kids Clothing',
      'Kids Shoes',
      'School Bags & Supplies',
    ],
  },
  {
    bucket: 'books & stationery',
    categoryTokens: ['book', 'stationery'],
    subtabs: [
      'Books & Novels',
      'Textbooks & Study',
      'Business & Self-Help',
      "Children's Books",
      'Religious & Inspirational',
      'Notebooks & Pens',
    ],
  },
  {
    bucket: 'office supplies',
    categoryTokens: ['office', 'supplies'],
    subtabs: [
      'Printers & Tech',
      'Office Furniture',
      'Paper & Filing',
      'POS & Retail Equipment',
      'Packaging & Shipping',
    ],
  },
  {
    bucket: 'toys & games',
    categoryTokens: ['toy', 'game'],
    subtabs: [
      'Educational Toys',
      'Board & Card Games',
      'Plush & Dolls',
      'Remote Control & Drones',
      'Outdoor Play',
    ],
  },
  {
    bucket: 'vehicles & parts',
    categoryTokens: ['vehicle', 'auto', 'car', 'part', 'motor'],
    subtabs: [
      'Car Parts & Tires',
      'Car Electronics',
      'Motorbikes & Helmets',
      'Oils & Care',
      'Car Care & Detailing',
      'Interior Accessories',
    ],
  },
  {
    bucket: 'art & crafts',
    categoryTokens: ['art', 'craft'],
    subtabs: [
      'Paintings & Wall Art',
      'Craft Supplies',
      'Handmade & Carvings',
      'Kente & Woven Fabrics',
      'Beadwork & Jewelry Making',
    ],
  },
  {
    bucket: 'services',
    categoryTokens: ['service'],
    subtabs: [
      'Repairs & Tech',
      'Events & Media',
      'Home Services',
      'Beauty & Salon Services',
      'Delivery & Logistics',
      'Digital & Creative Services',
    ],
  },
  {
    bucket: 'pets & animals',
    categoryTokens: ['pet', 'animal', 'dog', 'cat'],
    subtabs: [
      'Dog Food & Treats',
      'Cat Supplies',
      'Pet Accessories & Beds',
      'Pet Grooming & Health',
    ],
  },
  {
    bucket: 'tools & hardware',
    categoryTokens: ['tool', 'hardware', 'construction', 'diy'],
    subtabs: ['Power Tools', 'Hand Tools', 'Electrical & Plumbing', 'Safety & Work Gear'],
  },
  {
    bucket: 'musical instruments',
    categoryTokens: ['music', 'instrument', 'dj'],
    subtabs: ['Guitars & Strings', 'Keyboards & Pianos', 'Drums & Percussion', 'Studio & DJ Gear'],
  },
  {
    bucket: 'gifts & hampers',
    categoryTokens: ['gift', 'hamper', 'party', 'flower', 'bouquet'],
    subtabs: [
      'Gift Boxes & Hampers',
      'Flowers & Bouquets',
      'Personalized Gifts',
      'Party & Event Decor',
      'Corporate & Festive Hampers',
      'Wedding Favors & Souvenirs',
    ],
  },
  {
    bucket: 'shoes & footwear',
    categoryTokens: ['footwear'],
    subtabs: [
      'Sneakers',
      'Loafers & Formal Shoes',
      'Sandals & Slippers',
      'Heels & Wedges',
      'Flats & Ballerinas',
      'Boots',
      'Running & Athletic Shoes',
      'Work & Safety Boots',
      "Kids' Shoes",
      'Shoe Care & Insoles',
    ],
  },
  {
    bucket: 'computing',
    categoryTokens: ['computing'],
    subtabs: [
      'Desktops & All-in-Ones',
      'Keyboards & Mice',
      'Computer Accessories',
      'Laptop Bags & Cooling Pads',
      'PC Components & GPUs',
      'Webcams & Conference Gear',
      'Software & Antivirus',
    ],
  },
  {
    bucket: 'appliances',
    categoryTokens: ['appliance'],
    subtabs: [
      'Refrigerators & Freezers',
      'Washing Machines & Dryers',
      'Air Conditioners',
      'Gas & Electric Cookers',
      'Microwaves & Ovens',
      'Water Dispensers',
      'Blenders, Mixers & Juicers',
      'Air Fryers & Rice Cookers',
      'Irons & Garment Steamers',
      'Vacuum Cleaners',
      'Generators & Inverters',
    ],
  },
  {
    bucket: 'gaming',
    categoryTokens: ['gaming'],
    subtabs: [
      'PlayStation Consoles & Games',
      'Xbox Consoles & Games',
      'Nintendo Consoles & Games',
      'Gaming PCs & Laptops',
      'Gaming Chairs & Desks',
      'Controllers & Gaming Headsets',
      'VR Headsets & Simulators',
      'Gift Cards & Digital Codes',
    ],
  },
  {
    bucket: 'luggage & travel',
    categoryTokens: ['luggage', 'travel', 'suitcase'],
    subtabs: [
      'Suitcases & Trolley Bags',
      'Travel Backpacks & Duffels',
      'Travel Organizers & Packing Cubes',
      'Travel Accessories & Locks',
    ],
  },
  {
    bucket: 'garden & outdoor living',
    categoryTokens: ['garden', 'patio', 'lawn'],
    subtabs: [
      'Patio & Outdoor Furniture',
      'Plants, Seeds & Planters',
      'Grills & Barbecue',
      'Lawn & Garden Tools',
      'Solar Outdoor Lighting',
    ],
  },
  {
    bucket: 'agriculture & farming',
    categoryTokens: ['agriculture', 'farming', 'farm', 'poultry'],
    subtabs: [
      'Farm Tools & Machinery',
      'Seeds & Seedlings',
      'Poultry & Livestock Supplies',
      'Irrigation & Water Pumps',
      'Fertilizers & Soil Care',
      'Agro-Processing Equipment',
    ],
  },
];

/** Quick popular subtabs shown when viewing "All" categories on /products */
export const POPULAR_SUBTABS: Array<{ label: string; categoryHint?: string }> = [
  { label: 'Phones', categoryHint: 'Electronics' },
  { label: 'Laptops', categoryHint: 'Electronics' },
  { label: 'Tablets', categoryHint: 'Electronics' },
  { label: 'Sneakers', categoryHint: 'Fashion' },
  { label: "Women's Dresses", categoryHint: 'Fashion' },
  { label: 'Shoes', categoryHint: 'Fashion' },
  { label: 'Watches' },
  { label: 'Perfumes & Fragrances', categoryHint: 'Beauty & Personal Care' },
  { label: 'Bags & Handbags', categoryHint: 'Fashion' },
  { label: 'Audio & Headphones', categoryHint: 'Electronics' },
  { label: 'Hair & Wigs', categoryHint: 'Beauty & Personal Care' },
  { label: 'Skincare', categoryHint: 'Beauty & Personal Care' },
  { label: 'African Wear & Kente', categoryHint: 'Fashion' },
  { label: 'Kitchen Appliances', categoryHint: 'Home & Kitchen' },
  { label: 'Solar & Power Solutions', categoryHint: 'Electronics' },
  { label: 'Gaming', categoryHint: 'Electronics' },
  { label: 'Gift Boxes & Hampers' },
];

export const DIMENSION_UNITS = ['cm', 'mm', 'in', 'm'] as const;
export const WEIGHT_UNITS = ['kg', 'g', 'lb'] as const;
export const WARRANTY_PRESETS = [
  'No Warranty',
  '3-Day Store Guarantee',
  '30-Day Warranty',
  '3-Month Warranty',
  '6-Month Warranty',
  '1-Year Warranty',
  '2-Year Warranty',
] as const;

export function getSubtabsForCategory(categoryName: string | null | undefined): string[] {
  const clean = (categoryName || '').trim().toLowerCase();
  if (!clean) return [];

  const exact = CATEGORY_SUBTAB_GROUPS.find((g) => g.bucket === clean);
  if (exact) return exact.subtabs;

  const partial = CATEGORY_SUBTAB_GROUPS.find((g) =>
    g.categoryTokens.some((tok) => clean.includes(tok)),
  );
  return partial ? partial.subtabs : [];
}

export function buildStructuredAttributes(input: {
  subcategory?: string;
  length?: string | number | null;
  width?: string | number | null;
  height?: string | number | null;
  dimensionUnit?: 'cm' | 'mm' | 'in' | 'm';
  weight?: string | number | null;
  weightUnit?: 'kg' | 'g' | 'lb';
  color?: string;
  material?: string;
  size?: string;
  warranty?: string;
  sku?: string;
}): StructuredProductAttributes {
  const out: StructuredProductAttributes = {};

  const sub = input.subcategory?.trim();
  if (sub) out.subcategory = sub;

  const parsePos = (v: string | number | null | undefined): number | null => {
    if (v === null || v === undefined || v === '') return null;
    const n = typeof v === 'number' ? v : Number.parseFloat(String(v));
    return Number.isFinite(n) && n > 0 ? Number(n.toFixed(2)) : null;
  };

  const l = parsePos(input.length);
  const w = parsePos(input.width);
  const h = parsePos(input.height);
  if (l !== null || w !== null || h !== null) {
    out.dimensions = {
      ...(l !== null ? { length: l } : {}),
      ...(w !== null ? { width: w } : {}),
      ...(h !== null ? { height: h } : {}),
      unit: input.dimensionUnit || 'cm',
    };
  }

  const wt = parsePos(input.weight);
  if (wt !== null) {
    out.weight = {
      value: wt,
      unit: input.weightUnit || 'kg',
    };
  }

  if (input.color?.trim()) out.color = input.color.trim();
  if (input.material?.trim()) out.material = input.material.trim();
  if (input.size?.trim()) out.size = input.size.trim();
  if (input.warranty?.trim()) out.warranty = input.warranty.trim();
  if (input.sku?.trim()) out.sku = input.sku.trim();

  return out;
}

export function formatDimensionsLabel(dimensions?: ProductDimensions | null): string | null {
  if (!dimensions) return null;
  const parts: string[] = [];
  if (dimensions.length) parts.push(`${dimensions.length}`);
  if (dimensions.width) parts.push(`${dimensions.width}`);
  if (dimensions.height) parts.push(`${dimensions.height}`);
  if (parts.length === 0) return null;
  const unit = dimensions.unit || 'cm';
  if (parts.length === 3) {
    return `${dimensions.length} × ${dimensions.width} × ${dimensions.height} ${unit}`;
  }
  const labeled: string[] = [];
  if (dimensions.length) labeled.push(`L ${dimensions.length}`);
  if (dimensions.width) labeled.push(`W ${dimensions.width}`);
  if (dimensions.height) labeled.push(`H ${dimensions.height}`);
  return `${labeled.join(' × ')} ${unit}`;
}

export function formatWeightLabel(weight?: ProductWeight | null): string | null {
  if (!weight || !weight.value) return null;
  return `${weight.value} ${weight.unit || 'kg'}`;
}
