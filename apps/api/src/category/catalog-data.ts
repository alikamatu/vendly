export type SizeScheme =
  | 'alpha'
  | 'numeric_shoe'
  | 'numeric_waist'
  | 'kids_age'
  | 'one_size'
  | 'none';

export type AttributeType =
  | 'text'
  | 'number'
  | 'select'
  | 'multi_select'
  | 'boolean';

export interface CatalogAttribute {
  key: string;
  name: string;
  type: AttributeType;
  options?: string[];
  unit?: string;
  is_required?: boolean;
  is_filterable?: boolean;
}

export interface CatalogNode {
  name: string;
  slug: string;
  size_scheme: SizeScheme | null;
  has_dimensions: boolean;
  attributes: CatalogAttribute[];
  children?: CatalogNode[];
}

const colours = [
  'Black',
  'White',
  'Blue',
  'Red',
  'Green',
  'Yellow',
  'Brown',
  'Grey',
  'Pink',
  'Beige',
  'Multicolour',
];

function text(
  key: string,
  name: string,
  extra: Partial<CatalogAttribute> = {},
): CatalogAttribute {
  return { key, name, type: 'text', ...extra };
}
function num(
  key: string,
  name: string,
  unit?: string,
  extra: Partial<CatalogAttribute> = {},
): CatalogAttribute {
  return { key, name, type: 'number', unit, is_filterable: true, ...extra };
}
function sel(
  key: string,
  name: string,
  options: string[],
  extra: Partial<CatalogAttribute> = {},
): CatalogAttribute {
  return { key, name, type: 'select', options, is_filterable: true, ...extra };
}
function multi(key: string, name: string, options: string[]): CatalogAttribute {
  return { key, name, type: 'multi_select', options, is_filterable: true };
}
function bool(key: string, name: string): CatalogAttribute {
  return { key, name, type: 'boolean', is_filterable: true };
}

const fashionShared: CatalogAttribute[] = [
  text('brand', 'Brand', { is_filterable: true }),
  sel('gender', 'Gender', ['Men', 'Women', 'Unisex', 'Boys', 'Girls']),
  multi('colour', 'Colour', colours),
  sel('material', 'Material', [
    'Cotton',
    'Polyester',
    'Denim',
    'Leather',
    'Wool',
    'Silk',
    'Blend',
    'Other',
  ]),
  text('care_instructions', 'Care instructions'),
];

const electronicsShared: CatalogAttribute[] = [
  text('brand', 'Brand', { is_filterable: true }),
  text('model', 'Model'),
  sel('condition', 'Condition', ['New', 'Used', 'Refurbished']),
  num('warranty_months', 'Warranty', 'months'),
  multi('colour', 'Colour', colours),
];

const homeShared: CatalogAttribute[] = [
  text('brand', 'Brand', { is_filterable: true }),
  sel('material', 'Material', [
    'Wood',
    'Metal',
    'Fabric',
    'Plastic',
    'Glass',
    'Leather',
    'Other',
  ]),
  multi('colour', 'Colour', colours),
  bool('assembly_required', 'Assembly required'),
];

const beautyShared: CatalogAttribute[] = [
  text('brand', 'Brand', { is_filterable: true }),
  multi('skin_hair_type', 'Skin / hair type', [
    'Normal',
    'Dry',
    'Oily',
    'Combination',
    'Sensitive',
    'All hair',
  ]),
  text('volume_or_weight', 'Volume or weight'),
  text('expiry_date', 'Expiry date'),
  text('ingredients', 'Ingredients'),
];

const groceryShared: CatalogAttribute[] = [
  text('brand', 'Brand', { is_filterable: true }),
  text('weight_or_volume', 'Weight or volume'),
  text('expiry_date', 'Expiry date'),
  sel('storage', 'Storage', ['Ambient', 'Refrigerated', 'Frozen']),
];

export const CATALOG: CatalogNode[] = [
  {
    name: 'Fashion',
    slug: 'fashion',
    size_scheme: null,
    has_dimensions: false,
    attributes: fashionShared,
    children: [
      {
        name: 'Shirts & T-Shirts',
        slug: 'shirts-tshirts',
        size_scheme: 'alpha',
        has_dimensions: false,
        attributes: [
          sel('fit', 'Fit', ['Slim', 'Regular', 'Oversized']),
          sel('sleeve', 'Sleeve', ['Short', 'Long']),
          sel('neckline', 'Neckline', ['Round', 'V-neck', 'Polo', 'Collar']),
          text('pattern', 'Pattern'),
        ],
      },
      {
        name: 'Trousers & Jeans',
        slug: 'trousers-jeans',
        size_scheme: 'numeric_waist',
        has_dimensions: false,
        attributes: [
          sel('fit', 'Fit', ['Slim', 'Regular', 'Relaxed']),
          sel('rise', 'Rise', ['Low', 'Mid', 'High']),
          sel('length', 'Length', ['Short', 'Regular', 'Long']),
        ],
      },
      {
        name: 'Dresses & Skirts',
        slug: 'dresses-skirts',
        size_scheme: 'alpha',
        has_dimensions: false,
        attributes: [
          sel('length', 'Length', ['Mini', 'Midi', 'Maxi']),
          sel('occasion', 'Occasion', ['Casual', 'Formal', 'Party']),
          sel('sleeve', 'Sleeve', ['Sleeveless', 'Short', 'Long']),
        ],
      },
      {
        name: 'Jackets & Hoodies',
        slug: 'jackets-hoodies',
        size_scheme: 'alpha',
        has_dimensions: false,
        attributes: [
          bool('hooded', 'Hooded'),
          sel('closure', 'Closure', ['Zip', 'Button', 'Pullover']),
          sel('season', 'Season', ['Rain', 'Warm', 'All-season']),
        ],
      },
      {
        name: 'African Wear',
        slug: 'african-wear',
        size_scheme: 'alpha',
        has_dimensions: false,
        attributes: [
          sel('fabric', 'Fabric', ['Ankara', 'Kente', 'Lace', 'Batik']),
          text('style', 'Style'),
          sel('occasion', 'Occasion', ['Casual', 'Traditional', 'Ceremony']),
        ],
      },
      {
        name: 'Shoes & Sneakers',
        slug: 'shoes-sneakers',
        size_scheme: 'numeric_shoe',
        has_dimensions: false,
        attributes: [
          sel('shoe_type', 'Shoe type', [
            'Sneakers',
            'Loafers',
            'Boots',
            'Sandals',
            'Heels',
          ]),
          text('sole_material', 'Sole material'),
          sel('closure', 'Closure', ['Lace-up', 'Slip-on', 'Velcro']),
        ],
      },
      {
        name: 'Bags',
        slug: 'bags',
        size_scheme: 'one_size',
        has_dimensions: true,
        attributes: [
          sel('bag_type', 'Bag type', [
            'Backpack',
            'Handbag',
            'Tote',
            'Crossbody',
          ]),
          num('capacity', 'Capacity', 'L'),
          text('closure', 'Closure'),
          num('compartments', 'Number of compartments'),
        ],
      },
      {
        name: 'Watches & Jewellery',
        slug: 'watches-jewellery',
        size_scheme: 'one_size',
        has_dimensions: true,
        attributes: [
          text('type', 'Type'),
          text('strap_material', 'Strap material'),
          bool('water_resistant', 'Water resistant'),
          text('stone_or_metal', 'Stone / metal type'),
        ],
      },
      {
        name: "Kids' Clothing",
        slug: 'kids-clothing',
        size_scheme: 'kids_age',
        has_dimensions: false,
        attributes: [
          text('age_range', 'Age range'),
          text('character_theme', 'Character / theme'),
        ],
      },
    ],
  },
  {
    name: 'Electronics',
    slug: 'electronics',
    size_scheme: 'none',
    has_dimensions: false,
    attributes: electronicsShared,
    children: [
      {
        name: 'Phones',
        slug: 'phones',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          num('storage_gb', 'Storage', 'GB'),
          num('ram_gb', 'RAM', 'GB'),
          num('screen_size', 'Screen size', 'in'),
          num('battery_mah', 'Battery', 'mAh'),
          text('os', 'OS'),
          sel('sim_type', 'SIM type', ['Single', 'Dual']),
          sel('network', 'Network', ['4G', '5G']),
        ],
      },
      {
        name: 'Laptops & Computers',
        slug: 'laptops-computers',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          text('processor', 'Processor'),
          num('ram_gb', 'RAM', 'GB'),
          num('storage_gb', 'Storage', 'GB'),
          sel('storage_type', 'Storage type', ['SSD', 'HDD']),
          num('screen_size', 'Screen size', 'in'),
          text('gpu', 'GPU'),
          text('os', 'OS'),
        ],
      },
      {
        name: 'TVs & Monitors',
        slug: 'tvs-monitors',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          num('screen_size', 'Screen size', 'in'),
          sel('resolution', 'Resolution', ['HD', 'FHD', '4K']),
          text('panel_type', 'Panel type'),
          bool('smart_tv', 'Smart TV'),
          num('refresh_rate', 'Refresh rate', 'Hz'),
        ],
      },
      {
        name: 'Audio',
        slug: 'audio',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('audio_type', 'Type', ['Wired', 'Wireless']),
          num('battery_life', 'Battery life', 'hrs'),
          text('bluetooth', 'Bluetooth version'),
          bool('noise_cancelling', 'Noise cancelling'),
        ],
      },
      {
        name: 'Chargers & Cables',
        slug: 'chargers-cables',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          text('compatibility', 'Compatibility'),
          text('connector_type', 'Connector type'),
          num('wattage', 'Wattage', 'W'),
          num('length', 'Length', 'm'),
        ],
      },
    ],
  },
  {
    name: 'Home & Furniture',
    slug: 'home-furniture',
    size_scheme: 'none',
    has_dimensions: false,
    attributes: homeShared,
    children: [
      {
        name: 'Furniture',
        slug: 'furniture',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          num('seating_capacity', 'Seating capacity'),
          num('weight_capacity', 'Weight capacity', 'kg'),
          text('style', 'Style'),
        ],
      },
      {
        name: 'Kitchen Appliances',
        slug: 'kitchen-appliances',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          num('power', 'Power', 'W'),
          num('voltage', 'Voltage', 'V'),
          num('capacity', 'Capacity', 'L'),
          text('energy_rating', 'Energy rating'),
        ],
      },
      {
        name: 'Bedding & Curtains',
        slug: 'bedding-curtains',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('bed_size', 'Size', ['Single', 'Double', 'Queen', 'King']),
          num('thread_count', 'Thread count'),
          num('pieces_in_set', 'Pieces in set'),
        ],
      },
      {
        name: 'Decor & Lighting',
        slug: 'decor-lighting',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          text('type', 'Type'),
          text('power_source', 'Power source'),
          text('bulb_type', 'Bulb type'),
        ],
      },
    ],
  },
  {
    name: 'Beauty & Personal Care',
    slug: 'beauty-personal-care',
    size_scheme: 'none',
    has_dimensions: false,
    attributes: beautyShared,
    children: [
      {
        name: 'Skincare',
        slug: 'skincare',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          text('skin_concern', 'Skin concern'),
          text('spf', 'SPF'),
          sel('product_form', 'Product form', ['Cream', 'Gel', 'Oil', 'Serum']),
        ],
      },
      {
        name: 'Hair Care',
        slug: 'hair-care',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          text('hair_type', 'Hair type'),
          text('treatment_type', 'Treatment type'),
          text('product_form', 'Product form'),
        ],
      },
      {
        name: 'Makeup',
        slug: 'makeup',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          text('shade', 'Shade'),
          sel('finish', 'Finish', ['Matte', 'Glossy']),
          text('product_type', 'Product type'),
        ],
      },
      {
        name: 'Fragrance',
        slug: 'fragrance',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('gender', 'Gender', ['Men', 'Women', 'Unisex']),
          sel('concentration', 'Concentration', ['EDT', 'EDP', 'Parfum']),
          num('volume', 'Volume', 'ml'),
        ],
      },
    ],
  },
  {
    name: 'Groceries & Food',
    slug: 'groceries-food',
    size_scheme: 'none',
    has_dimensions: false,
    attributes: groceryShared,
    children: [
      {
        name: 'Fresh Produce',
        slug: 'fresh-produce',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          text('origin', 'Origin'),
          bool('organic', 'Organic'),
          sel('unit', 'Unit', ['kg', 'bunch', 'piece']),
        ],
      },
      {
        name: 'Packaged Foods',
        slug: 'packaged-foods',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          text('ingredients', 'Ingredients'),
          text('allergens', 'Allergens'),
          bool('halal', 'Halal'),
        ],
      },
      {
        name: 'Beverages',
        slug: 'beverages',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          text('volume', 'Volume'),
          bool('alcoholic', 'Alcoholic'),
          text('pack_size', 'Pack size'),
        ],
      },
    ],
  },
  {
    name: 'Sports & Fitness',
    slug: 'sports-fitness',
    size_scheme: null,
    has_dimensions: false,
    attributes: [],
    children: [
      {
        name: 'Sportswear',
        slug: 'sportswear',
        size_scheme: 'alpha',
        has_dimensions: false,
        attributes: [
          sel('gender', 'Gender', ['Men', 'Women', 'Unisex', 'Boys', 'Girls']),
          text('sport_type', 'Sport type'),
          text('material', 'Material'),
        ],
      },
      {
        name: 'Football Boots & Trainers',
        slug: 'football-boots-trainers',
        size_scheme: 'numeric_shoe',
        has_dimensions: false,
        attributes: [
          sel('surface', 'Surface', ['Turf', 'Grass', 'Indoor']),
          text('brand', 'Brand', { is_filterable: true }),
        ],
      },
      {
        name: 'Gym Equipment',
        slug: 'gym-equipment',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          num('weight', 'Weight', 'kg'),
          num('max_load', 'Max load', 'kg'),
          text('material', 'Material'),
        ],
      },
    ],
  },
  {
    name: 'Vehicles & Auto Parts',
    slug: 'vehicles-auto-parts',
    size_scheme: 'none',
    has_dimensions: false,
    attributes: [],
    children: [
      {
        name: 'Cars & Motorbikes',
        slug: 'cars-motorbikes',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          text('make', 'Make', { is_filterable: true }),
          text('model', 'Model'),
          num('year', 'Year'),
          num('mileage', 'Mileage', 'km'),
          sel('fuel_type', 'Fuel type', [
            'Petrol',
            'Diesel',
            'Hybrid',
            'Electric',
          ]),
          sel('transmission', 'Transmission', ['Manual', 'Automatic']),
          sel('condition', 'Condition', ['New', 'Used']),
        ],
      },
      {
        name: 'Parts & Accessories',
        slug: 'auto-parts-accessories',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          text('compatible_vehicle', 'Compatible make / model / year'),
          text('part_number', 'Part number'),
          sel('condition', 'Condition', ['New', 'Used']),
        ],
      },
    ],
  },
  {
    name: 'Books & Stationery',
    slug: 'books-stationery',
    size_scheme: 'none',
    has_dimensions: false,
    attributes: [],
    children: [
      {
        name: 'Books',
        slug: 'books',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          text('author', 'Author', { is_filterable: true }),
          text('publisher', 'Publisher'),
          text('isbn', 'ISBN'),
          text('language', 'Language'),
          sel('format', 'Format', ['Paperback', 'Hardcover']),
          num('pages', 'Pages'),
          text('edition', 'Edition'),
        ],
      },
      {
        name: 'School & Office Supplies',
        slug: 'school-office-supplies',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          text('type', 'Type'),
          text('brand', 'Brand', { is_filterable: true }),
          num('pack_quantity', 'Pack quantity'),
        ],
      },
    ],
  },
];

export function catalogSlugs(nodes: CatalogNode[] = CATALOG): string[] {
  const slugs: string[] = [];
  for (const node of nodes) {
    slugs.push(node.slug);
    if (node.children) slugs.push(...catalogSlugs(node.children));
  }
  return slugs;
}
