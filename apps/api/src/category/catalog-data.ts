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
  'Navy',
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

// Note: Brand, Condition, Warranty, and SKU live in the shared product form,
// so category schemas never duplicate them.
const fashionShared: CatalogAttribute[] = [
  sel('gender', 'Gender', ['Men', 'Women', 'Unisex', 'Boys', 'Girls']),
  multi('colour', 'Colour', colours),
  sel('material', 'Material', [
    'Cotton',
    'Polyester',
    'Denim',
    'Leather',
    'Wool',
    'Silk',
    'Linen',
    'Blend',
    'Other',
  ]),
];

const footwearShared: CatalogAttribute[] = [
  sel('gender', 'Gender', ['Men', 'Women', 'Unisex', 'Boys', 'Girls']),
  multi('colour', 'Colour', colours),
  sel('material', 'Upper material', [
    'Leather',
    'Mesh / Knit',
    'Canvas',
    'Suede',
    'Synthetic',
    'Rubber',
    'Other',
  ]),
  sel('closure', 'Closure', ['Lace-up', 'Slip-on', 'Velcro', 'Buckle', 'Zip']),
];

const electronicsShared: CatalogAttribute[] = [
  text('model', 'Model'),
  multi('colour', 'Colour', colours),
];

const homeShared: CatalogAttribute[] = [
  sel('material', 'Material', [
    'Wood',
    'Metal',
    'Fabric',
    'Plastic',
    'Glass',
    'Leather',
    'Ceramic',
    'Other',
  ]),
  multi('colour', 'Colour', colours),
  bool('assembly_required', 'Assembly required'),
];

const beautyShared: CatalogAttribute[] = [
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
];

const groceryShared: CatalogAttribute[] = [
  text('weight_or_volume', 'Weight or volume'),
  text('expiry_date', 'Expiry date'),
  sel('storage', 'Storage', ['Ambient', 'Refrigerated', 'Frozen']),
];

export const CATALOG: CatalogNode[] = [
  {
    name: 'Fashion',
    slug: 'fashion',
    size_scheme: 'alpha',
    has_dimensions: false,
    attributes: fashionShared,
    children: [
      {
        name: 'Shirts',
        slug: 'shirts',
        size_scheme: 'alpha',
        has_dimensions: false,
        attributes: [
          sel('fit', 'Fit', ['Slim', 'Regular', 'Oversized']),
          sel('sleeve', 'Sleeve', ['Short', 'Long']),
          sel('neckline', 'Collar / Neckline', [
            'Collar',
            'Mandarin',
            'Button-down',
            'Cuban',
          ]),
          text('pattern', 'Pattern'),
        ],
      },
      {
        name: 'T-Shirts & Polos',
        slug: 'shirts-tshirts',
        size_scheme: 'alpha',
        has_dimensions: false,
        attributes: [
          sel('fit', 'Fit', ['Slim', 'Regular', 'Oversized']),
          sel('sleeve', 'Sleeve', ['Short', 'Long', 'Sleeveless']),
          sel('neckline', 'Neckline', ['Round', 'V-neck', 'Polo', 'Henley']),
        ],
      },
      {
        name: 'Trousers & Chinos',
        slug: 'trousers-chinos',
        size_scheme: 'numeric_waist',
        has_dimensions: false,
        attributes: [
          sel('fit', 'Fit', ['Slim', 'Regular', 'Relaxed', 'Cargo']),
          sel('rise', 'Rise', ['Low', 'Mid', 'High']),
          sel('length', 'Length', ['Short', 'Regular', 'Long']),
        ],
      },
      {
        name: 'Jeans & Denim',
        slug: 'trousers-jeans',
        size_scheme: 'numeric_waist',
        has_dimensions: false,
        attributes: [
          sel('fit', 'Fit', ['Skinny', 'Slim', 'Straight', 'Baggy', 'Wide']),
          sel('rise', 'Rise', ['Low', 'Mid', 'High']),
          sel('wash', 'Wash', [
            'Light',
            'Medium',
            'Dark',
            'Black',
            'Distressed',
          ]),
        ],
      },
      {
        name: 'Shorts',
        slug: 'shorts',
        size_scheme: 'numeric_waist',
        has_dimensions: false,
        attributes: [
          sel('style', 'Style', [
            'Denim',
            'Cargo',
            'Chino',
            'Athletic',
            'Casual',
          ]),
          sel('length', 'Length', ['Above knee', 'Knee length', 'Below knee']),
        ],
      },
      {
        name: 'Dresses & Skirts',
        slug: 'dresses-skirts',
        size_scheme: 'alpha',
        has_dimensions: false,
        attributes: [
          sel('length', 'Length', ['Mini', 'Midi', 'Maxi']),
          sel('occasion', 'Occasion', ['Casual', 'Formal', 'Party', 'Work']),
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
        name: 'Suits & Workwear',
        slug: 'suits-workwear',
        size_scheme: 'alpha',
        has_dimensions: false,
        attributes: [
          sel('fit', 'Fit', ['Slim', 'Tailored', 'Regular']),
          sel('piece_type', 'Type', [
            '2-Piece Suit',
            '3-Piece Suit',
            'Blazer',
            'Office Dress',
            'Corporate Set',
          ]),
        ],
      },
      {
        name: 'African Wear & Kente',
        slug: 'african-wear',
        size_scheme: 'alpha',
        has_dimensions: false,
        attributes: [
          sel('fabric', 'Fabric', [
            'Ankara',
            'Kente',
            'Lace',
            'Batik',
            'Fugu / Smock',
          ]),
          sel('style', 'Style', [
            'Kaftan',
            'Agbada',
            'Dashiki',
            'Boubou',
            'Smock',
            'Two-Piece',
          ]),
          sel('occasion', 'Occasion', ['Casual', 'Traditional', 'Ceremony']),
        ],
      },
      {
        name: 'Underwear & Sleepwear',
        slug: 'underwear-sleepwear',
        size_scheme: 'alpha',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Pyjamas',
            'Lingerie',
            'Boxers / Briefs',
            'Loungewear',
            'Robe',
            'Shapewear',
          ]),
          num('pack_quantity', 'Pieces in pack'),
        ],
      },
      {
        name: 'Bags & Handbags',
        slug: 'bags',
        size_scheme: 'one_size',
        has_dimensions: true,
        attributes: [
          sel('bag_type', 'Bag type', [
            'Backpack',
            'Handbag',
            'Tote',
            'Crossbody',
            'Clutch',
            'Duffel / Luggage',
            'Wallet',
          ]),
          num('capacity', 'Capacity', 'L'),
          num('compartments', 'Compartments'),
        ],
      },
      {
        name: 'Watches & Jewellery',
        slug: 'watches-jewellery',
        size_scheme: 'one_size',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Watch',
            'Necklace / Chain',
            'Ring',
            'Bracelet',
            'Earrings',
            'Anklet',
            'Jewelry Set',
          ]),
          text('stone_or_metal', 'Metal / stone'),
          bool('water_resistant', 'Water resistant'),
        ],
      },
      {
        name: 'Hats, Caps & Eyewear',
        slug: 'hats-caps-eyewear',
        size_scheme: 'one_size',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Baseball Cap',
            'Bucket Hat',
            'Beanie',
            'Sunglasses',
            'Frames',
            'Belt / Scarf',
          ]),
        ],
      },
      {
        name: "Kids' Clothing",
        slug: 'kids-clothing',
        size_scheme: 'kids_age',
        has_dimensions: false,
        attributes: [text('character_theme', 'Style / theme')],
      },
    ],
  },
  {
    name: 'Shoes & Footwear',
    slug: 'shoes-footwear',
    size_scheme: 'numeric_shoe',
    has_dimensions: false,
    attributes: footwearShared,
    children: [
      {
        name: 'Sneakers',
        slug: 'sneakers',
        size_scheme: 'numeric_shoe',
        has_dimensions: false,
        attributes: [
          sel('style', 'Style', [
            'Low-top',
            'High-top',
            'Running',
            'Lifestyle',
            'Chunky',
          ]),
          text('sole_material', 'Sole material'),
        ],
      },
      {
        name: 'Shoes',
        slug: 'shoes-sneakers',
        size_scheme: 'numeric_shoe',
        has_dimensions: false,
        attributes: [
          sel('shoe_type', 'Shoe type', [
            'Casual',
            'Loafers',
            'Oxford / Derby',
            'Brogues',
            'Flats',
          ]),
          text('sole_material', 'Sole material'),
        ],
      },
      {
        name: 'Sandals & Slippers',
        slug: 'sandals-slippers',
        size_scheme: 'numeric_shoe',
        has_dimensions: false,
        attributes: [
          sel('style', 'Style', [
            'Slides',
            'Leather Sandals',
            'Crocs / Clogs',
            'Flip-flops',
            'Birkenstock-style',
          ]),
        ],
      },
      {
        name: 'Heels & Wedges',
        slug: 'heels-wedges',
        size_scheme: 'numeric_shoe',
        has_dimensions: false,
        attributes: [
          sel('heel_type', 'Heel type', [
            'Stiletto',
            'Block heel',
            'Wedge',
            'Kitten heel',
            'Platform',
          ]),
          num('heel_height_cm', 'Heel height', 'cm'),
        ],
      },
      {
        name: 'Boots',
        slug: 'boots',
        size_scheme: 'numeric_shoe',
        has_dimensions: false,
        attributes: [
          sel('boot_style', 'Style', [
            'Chelsea',
            'Combat',
            'Ankle',
            'Work / Safety',
            'Knee-high',
          ]),
        ],
      },
      {
        name: "Kids' Shoes",
        slug: 'kids-shoes',
        size_scheme: 'numeric_shoe',
        has_dimensions: false,
        attributes: [
          sel('shoe_type', 'Type', [
            'Sneakers',
            'School Shoes',
            'Sandals',
            'Boots',
          ]),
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
          sel('sim_type', 'SIM type', ['Single', 'Dual', 'eSIM']),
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
        name: 'Tablets',
        slug: 'tablets',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          num('storage_gb', 'Storage', 'GB'),
          num('ram_gb', 'RAM', 'GB'),
          num('screen_size', 'Screen size', 'in'),
          sel('connectivity', 'Connectivity', [
            'Wi-Fi only',
            'Wi-Fi + Cellular',
          ]),
        ],
      },
      {
        name: 'Smartwatches',
        slug: 'smartwatches',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          text('compatibility', 'Compatibility'),
          num('case_size_mm', 'Case size', 'mm'),
          bool('water_resistant', 'Water resistant'),
        ],
      },
      {
        name: 'TVs & Monitors',
        slug: 'tvs-monitors',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          num('screen_size', 'Screen size', 'in'),
          sel('resolution', 'Resolution', ['HD', 'FHD', '2K', '4K']),
          text('panel_type', 'Panel type'),
          bool('smart_tv', 'Smart TV'),
          num('refresh_rate', 'Refresh rate', 'Hz'),
        ],
      },
      {
        name: 'Audio & Headphones',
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
        name: 'Cameras & Drones',
        slug: 'cameras-drones',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('camera_type', 'Type', [
            'DSLR / Mirrorless',
            'Action Cam',
            'Drone',
            'Ring Light / Studio',
            'Lens / Accessory',
          ]),
          text('resolution', 'Max resolution'),
        ],
      },
      {
        name: 'Gaming & Consoles',
        slug: 'gaming-consoles',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('platform', 'Platform', [
            'PlayStation',
            'Xbox',
            'Nintendo',
            'PC Gaming',
            'Mobile Gaming',
          ]),
          num('storage_gb', 'Storage', 'GB'),
        ],
      },
      {
        name: 'Networking & Wi-Fi',
        slug: 'networking-wifi',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('device_type', 'Type', [
            'Router',
            'Starlink',
            'MiFi',
            'Wi-Fi Extender',
            'Switch / Cable',
          ]),
          sel('network', 'Speed / Band', [
            '4G LTE',
            '5G',
            'Wi-Fi 5',
            'Wi-Fi 6',
          ]),
        ],
      },
      {
        name: 'Solar & Power Solutions',
        slug: 'solar-power',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('power_type', 'Type', [
            'Power Station',
            'Solar Panel',
            'Inverter',
            'UPS / Stabilizer',
            'Extension Board',
          ]),
          num('capacity_wh', 'Capacity / Output', 'W / Wh'),
        ],
      },
      {
        name: 'Storage & Memory',
        slug: 'storage-memory',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('media_type', 'Type', [
            'SSD',
            'External HDD',
            'Flash Drive',
            'SD / Memory Card',
            'RAM',
          ]),
          text('capacity', 'Capacity (e.g. 1TB)'),
        ],
      },
      {
        name: 'Printers & Scanners',
        slug: 'printers-scanners',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('printer_type', 'Type', [
            'Inkjet',
            'Laser',
            'Thermal / Receipt',
            'Scanner',
            'Toner / Ink',
          ]),
          bool('wireless', 'Wi-Fi / Bluetooth'),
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
        name: 'Cookware & Dining',
        slug: 'cookware-dining',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          num('pieces_in_set', 'Pieces in set'),
          bool('non_stick', 'Non-stick'),
        ],
      },
      {
        name: 'Fans & Cooling',
        slug: 'fans-cooling',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('cooling_type', 'Type', [
            'Standing Fan',
            'Rechargeable Fan',
            'Ceiling Fan',
            'Air Conditioner',
            'Humidifier',
          ]),
          num('power', 'Power', 'W'),
        ],
      },
      {
        name: 'Bedding & Curtains',
        slug: 'bedding-curtains',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('bed_size', 'Bed size', ['Single', 'Double', 'Queen', 'King']),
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
      {
        name: 'Storage & Cleaning',
        slug: 'storage-cleaning',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [text('type', 'Type'), num('capacity', 'Capacity', 'L')],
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
          sel('product_form', 'Product form', [
            'Cream',
            'Gel',
            'Oil',
            'Serum',
            'Soap',
          ]),
        ],
      },
      {
        name: 'Hair Care & Wigs',
        slug: 'hair-care',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          text('hair_type', 'Hair type / texture'),
          text('length_inches', 'Length (inches)'),
          text('product_form', 'Type (Wig, Oil, Bundles…)'),
        ],
      },
      {
        name: 'Makeup',
        slug: 'makeup',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          text('shade', 'Shade'),
          sel('finish', 'Finish', ['Matte', 'Glossy', 'Dewy', 'Satin']),
          text('product_type', 'Product type'),
        ],
      },
      {
        name: 'Fragrance & Perfumes',
        slug: 'fragrance',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('gender', 'Gender', ['Men', 'Women', 'Unisex']),
          sel('concentration', 'Concentration', [
            'EDT',
            'EDP',
            'Parfum',
            'Body Mist',
            'Oil',
          ]),
          num('volume', 'Volume', 'ml'),
        ],
      },
      {
        name: 'Body Care & Bath',
        slug: 'body-care',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('product_form', 'Type', [
            'Body Lotion',
            'Shea / Body Butter',
            'Body Wash',
            'Scrub',
            'Soap',
          ]),
        ],
      },
      {
        name: 'Grooming & Shaving',
        slug: 'grooming-shaving',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Clipper / Trimmer',
            'Beard Care',
            'Shaver / Razor',
            'Oral Care',
          ]),
          bool('rechargeable', 'Rechargeable'),
        ],
      },
      {
        name: 'Nails & Manicure',
        slug: 'nails-manicure',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('nail_type', 'Type', [
            'Press-On Nails',
            'Gel Polish',
            'Nail Polish',
            'UV Lamp / Tools',
          ]),
        ],
      },
    ],
  },
  {
    name: 'Sports & Fitness',
    slug: 'sports-fitness',
    size_scheme: 'alpha',
    has_dimensions: false,
    attributes: [
      sel('gender', 'Gender', ['Men', 'Women', 'Unisex', 'Boys', 'Girls']),
      multi('colour', 'Colour', colours),
    ],
    children: [
      {
        name: 'Sportswear & Jerseys',
        slug: 'sportswear',
        size_scheme: 'alpha',
        has_dimensions: false,
        attributes: [
          text('sport_type', 'Sport / team'),
          text('material', 'Material'),
        ],
      },
      {
        name: 'Football Boots & Trainers',
        slug: 'football-boots-trainers',
        size_scheme: 'numeric_shoe',
        has_dimensions: false,
        attributes: [
          sel('surface', 'Surface', ['Turf', 'Grass', 'Indoor', 'Road']),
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
      {
        name: 'Outdoor & Camping',
        slug: 'outdoor-camping',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [text('item_type', 'Type')],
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
        name: 'Local Staples & Spices',
        slug: 'local-staples-spices',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('spice_level', 'Spice level', [
            'Mild',
            'Medium',
            'Hot',
            'Not spicy',
          ]),
          bool('organic', 'Organic / Natural'),
        ],
      },
      {
        name: 'Snacks & Baked Goods',
        slug: 'snacks-sweets',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          text('allergens', 'Allergens'),
          num('pack_quantity', 'Pack quantity'),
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
    name: 'Baby & Kids',
    slug: 'baby-kids',
    size_scheme: 'kids_age',
    has_dimensions: false,
    attributes: [
      sel('gender', 'For', ['Boys', 'Girls', 'Unisex']),
      multi('colour', 'Colour', colours),
    ],
    children: [
      {
        name: 'Baby Gear & Strollers',
        slug: 'baby-gear-strollers',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [text('age_range', 'Age range')],
      },
      {
        name: 'Diapers & Feeding',
        slug: 'diapers-feeding',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          text('age_or_stage', 'Stage / Size'),
          num('pack_quantity', 'Pack count'),
        ],
      },
      {
        name: 'Toys & Games',
        slug: 'toys-games',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          text('age_range', 'Recommended age'),
          bool('educational', 'Educational'),
        ],
      },
      {
        name: 'School Bags & Supplies',
        slug: 'school-bags-supplies',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [text('item_type', 'Type')],
      },
    ],
  },
  {
    name: 'Health & Wellness',
    slug: 'health-wellness',
    size_scheme: 'none',
    has_dimensions: false,
    attributes: [
      text('volume_or_count', 'Size / count'),
      text('expiry_date', 'Expiry date'),
    ],
    children: [
      {
        name: 'Vitamins & Supplements',
        slug: 'vitamins-supplements',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('form', 'Form', [
            'Capsules',
            'Tablets',
            'Powder',
            'Gummies',
            'Liquid',
          ]),
        ],
      },
      {
        name: 'Medical Devices',
        slug: 'medical-devices',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [text('device_type', 'Device type')],
      },
      {
        name: 'Herbal & Natural Remedies',
        slug: 'herbal-natural',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [bool('organic', '100% Natural / Organic')],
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
        ],
      },
      {
        name: 'Oils & Car Care',
        slug: 'oils-car-care',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          text('volume', 'Volume (e.g. 4L)'),
          text('grade', 'Grade / Type'),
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
          num('pack_quantity', 'Pack quantity'),
        ],
      },
    ],
  },
  {
    name: 'Tools & Hardware',
    slug: 'tools-hardware',
    size_scheme: 'none',
    has_dimensions: false,
    attributes: [
      sel('power_source', 'Power source', [
        'Manual',
        'Corded',
        'Battery / Cordless',
      ]),
    ],
    children: [
      {
        name: 'Power Tools',
        slug: 'power-tools',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [num('power', 'Power', 'W / V')],
      },
      {
        name: 'Hand Tools & Safety',
        slug: 'hand-tools',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [num('pieces_in_set', 'Pieces in set')],
      },
    ],
  },
  {
    name: 'Pets & Animals',
    slug: 'pets-animals',
    size_scheme: 'none',
    has_dimensions: false,
    attributes: [
      sel('pet_type', 'Pet type', ['Dog', 'Cat', 'Bird', 'Fish', 'Other']),
    ],
    children: [
      {
        name: 'Pet Food & Treats',
        slug: 'pet-food-treats',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [text('weight', 'Weight (e.g. 5kg)')],
      },
      {
        name: 'Pet Accessories & Beds',
        slug: 'pet-accessories',
        size_scheme: 'alpha',
        has_dimensions: true,
        attributes: [multi('colour', 'Colour', colours)],
      },
    ],
  },
  {
    name: 'Gifts & Hampers',
    slug: 'gifts-hampers',
    size_scheme: 'none',
    has_dimensions: false,
    attributes: [
      sel('occasion', 'Occasion', [
        'Birthday',
        'Anniversary',
        'Valentine',
        'Corporate',
        'Thank You',
        'All Occasions',
      ]),
    ],
    children: [
      {
        name: 'Gift Boxes & Hampers',
        slug: 'gift-boxes-hampers',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [bool('customizable', 'Customizable message')],
      },
      {
        name: 'Flowers & Bouquets',
        slug: 'flowers-bouquets',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [multi('colour', 'Colour', colours)],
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
