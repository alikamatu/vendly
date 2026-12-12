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
      {
        name: "Women's Tops & Blouses",
        slug: 'womens-tops-blouses',
        size_scheme: 'alpha',
        has_dimensions: false,
        attributes: [
          sel('style', 'Style', [
            'Blouse',
            'Crop Top',
            'Tank Top',
            'Camisole',
            'Bodysuit',
            'Tunic',
          ]),
          sel('sleeve', 'Sleeve', ['Sleeveless', 'Short', '3/4', 'Long']),
        ],
      },
      {
        name: 'Jumpsuits & Co-ords',
        slug: 'jumpsuits-coords',
        size_scheme: 'alpha',
        has_dimensions: false,
        attributes: [
          sel('style', 'Style', [
            'Jumpsuit',
            'Romper',
            'Two-Piece Set',
            'Lounge Set',
          ]),
          sel('occasion', 'Occasion', ['Casual', 'Party', 'Work', 'Vacation']),
        ],
      },
      {
        name: 'Modest & Islamic Wear',
        slug: 'modest-islamic-wear',
        size_scheme: 'alpha',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Abaya',
            'Hijab / Scarf',
            'Jalabiya / Thobe',
            'Kimono',
            'Prayer Dress',
          ]),
          sel('occasion', 'Occasion', ['Daily', 'Formal', 'Festive / Eid']),
        ],
      },
      {
        name: 'Swimwear & Beachwear',
        slug: 'swimwear-beachwear',
        size_scheme: 'alpha',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'One-Piece',
            'Bikini',
            'Swim Trunks',
            'Cover-Up / Sarong',
            'Rash Guard',
          ]),
        ],
      },
      {
        name: 'Maternity Wear',
        slug: 'maternity-wear',
        size_scheme: 'alpha',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Maternity Dress',
            'Nursing Top',
            'Maternity Trousers',
            'Support Belt',
          ]),
        ],
      },
      {
        name: 'Socks, Belts & Ties',
        slug: 'socks-belts-ties',
        size_scheme: 'one_size',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Socks',
            'Leather Belt',
            'Tie / Bowtie',
            'Suspenders',
            'Pocket Square',
          ]),
          num('pack_quantity', 'Pieces in pack'),
        ],
      },
      {
        name: 'Wedding & Occasion Wear',
        slug: 'wedding-occasion-wear',
        size_scheme: 'alpha',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Wedding Gown',
            'Bridesmaid Dress',
            'Tuxedo',
            'Engagement Attire',
            'Evening Gown',
          ]),
        ],
      },
      {
        name: 'Thrift & Vintage',
        slug: 'thrift-vintage',
        size_scheme: 'alpha',
        has_dimensions: false,
        attributes: [
          sel('era_style', 'Style', [
            'Y2K',
            '90s Vintage',
            'Streetwear',
            'Designer Pre-Loved',
            'Casual Thrift',
          ]),
        ],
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
      {
        name: 'Loafers & Formal Shoes',
        slug: 'loafers-formal-shoes',
        size_scheme: 'numeric_shoe',
        has_dimensions: false,
        attributes: [
          sel('style', 'Style', [
            'Loafer',
            'Oxford',
            'Derby',
            'Monk Strap',
            'Brogue',
            'Moccasin',
          ]),
        ],
      },
      {
        name: 'Flats & Ballerinas',
        slug: 'flats-ballerinas',
        size_scheme: 'numeric_shoe',
        has_dimensions: false,
        attributes: [
          sel('style', 'Style', [
            'Ballet Flat',
            'Mule',
            'Espadrille',
            'Mary Jane',
            'Pointed Flat',
          ]),
        ],
      },
      {
        name: 'Running & Athletic Shoes',
        slug: 'running-athletic-shoes',
        size_scheme: 'numeric_shoe',
        has_dimensions: false,
        attributes: [
          sel('activity', 'Activity', [
            'Road Running',
            'Gym & Training',
            'Basketball',
            'Trail Running',
            'Walking',
          ]),
        ],
      },
      {
        name: 'Work & Safety Boots',
        slug: 'work-safety-boots',
        size_scheme: 'numeric_shoe',
        has_dimensions: false,
        attributes: [
          bool('steel_toe', 'Steel / Composite Toe'),
          bool('waterproof', 'Waterproof'),
        ],
      },
      {
        name: 'Shoe Care & Insoles',
        slug: 'shoe-care-insoles',
        size_scheme: 'one_size',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Shoe Polish',
            'Sneaker Cleaner Kit',
            'Insoles',
            'Shoe Trees',
            'Shoelaces',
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
      {
        name: 'Feature Phones',
        slug: 'feature-phones',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('sim_type', 'SIM type', ['Single', 'Dual']),
          num('battery_mah', 'Battery', 'mAh'),
          bool('torch_fm', 'Torch & FM Radio'),
        ],
      },
      {
        name: 'Phone Cases & Screen Protectors',
        slug: 'phone-cases-protectors',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          text('compatible_model', 'Compatible Phone Model'),
          sel('item_type', 'Type', [
            'Silicone Case',
            'MagSafe Case',
            'Rugged Case',
            'Tempered Glass',
            'Privacy Screen',
            'Camera Lens Protector',
          ]),
        ],
      },
      {
        name: 'Power Banks',
        slug: 'power-banks',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          num('capacity_mah', 'Capacity', 'mAh'),
          num('wattage', 'Max Output', 'W'),
          bool('fast_charge', 'Fast Charging (PD / QC)'),
        ],
      },
      {
        name: 'Smart Home & Security',
        slug: 'smart-home-security',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('device_type', 'Device type', [
            'CCTV / IP Camera',
            'Smart Lock',
            'Video Doorbell',
            'Smart Bulb / Plug',
            'Smart Speaker',
            'Alarm System',
          ]),
          bool('wifi_enabled', 'Wi-Fi / App Controlled'),
        ],
      },
      {
        name: 'Home Theater & Soundbars',
        slug: 'home-theater-soundbars',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          num('power_w', 'Output Power', 'W'),
          sel('channels', 'Channels', [
            '2.0',
            '2.1',
            '3.1',
            '5.1',
            'Dolby Atmos',
          ]),
          bool('bluetooth', 'Bluetooth'),
        ],
      },
      {
        name: 'Projectors & Streaming Devices',
        slug: 'projectors-streaming',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('device_type', 'Type', [
            'Mini Projector',
            'Full HD / 4K Projector',
            'TV Box / Android Stick',
            'Fire TV / Apple TV',
            'Decoder / Satellite',
          ]),
          sel('resolution', 'Resolution', ['HD', 'Full HD 1080p', '4K']),
        ],
      },
      {
        name: 'Portable Speakers & Radios',
        slug: 'portable-speakers-radios',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          num('battery_life', 'Battery life', 'hrs'),
          bool('waterproof', 'Waterproof / IPX'),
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
      {
        name: 'Living Room Furniture',
        slug: 'living-room-furniture',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('item_type', 'Type', [
            'Sofa / Sectional',
            'TV Stand / Console',
            'Coffee Table',
            'Accent Chair',
            'Bookshelf',
          ]),
          num('seating_capacity', 'Seating capacity'),
        ],
      },
      {
        name: 'Bedroom & Mattresses',
        slug: 'bedroom-mattresses',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('item_type', 'Type', [
            'Mattress',
            'Bed Frame',
            'Wardrobe',
            'Dresser / Chest of Drawers',
            'Nightstand',
          ]),
          sel('bed_size', 'Size', ['Single', 'Double', 'Queen', 'King']),
        ],
      },
      {
        name: 'Dining & Kitchen Furniture',
        slug: 'dining-furniture',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('item_type', 'Type', [
            'Dining Table Set',
            'Dining Chairs',
            'Bar Stools',
            'Kitchen Island / Cabinet',
          ]),
          num('seating_capacity', 'Seats'),
        ],
      },
      {
        name: 'Bathroom Accessories',
        slug: 'bathroom-accessories',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Bath Towels',
            'Shower Curtain',
            'Bath Mat',
            'Bathroom Organizer',
            'Soap Dispenser Set',
          ]),
        ],
      },
      {
        name: 'Rugs, Carpets & Mats',
        slug: 'rugs-carpets-mats',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('rug_type', 'Type', [
            'Area Rug',
            'Center Carpet',
            'Runner',
            'Doormat',
            'Artificial Grass',
          ]),
        ],
      },
      {
        name: 'Laundry & Ironing',
        slug: 'laundry-ironing',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('item_type', 'Type', [
            'Ironing Board',
            'Laundry Basket / Hamper',
            'Drying Rack',
            'Clothes Hangers',
          ]),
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
      {
        name: 'Wigs, Bundles & Extensions',
        slug: 'wigs-bundles-extensions',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('hair_origin', 'Hair Type', [
            '100% Human Hair',
            'Raw / Virgin Hair',
            'Blend',
            'Synthetic / Braiding',
          ]),
          sel('texture', 'Texture', [
            'Bone Straight',
            'Body Wave',
            'Deep Wave / Curly',
            'Kinky Straight',
            'Braided / Locs',
          ]),
          text('length_inches', 'Length (inches)'),
          sel('lace_type', 'Lace / Cap', [
            'HD Lace Frontal',
            '5x5 / 4x4 Closure',
            'Glueless',
            '360 Lace',
            'Bundles Only',
          ]),
        ],
      },
      {
        name: "Men's Grooming & Beard Care",
        slug: 'mens-grooming-beard',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Beard Oil / Balm',
            'Aftershave',
            'Shaving Cream / Gel',
            'Beard Brush & Comb',
            'Grooming Kit',
          ]),
        ],
      },
      {
        name: 'Oral & Dental Care',
        slug: 'oral-dental-care',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Electric Toothbrush',
            'Toothpaste',
            'Teeth Whitening',
            'Water Flosser',
            'Mouthwash',
          ]),
        ],
      },
      {
        name: 'Deodorants & Antiperspirants',
        slug: 'deodorants-antiperspirants',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('gender', 'For', ['Men', 'Women', 'Unisex']),
          sel('form', 'Form', ['Roll-on', 'Spray', 'Stick', 'Cream']),
        ],
      },
      {
        name: 'Beauty Tools & Brushes',
        slug: 'beauty-tools-brushes',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('tool_type', 'Type', [
            'Makeup Brushes',
            'Beauty Sponges',
            'Hair Dryer / Straightener',
            'Facial Roller / Gua Sha',
            'Vanity Mirror',
          ]),
        ],
      },
      {
        name: 'Sun Care & Tanning',
        slug: 'sun-care-tanning',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('spf', 'SPF Rating', ['SPF 30', 'SPF 50', 'SPF 50+']),
          sel('form', 'Form', ['Gel', 'Lotion', 'Stick', 'Spray']),
        ],
      },
      {
        name: 'Bath & Spa Sets',
        slug: 'bath-spa-sets',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Bath Bombs & Salts',
            'Scented Candles',
            'Exfoliating Loofahs',
            'Gift Spa Set',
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
      {
        name: 'Cardio & Treadmills',
        slug: 'cardio-treadmills',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('equipment_type', 'Equipment', [
            'Treadmill',
            'Exercise Bike',
            'Elliptical',
            'Rowing Machine',
            'Stepper',
          ]),
          num('max_load', 'Max user weight', 'kg'),
        ],
      },
      {
        name: 'Yoga & Pilates',
        slug: 'yoga-pilates',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('item_type', 'Type', [
            'Yoga Mat',
            'Resistance Bands',
            'Pilates Ring / Ball',
            'Foam Roller',
            'Yoga Block',
          ]),
        ],
      },
      {
        name: 'Cycling & Scooters',
        slug: 'cycling-scooters',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('bike_type', 'Type', [
            'Mountain Bike',
            'Road Bike',
            'Electric Bike / Scooter',
            'Kids Bicycle',
            'Cycling Helmet & Gear',
          ]),
          text('wheel_size', 'Wheel size (e.g. 26-inch)'),
        ],
      },
      {
        name: 'Boxing & Martial Arts',
        slug: 'boxing-martial-arts',
        size_scheme: 'alpha',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Boxing Gloves',
            'Punching Bag',
            'Hand Wraps & Pads',
            'Uniform / Gi',
            'Protective Gear',
          ]),
        ],
      },
      {
        name: 'Racket & Team Sports',
        slug: 'racket-team-sports',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('sport', 'Sport', [
            'Football / Soccer',
            'Basketball',
            'Tennis',
            'Table Tennis',
            'Badminton',
            'Volleyball',
          ]),
        ],
      },
      {
        name: 'Swimming & Water Sports',
        slug: 'swimming-water-sports',
        size_scheme: 'alpha',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Goggles & Swim Caps',
            'Life Jacket / Vest',
            'Snorkel & Fins',
            'Pool Float',
            'Swimwear',
          ]),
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
      {
        name: 'Rice, Grains & Pasta',
        slug: 'rice-grains-pasta',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('grain_type', 'Type', [
            'Perfumed / Jasmine Rice',
            'Local Brown Rice',
            'Pasta & Noodles',
            'Beans & Lentils',
            'Flour & Gari',
          ]),
        ],
      },
      {
        name: 'Cooking Oils & Sauces',
        slug: 'cooking-oils-sauces',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Vegetable / Sunflower Oil',
            'Olive Oil',
            'Palm / Coconut Oil',
            'Tomato Paste & Sauces',
            'Shito & Condiments',
          ]),
        ],
      },
      {
        name: 'Coffee, Tea & Cocoa',
        slug: 'coffee-tea-cocoa',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('drink_type', 'Type', [
            'Coffee Beans / Ground',
            'Instant Coffee',
            'Black / Green Tea',
            'Herbal Tea',
            'Ghana Cocoa Powder',
          ]),
        ],
      },
      {
        name: 'Breakfast & Cereals',
        slug: 'breakfast-cereals',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Oats & Granola',
            'Cornflakes & Cereal',
            'Peanut Butter & Spreads',
            'Honey & Syrups',
            'Pancake & Porridge Mix',
          ]),
        ],
      },
      {
        name: 'Dairy, Eggs & Frozen',
        slug: 'dairy-eggs-frozen',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Milk & Evaporated Milk',
            'Yoghurt & Cheese',
            'Butter & Margarine',
            'Eggs',
            'Frozen Meat & Fish',
          ]),
        ],
      },
      {
        name: 'Wines, Spirits & Beers',
        slug: 'wines-spirits-beers',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('drink_type', 'Type', [
            'Red / White Wine',
            'Champagne & Sparkling',
            'Whisky & Cognac',
            'Gin, Vodka & Rum',
            'Beer & Cider',
            'Non-Alcoholic Wine',
          ]),
          text('abv', 'Alcohol % (ABV)'),
        ],
      },
      {
        name: 'Household Cleaning & Detergents',
        slug: 'household-cleaning-detergents',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Laundry Detergent',
            'Dishwashing Liquid',
            'Disinfectant & Bleach',
            'Air Freshener',
            'Insecticide',
          ]),
        ],
      },
      {
        name: 'Paper, Foil & Disposables',
        slug: 'paper-foil-disposables',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Tissue & Toilet Paper',
            'Kitchen Towels',
            'Aluminium Foil & Cling Film',
            'Trash Bags',
            'Disposable Cups & Plates',
          ]),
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
      {
        name: 'Baby Formula & Food',
        slug: 'baby-formula-food',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          text('age_stage', 'Age stage (e.g. 0-6m, 6m+)'),
          text('expiry_date', 'Expiry date'),
        ],
      },
      {
        name: 'Nursery & Baby Bedding',
        slug: 'nursery-baby-bedding',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('item_type', 'Type', [
            'Crib / Cot',
            'Baby Mattress',
            'Mosquito Net',
            'Swaddle & Blanket',
            'Changing Mat',
          ]),
        ],
      },
      {
        name: 'Bath & Baby Skincare',
        slug: 'bath-baby-skincare',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Baby Lotion & Oil',
            'Baby Wash & Shampoo',
            'Diaper Rash Cream',
            'Baby Bathtub',
            'Baby Powder',
          ]),
        ],
      },
      {
        name: 'Baby Safety & Monitors',
        slug: 'baby-safety-monitors',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Baby Monitor',
            'Car Seat',
            'Safety Gate',
            'Corner Guards & Locks',
          ]),
        ],
      },
      {
        name: 'Maternity & Nursing Essentials',
        slug: 'maternity-nursing',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Breast Pump',
            'Nursing Pillow',
            'Nursing Pads & Bags',
            'Maternity Belt',
            'Hospital Bag Kit',
          ]),
        ],
      },
      {
        name: 'Outdoor & Ride-On Toys',
        slug: 'outdoor-ride-on-toys',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('item_type', 'Type', [
            'Ride-On Car',
            'Tricycle / Scooter',
            'Trampoline',
            'Playhouse / Slide',
            'RC Car / Drone',
          ]),
          text('age_range', 'Recommended age'),
        ],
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
      {
        name: 'First Aid & Wound Care',
        slug: 'first-aid-wound-care',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'First Aid Kit',
            'Bandages & Gauze',
            'Antiseptic',
            'Face Masks & Gloves',
            'Hand Sanitizer',
          ]),
        ],
      },
      {
        name: 'Sexual & Reproductive Wellness',
        slug: 'sexual-wellness',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Contraceptives',
            'Lubricants',
            'Pregnancy & Ovulation Tests',
            'Fertility Supplements',
          ]),
        ],
      },
      {
        name: 'Feminine & Adult Care',
        slug: 'feminine-adult-care',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Sanitary Pads',
            'Tampons & Menstrual Cups',
            'Panty Liners',
            'Intimate Wash',
            'Adult Diapers',
          ]),
        ],
      },
      {
        name: 'Weight Management & Nutrition',
        slug: 'weight-management',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Protein Powder',
            'Meal Replacement',
            'Detox / Herbal Tea',
            'Body Scale',
            'Creatine & Pre-Workout',
          ]),
        ],
      },
      {
        name: 'Massage & Recovery',
        slug: 'massage-recovery',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Massage Gun',
            'Neck / Foot Massager',
            'Posture Corrector',
            'Knee / Back Brace',
            'Essential Oil Diffuser',
          ]),
        ],
      },
      {
        name: 'Eye & Ear Care',
        slug: 'eye-ear-care',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Reading Glasses',
            'Blue Light Glasses',
            'Contact Lens Solution',
            'Earplugs & Care',
          ]),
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
      {
        name: 'Tires, Rims & Wheels',
        slug: 'tires-rims-wheels',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          text('tire_size', 'Tire / Rim Size (e.g. 205/55R16)'),
          sel('vehicle_class', 'Vehicle Type', [
            'Sedan / Saloon',
            'SUV / 4x4',
            'Truck / Commercial',
            'Motorcycle',
          ]),
        ],
      },
      {
        name: 'Car Electronics & Dashcams',
        slug: 'car-electronics-dashcams',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('device_type', 'Type', [
            'Dashcam',
            'Android Car Stereo',
            'GPS Tracker',
            'Reverse Camera',
            'Jump Starter / Inflator',
            'OBD2 Scanner',
          ]),
        ],
      },
      {
        name: 'Car Batteries & Lighting',
        slug: 'car-batteries-lighting',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Car Battery',
            'LED Headlights',
            'Fog & Tail Lights',
            'Alternator / Starter',
          ]),
          text('voltage_amp', 'Rating (e.g. 12V 75Ah)'),
        ],
      },
      {
        name: 'Car Interior Accessories',
        slug: 'car-interior-accessories',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Seat Covers',
            'Floor Mats',
            'Steering Wheel Cover',
            'Phone Mount & Charger',
            'Car Vacuum',
            'Sunshade & Air Freshener',
          ]),
        ],
      },
      {
        name: 'Car Exterior & Body Parts',
        slug: 'car-exterior-parts',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          text('compatible_vehicle', 'Compatible Make / Model'),
          sel('item_type', 'Type', [
            'Car Cover',
            'Wiper Blades',
            'Mirrors & Bumpers',
            'Roof Rack & Tow Gear',
          ]),
        ],
      },
      {
        name: 'Motorcycle Parts & Helmets',
        slug: 'motorcycle-parts-helmets',
        size_scheme: 'alpha',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Helmet',
            'Riding Jacket & Gloves',
            'Bike Parts & Chains',
            'Motorcycle Battery / Tires',
          ]),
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
      {
        name: 'Textbooks & Exam Prep',
        slug: 'textbooks-exam-prep',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('level', 'Academic Level', [
            'Primary / JHS',
            'SHS / WASSCE',
            'University / Tertiary',
            'Professional (ACCA, ICAG, etc.)',
          ]),
          text('subject', 'Subject'),
        ],
      },
      {
        name: 'Business & Self-Help Books',
        slug: 'business-self-help-books',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          text('author', 'Author'),
          sel('format', 'Format', ['Paperback', 'Hardcover']),
        ],
      },
      {
        name: "Children's Books",
        slug: 'childrens-books',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('age_group', 'Age Group', [
            '0–3 yrs',
            '4–7 yrs',
            '8–12 yrs',
            'Teens',
          ]),
          sel('book_type', 'Type', [
            'Storybook',
            'Coloring & Activity',
            'Early Learning',
          ]),
        ],
      },
      {
        name: 'Religious & Inspirational Books',
        slug: 'religious-inspirational-books',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('book_type', 'Type', [
            'Bible',
            'Quran',
            'Devotional',
            'Study Guide',
            'Inspirational',
          ]),
        ],
      },
      {
        name: 'Notebooks, Journals & Planners',
        slug: 'notebooks-journals-planners',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('paper_size', 'Size', ['A4', 'A5', 'B5', 'Pocket']),
          sel('binding', 'Binding', ['Hardcover', 'Spiral', 'Softcover']),
        ],
      },
      {
        name: 'Pens & Art Stationery',
        slug: 'pens-art-stationery',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Pens & Markers',
            'Pencils & Sketching',
            'Geometry & Math Sets',
            'Calculators',
            'Highlighters & Sticky Notes',
          ]),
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
      {
        name: 'Electrical & Wiring',
        slug: 'electrical-wiring',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Sockets & Switches',
            'Cables & Wires',
            'Circuit Breakers & DB',
            'LED Bulbs & Floodlights',
            'Voltage Guard',
          ]),
        ],
      },
      {
        name: 'Plumbing & Fittings',
        slug: 'plumbing-fittings',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Taps & Faucets',
            'Shower Heads & Mixers',
            'Water Heaters',
            'Pipes & Valves',
            'Water Pumps',
          ]),
        ],
      },
      {
        name: 'Paint & Wall Supplies',
        slug: 'paint-wall-supplies',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Interior / Exterior Paint',
            'Spray Paint',
            'Rollers & Brushes',
            'Wallpaper & 3D Panels',
            'Adhesives & Sealants',
          ]),
          text('volume', 'Volume (e.g. 4L, 20L)'),
        ],
      },
      {
        name: 'Locks & Home Security',
        slug: 'locks-home-security',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Padlocks',
            'Door Handles & Mortise Locks',
            'Biometric / Smart Locks',
            'Electric Fence & Alarms',
          ]),
        ],
      },
      {
        name: 'Building & Construction',
        slug: 'building-construction',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('item_type', 'Type', [
            'Ladders & Scaffolding',
            'Fasteners, Nails & Screws',
            'Tiles & Flooring',
            'Roofing & Waterproofing',
            'PPE & Safety Gear',
          ]),
        ],
      },
      {
        name: 'Measuring & Testing Tools',
        slug: 'measuring-testing-tools',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Multimeter / Clamp Meter',
            'Laser Level & Tape Measure',
            'Digital Scale',
            'Soldering & Diagnostics',
          ]),
        ],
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
      {
        name: 'Cat Food & Litter',
        slug: 'cat-food-litter',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Dry Cat Food',
            'Wet Cat Food',
            'Cat Litter & Box',
            'Scratching Post & Toys',
          ]),
          text('weight', 'Weight (e.g. 2kg)'),
        ],
      },
      {
        name: 'Pet Grooming & Health',
        slug: 'pet-grooming-health',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Shampoo & Brushes',
            'Tick & Flea Control',
            'Pet Vitamins & Supplements',
            'Dental & Ear Care',
          ]),
        ],
      },
      {
        name: 'Pet Cages & Carriers',
        slug: 'pet-cages-carriers',
        size_scheme: 'alpha',
        has_dimensions: true,
        attributes: [
          sel('item_type', 'Type', [
            'Dog Crate / Cage',
            'Travel Carrier',
            'Kennel / Dog House',
            'Playpen',
          ]),
        ],
      },
      {
        name: 'Aquarium, Bird & Small Pets',
        slug: 'aquarium-bird-small-pets',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('item_type', 'Type', [
            'Fish Tank & Filters',
            'Fish Food',
            'Bird Cage & Feed',
            'Rabbit / Hamster Supplies',
          ]),
        ],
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
      {
        name: 'Personalized Gifts',
        slug: 'personalized-gifts',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Custom Mug / Tumbler',
            'Photo Frame / Plaque',
            'Engraved Keepsake',
            'Custom T-Shirt / Cushion',
          ]),
          bool('customizable', 'Custom text / photo'),
        ],
      },
      {
        name: 'Party & Event Decor',
        slug: 'party-event-decor',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Balloons & Arches',
            'Banners & Backdrops',
            'Cake Toppers & Candles',
            'Tableware & Confetti',
          ]),
        ],
      },
      {
        name: 'Corporate & Festive Hampers',
        slug: 'corporate-festive-hampers',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('hamper_type', 'Type', [
            'Christmas / Holiday',
            'Corporate Gifting',
            'Eid / Ramadan',
            'Get Well / Care Package',
          ]),
        ],
      },
      {
        name: 'Wedding Favors & Souvenirs',
        slug: 'wedding-favors-souvenirs',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          num('pack_quantity', 'Pieces per pack'),
          bool('customizable', 'Custom branding / names'),
        ],
      },
    ],
  },
  {
    name: 'Jewelry & Watches',
    slug: 'jewelry-watches',
    size_scheme: 'one_size',
    has_dimensions: false,
    attributes: [
      sel('gender', 'For', ['Unisex', 'Women', 'Men']),
      sel('metal', 'Material / Metal', [
        'Gold',
        'Gold-Plated',
        'Sterling Silver',
        'Stainless Steel',
        'Beads',
        'Leather',
        'Other',
      ]),
      multi('colour', 'Colour', colours),
    ],
    children: [
      {
        name: 'Wristwatches',
        slug: 'wristwatches',
        size_scheme: 'one_size',
        has_dimensions: false,
        attributes: [
          sel('movement', 'Movement', [
            'Quartz',
            'Automatic',
            'Digital',
            'Chronograph',
          ]),
          sel('strap_material', 'Strap', [
            'Stainless Steel',
            'Leather',
            'Silicone',
            'Mesh',
          ]),
          bool('water_resistant', 'Water resistant'),
        ],
      },
      {
        name: 'Smartwatch Straps & Bands',
        slug: 'smartwatch-straps-bands',
        size_scheme: 'one_size',
        has_dimensions: false,
        attributes: [
          text('compatible_watch', 'Compatible watch & mm size'),
          sel('strap_material', 'Material', [
            'Silicone',
            'Leather',
            'Stainless Steel',
            'Nylon',
          ]),
        ],
      },
      {
        name: 'Necklaces & Chains',
        slug: 'necklaces-chains',
        size_scheme: 'one_size',
        has_dimensions: false,
        attributes: [
          sel('style', 'Style', [
            'Pendant',
            'Cuban Link',
            'Choker',
            'Layered',
            'Beaded',
          ]),
          text('length_cm', 'Length (cm / inches)'),
        ],
      },
      {
        name: 'Rings & Wedding Bands',
        slug: 'rings-wedding-bands',
        size_scheme: 'one_size',
        has_dimensions: false,
        attributes: [
          text('ring_size', 'Ring Size'),
          sel('ring_type', 'Type', [
            'Engagement',
            'Wedding Band',
            'Signet',
            'Fashion Ring',
            'Ring Set',
          ]),
        ],
      },
      {
        name: 'Bracelets & Bangles',
        slug: 'bracelets-bangles',
        size_scheme: 'one_size',
        has_dimensions: false,
        attributes: [
          sel('style', 'Style', [
            'Chain Bracelet',
            'Bangle / Cuff',
            'Charm',
            'Beaded',
            'Leather',
          ]),
        ],
      },
      {
        name: 'Earrings',
        slug: 'earrings',
        size_scheme: 'one_size',
        has_dimensions: false,
        attributes: [
          sel('style', 'Style', [
            'Studs',
            'Hoops',
            'Drop / Dangle',
            'Ear Cuffs',
            'Set',
          ]),
        ],
      },
      {
        name: "Men's Jewelry",
        slug: 'mens-jewelry',
        size_scheme: 'one_size',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Cuban Chain',
            'Signet Ring',
            'Bracelet',
            'Cufflinks & Tie Clip',
          ]),
        ],
      },
      {
        name: 'Anklets & Waist Beads',
        slug: 'anklets-waist-beads',
        size_scheme: 'one_size',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Waist Beads',
            'Anklet',
            'Toe Ring',
            'Nose / Body Jewelry',
          ]),
        ],
      },
      {
        name: 'Bridal & Luxury Sets',
        slug: 'bridal-luxury-sets',
        size_scheme: 'one_size',
        has_dimensions: false,
        attributes: [
          sel('occasion', 'Occasion', [
            'Bridal / Wedding',
            'Traditional Engagement',
            'Evening / Gala',
            'Gift Set',
          ]),
        ],
      },
    ],
  },
  {
    name: 'Computing',
    slug: 'computing',
    size_scheme: 'none',
    has_dimensions: false,
    attributes: electronicsShared,
    children: [
      {
        name: 'Desktops & All-in-Ones',
        slug: 'desktops-all-in-ones',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          text('processor', 'Processor'),
          num('ram_gb', 'RAM', 'GB'),
          num('storage_gb', 'Storage', 'GB'),
          text('os', 'OS'),
        ],
      },
      {
        name: 'Keyboards & Mice',
        slug: 'keyboards-mice',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('connectivity', 'Connectivity', [
            'Wired USB',
            'Wireless 2.4GHz',
            'Bluetooth',
            'Dual-Mode',
          ]),
          sel('item_type', 'Type', [
            'Mechanical Keyboard',
            'Office Keyboard',
            'Mouse',
            'Keyboard + Mouse Combo',
          ]),
        ],
      },
      {
        name: 'Computer Accessories',
        slug: 'computer-accessories',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'USB Hub / Dock',
            'Laptop Stand',
            'Mouse Pad',
            'HDMI / DisplayPort Adapter',
            'Laptop Charger / Battery',
          ]),
        ],
      },
      {
        name: 'Laptop Bags & Cooling Pads',
        slug: 'laptop-bags-cooling-pads',
        size_scheme: 'one_size',
        has_dimensions: true,
        attributes: [
          sel('fits_screen', 'Fits Laptop Size', [
            'Up to 13"',
            'Up to 14"',
            'Up to 15.6"',
            'Up to 17"',
          ]),
          sel('item_type', 'Type', [
            'Laptop Backpack',
            'Sleeve / Case',
            'Briefcase',
            'Cooling Pad',
          ]),
        ],
      },
      {
        name: 'PC Components & GPUs',
        slug: 'pc-components-gpus',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('component_type', 'Component', [
            'Graphics Card (GPU)',
            'Processor (CPU)',
            'Motherboard',
            'Power Supply (PSU)',
            'PC Case / Cooler',
          ]),
        ],
      },
      {
        name: 'Webcams & Conference Gear',
        slug: 'webcams-conference-gear',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('resolution', 'Video Quality', [
            '720p',
            '1080p Full HD',
            '4K',
            'Audio Only',
          ]),
        ],
      },
      {
        name: 'Software & Antivirus',
        slug: 'software-antivirus',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('software_type', 'Type', [
            'Operating System',
            'Office Suite',
            'Antivirus / Security',
            'Creative / Business',
          ]),
          text('license_term', 'License (e.g. 1 Year, Lifetime)'),
        ],
      },
    ],
  },
  {
    name: 'Appliances',
    slug: 'appliances',
    size_scheme: 'none',
    has_dimensions: true,
    attributes: [
      text('model', 'Model'),
      multi('colour', 'Colour', colours),
      num('power', 'Power', 'W'),
      num('voltage', 'Voltage', 'V'),
    ],
    children: [
      {
        name: 'Refrigerators & Freezers',
        slug: 'refrigerators-freezers',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('fridge_type', 'Type', [
            'Double Door',
            'Single Door / Mini Fridge',
            'Side-by-Side',
            'Chest Freezer',
            'Upright Freezer',
          ]),
          num('capacity_l', 'Capacity', 'L'),
          bool('inverter', 'Inverter Compressor'),
        ],
      },
      {
        name: 'Washing Machines & Dryers',
        slug: 'washing-machines-dryers',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('load_type', 'Type', [
            'Front Load',
            'Top Load',
            'Twin Tub',
            'Washer-Dryer',
            'Tumble Dryer',
          ]),
          num('capacity_kg', 'Capacity', 'kg'),
        ],
      },
      {
        name: 'Air Conditioners',
        slug: 'air-conditioners',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('ac_type', 'Type', [
            'Split Unit',
            'Inverter Split AC',
            'Floor Standing',
            'Portable AC',
          ]),
          sel('capacity_hp', 'Horsepower', [
            '1.0 HP',
            '1.5 HP',
            '2.0 HP',
            '2.5 HP',
            '3.0 HP+',
          ]),
        ],
      },
      {
        name: 'Gas & Electric Cookers',
        slug: 'gas-electric-cookers',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('cooker_type', 'Type', [
            'Standing Gas Cooker',
            'Tabletop Gas Stove',
            'Built-In Hob',
            'Electric / Induction Cooker',
          ]),
          num('burners', 'Number of Burners'),
          bool('with_oven', 'Includes Oven'),
        ],
      },
      {
        name: 'Microwaves & Ovens',
        slug: 'microwaves-ovens',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('oven_type', 'Type', [
            'Solo Microwave',
            'Grill Microwave',
            'Electric Oven',
            'Toaster Oven',
          ]),
          num('capacity_l', 'Capacity', 'L'),
        ],
      },
      {
        name: 'Water Dispensers',
        slug: 'water-dispensers',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('loading_type', 'Loading', [
            'Top Loading',
            'Bottom Loading',
            'Tabletop',
          ]),
          bool('hot_cold', 'Hot & Cold Water'),
        ],
      },
      {
        name: 'Blenders, Mixers & Juicers',
        slug: 'blenders-mixers-juicers',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('appliance_type', 'Type', [
            'Heavy-Duty Blender',
            'Table Blender',
            'Stand / Hand Mixer',
            'Juicer',
            'Food Processor',
            'Yam Pounder',
          ]),
          num('capacity_l', 'Jar Capacity', 'L'),
        ],
      },
      {
        name: 'Air Fryers & Rice Cookers',
        slug: 'air-fryers-rice-cookers',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('appliance_type', 'Type', [
            'Air Fryer',
            'Rice Cooker',
            'Electric Kettle',
            'Pressure Cooker',
            'Toaster / Sandwich Maker',
            'Coffee Maker',
          ]),
          num('capacity_l', 'Capacity', 'L'),
        ],
      },
      {
        name: 'Irons & Garment Steamers',
        slug: 'irons-garment-steamers',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('iron_type', 'Type', [
            'Steam Iron',
            'Dry Iron',
            'Garment Steamer',
            'Cordless Iron',
          ]),
        ],
      },
      {
        name: 'Vacuum Cleaners',
        slug: 'vacuum-cleaners',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('vacuum_type', 'Type', [
            'Cordless Stick',
            'Canister / Wet & Dry',
            'Robot Vacuum',
            'Handheld',
          ]),
        ],
      },
      {
        name: 'Generators & Inverters',
        slug: 'generators-inverters',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('fuel_type', 'Power Source', [
            'Petrol Generator',
            'Diesel Generator',
            'Solar Inverter',
            'Battery Backup',
          ]),
          text('output_kva', 'Output (kVA / Watts)'),
        ],
      },
    ],
  },
  {
    name: 'Gaming',
    slug: 'gaming',
    size_scheme: 'none',
    has_dimensions: false,
    attributes: electronicsShared,
    children: [
      {
        name: 'PlayStation Consoles & Games',
        slug: 'playstation-consoles-games',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('model_gen', 'Generation', [
            'PS5',
            'PS5 Slim / Pro',
            'PS4',
            'PlayStation Accessory',
          ]),
          sel('item_type', 'Type', [
            'Console',
            'Game Disc',
            'Controller',
            'Accessory',
          ]),
        ],
      },
      {
        name: 'Xbox Consoles & Games',
        slug: 'xbox-consoles-games',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('model_gen', 'Generation', [
            'Xbox Series X',
            'Xbox Series S',
            'Xbox One',
          ]),
          sel('item_type', 'Type', [
            'Console',
            'Game Disc',
            'Controller',
            'Accessory',
          ]),
        ],
      },
      {
        name: 'Nintendo Consoles & Games',
        slug: 'nintendo-consoles-games',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Nintendo Switch',
            'Game Cartridge',
            'Joy-Con / Controller',
            'Accessory',
          ]),
        ],
      },
      {
        name: 'Gaming PCs & Laptops',
        slug: 'gaming-pcs-laptops',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          text('gpu', 'Graphics Card (GPU)'),
          num('ram_gb', 'RAM', 'GB'),
          num('storage_gb', 'Storage', 'GB'),
        ],
      },
      {
        name: 'Gaming Chairs & Desks',
        slug: 'gaming-chairs-desks',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('item_type', 'Type', [
            'Gaming Chair',
            'RGB Gaming Desk',
            'Monitor Arm',
            'Floor Mat',
          ]),
        ],
      },
      {
        name: 'Controllers & Gaming Headsets',
        slug: 'controllers-gaming-headsets',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Controller / Gamepad',
            'Gaming Headset',
            'Gaming Mouse / Keyboard',
            'Mobile Game Trigger / Cooler',
          ]),
          sel('platform', 'Platform', [
            'PlayStation',
            'Xbox',
            'PC',
            'Mobile',
            'Multi-Platform',
          ]),
        ],
      },
      {
        name: 'VR Headsets & Simulators',
        slug: 'vr-headsets-simulators',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'VR Headset',
            'Racing Wheel & Pedals',
            'Flight Stick',
            'VR Accessory',
          ]),
        ],
      },
      {
        name: 'Gift Cards & Digital Codes',
        slug: 'gaming-gift-cards',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('platform', 'Platform', [
            'PlayStation Store',
            'Xbox',
            'Steam',
            'Nintendo eShop',
            'Roblox / Apple',
          ]),
          text('region', 'Region (e.g. US, UK, Global)'),
        ],
      },
    ],
  },
  {
    name: 'Office Supplies',
    slug: 'office-supplies',
    size_scheme: 'none',
    has_dimensions: false,
    attributes: [multi('colour', 'Colour', colours)],
    children: [
      {
        name: 'Office Furniture & Chairs',
        slug: 'office-furniture-chairs',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('item_type', 'Type', [
            'Ergonomic Office Chair',
            'Executive Chair',
            'Office Desk / Standing Desk',
            'Filing Cabinet',
            'Conference Table',
          ]),
        ],
      },
      {
        name: 'POS & Retail Equipment',
        slug: 'pos-retail-equipment',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Thermal Receipt Printer',
            'Barcode Scanner',
            'Cash Drawer',
            'Money Counter',
            'POS Terminal',
          ]),
        ],
      },
      {
        name: 'Packaging & Shipping Supplies',
        slug: 'packaging-shipping-supplies',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('item_type', 'Type', [
            'Shipping Boxes',
            'Polymailers & Envelopes',
            'Bubble Wrap & Foam',
            'Thermal Labels & Stickers',
            'Packing Tape & Dispensers',
          ]),
          num('pack_quantity', 'Pieces per pack'),
        ],
      },
      {
        name: 'Paper, Files & Binding',
        slug: 'paper-files-binding',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'A4 Printing Paper',
            'Folders & Ring Binders',
            'Laminator / Shredder',
            'Staplers & Punchers',
            'Desk Organizers',
          ]),
        ],
      },
      {
        name: 'Whiteboards & Presentation',
        slug: 'whiteboards-presentation',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('item_type', 'Type', [
            'Magnetic Whiteboard',
            'Flipchart Stand',
            'Notice / Cork Board',
            'Projector Screen',
            'Presentation Clicker',
          ]),
        ],
      },
      {
        name: 'Safes & Cash Boxes',
        slug: 'safes-cash-boxes',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('lock_type', 'Lock Type', [
            'Digital Keypad',
            'Biometric',
            'Key Lock',
            'Fireproof',
          ]),
        ],
      },
      {
        name: 'Commercial & Store Equipment',
        slug: 'commercial-store-equipment',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('item_type', 'Type', [
            'Display Racks & Mannequins',
            'Commercial Kitchen / Catering',
            'Weighing Scales',
            'Signage & Banners',
          ]),
        ],
      },
    ],
  },
  {
    name: 'Luggage & Travel',
    slug: 'luggage-travel',
    size_scheme: 'one_size',
    has_dimensions: true,
    attributes: [
      multi('colour', 'Colour', colours),
      sel('material', 'Material', [
        'Hard Shell (ABS / Polycarbonate)',
        'Soft Shell / Fabric',
        'Leather',
        'Nylon',
      ]),
    ],
    children: [
      {
        name: 'Suitcases & Trolley Bags',
        slug: 'suitcases-trolley-bags',
        size_scheme: 'one_size',
        has_dimensions: true,
        attributes: [
          sel('luggage_size', 'Size', [
            'Cabin (20")',
            'Medium (24")',
            'Large (28"+)',
            '3-Piece Set',
            '4-Piece Set',
          ]),
          bool('tsa_lock', 'TSA Lock'),
        ],
      },
      {
        name: 'Travel Backpacks & Duffels',
        slug: 'travel-backpacks-duffels',
        size_scheme: 'one_size',
        has_dimensions: true,
        attributes: [
          sel('bag_type', 'Type', [
            'Travel Backpack',
            'Weekender Duffel',
            'Garment Bag',
            'Gym / Carry-On Bag',
          ]),
          num('capacity', 'Capacity', 'L'),
        ],
      },
      {
        name: 'Travel Organizers & Packing Cubes',
        slug: 'travel-organizers-packing-cubes',
        size_scheme: 'one_size',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Packing Cubes',
            'Toiletry / Makeup Bag',
            'Tech Cable Organizer',
            'Shoe Bag',
          ]),
        ],
      },
      {
        name: 'Travel Accessories & Locks',
        slug: 'travel-accessories-locks',
        size_scheme: 'one_size',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Passport Holder',
            'Neck Pillow',
            'Luggage Scale',
            'Universal Travel Adapter',
            'TSA Padlock / Luggage Tag',
          ]),
        ],
      },
    ],
  },
  {
    name: 'Garden & Outdoor Living',
    slug: 'garden-outdoor-living',
    size_scheme: 'none',
    has_dimensions: true,
    attributes: [multi('colour', 'Colour', colours)],
    children: [
      {
        name: 'Patio & Outdoor Furniture',
        slug: 'patio-outdoor-furniture',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('item_type', 'Type', [
            'Patio Chair & Table Set',
            'Hammock / Swing Chair',
            'Garden Umbrella / Gazebo',
            'Outdoor Bench',
          ]),
        ],
      },
      {
        name: 'Plants, Seeds & Planters',
        slug: 'plants-seeds-planters',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Live Plants',
            'Artificial Plants',
            'Flower Pots & Planters',
            'Potting Soil',
          ]),
        ],
      },
      {
        name: 'Grills & Barbecue',
        slug: 'grills-barbecue',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('fuel_type', 'Type', [
            'Charcoal Grill',
            'Gas BBQ Grill',
            'Electric Grill',
            'BBQ Tools & Accessories',
          ]),
        ],
      },
      {
        name: 'Lawn & Garden Tools',
        slug: 'lawn-garden-tools',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Lawn Mower / Brush Cutter',
            'Hose & Sprinkler',
            'Pruning Shears & Hand Tools',
            'Pressure Washer',
          ]),
        ],
      },
      {
        name: 'Solar Outdoor Lighting',
        slug: 'solar-outdoor-lighting',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('light_type', 'Type', [
            'Solar Street / Flood Light',
            'Garden Pathway Lights',
            'Motion Sensor Wall Light',
            'Outdoor String Lights',
          ]),
          num('wattage', 'Wattage', 'W'),
        ],
      },
    ],
  },
  {
    name: 'Musical Instruments',
    slug: 'musical-instruments',
    size_scheme: 'none',
    has_dimensions: true,
    attributes: [multi('colour', 'Colour', colours)],
    children: [
      {
        name: 'Guitars & String Instruments',
        slug: 'guitars-strings',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('instrument_type', 'Type', [
            'Acoustic Guitar',
            'Electric Guitar',
            'Bass Guitar',
            'Violin',
            'Ukulele',
            'Strings & Accessories',
          ]),
        ],
      },
      {
        name: 'Keyboards & Digital Pianos',
        slug: 'keyboards-pianos',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('keys', 'Number of Keys', [
            '32 / 49 Keys',
            '61 Keys',
            '76 Keys',
            '88 Keys',
          ]),
          sel('instrument_type', 'Type', [
            'Arranger Keyboard',
            'Digital Piano',
            'MIDI Controller',
            'Synthesizer',
          ]),
        ],
      },
      {
        name: 'Drums & Percussion',
        slug: 'drums-percussion',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('instrument_type', 'Type', [
            'Acoustic Drum Kit',
            'Electronic Drum Kit',
            'Cajon / Djembe',
            'Talking Drum / Traditional',
            'Cymbals & Drumsticks',
          ]),
        ],
      },
      {
        name: 'Studio & Recording Gear',
        slug: 'studio-recording-gear',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('gear_type', 'Type', [
            'Audio Interface',
            'Condenser Microphone',
            'Studio Monitors',
            'Studio Headphones',
            'Acoustic Panels & Stands',
          ]),
        ],
      },
      {
        name: 'DJ & PA Equipment',
        slug: 'dj-pa-equipment',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('gear_type', 'Type', [
            'DJ Controller / Turntable',
            'PA Speaker / Amplifier',
            'Sound Mixer',
            'Wireless Microphones',
            'Stage Lighting',
          ]),
        ],
      },
      {
        name: 'Brass & Wind Instruments',
        slug: 'brass-wind-instruments',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('instrument_type', 'Type', [
            'Saxophone',
            'Trumpet',
            'Flute',
            'Clarinet',
            'Harmonica / Recorder',
          ]),
        ],
      },
    ],
  },
  {
    name: 'Art & Crafts',
    slug: 'art-crafts',
    size_scheme: 'none',
    has_dimensions: true,
    attributes: [
      multi('colour', 'Colour', colours),
      bool('handmade', 'Handmade'),
    ],
    children: [
      {
        name: 'Paintings & Wall Art',
        slug: 'paintings-wall-art',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('medium', 'Medium', [
            'Acrylic',
            'Oil',
            'Watercolor',
            'Digital / Framed Print',
            'Mixed Media',
          ]),
          bool('framed', 'Framed'),
        ],
      },
      {
        name: 'Handmade & Wood Carvings',
        slug: 'handmade-carvings',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('craft_type', 'Type', [
            'Wood Carving',
            'Pottery & Ceramics',
            'Woven Basket',
            'Sculpture',
            'Leathercraft',
          ]),
        ],
      },
      {
        name: 'Kente & Woven Fabrics',
        slug: 'kente-woven-fabrics',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('fabric_type', 'Fabric', [
            'Handwoven Kente',
            'Ankara / Wax Print',
            'Lace',
            'Batik / Tie-Dye',
            'Fugu Cloth',
          ]),
          text('yards', 'Length (yards)'),
        ],
      },
      {
        name: 'Beadwork & Jewelry Making',
        slug: 'beadwork-jewelry-making',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Krobo Glass Beads',
            'Seed & Crystal Beads',
            'Wire & Clasps',
            'Beading Kit',
          ]),
        ],
      },
      {
        name: 'Sewing & Tailoring Supplies',
        slug: 'sewing-tailoring-supplies',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Sewing Machine',
            'Threads & Needles',
            'Scissors & Tape',
            'Zippers & Buttons',
            'Yarn & Crochet',
          ]),
        ],
      },
      {
        name: 'Craft & Painting Supplies',
        slug: 'craft-painting-supplies',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Paints & Brushes',
            'Canvases & Easels',
            'Epoxy Resin & Moulds',
            'Polymer Clay',
            'DIY Craft Kit',
          ]),
        ],
      },
    ],
  },
  {
    name: 'Agriculture & Farming',
    slug: 'agriculture-farming',
    size_scheme: 'none',
    has_dimensions: false,
    attributes: [],
    children: [
      {
        name: 'Farm Tools & Machinery',
        slug: 'farm-tools-machinery',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('item_type', 'Type', [
            'Knapsack Sprayer',
            'Cutlass / Hoe / Shovel',
            'Chainsaw',
            'Tiller / Tractor Part',
          ]),
        ],
      },
      {
        name: 'Seeds & Seedlings',
        slug: 'seeds-seedlings',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('crop_type', 'Crop Type', [
            'Vegetable Seeds',
            'Maize / Grain',
            'Fruit Seedlings',
            'Cocoa / Cash Crop',
          ]),
        ],
      },
      {
        name: 'Poultry & Livestock Supplies',
        slug: 'poultry-livestock-supplies',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Feeders & Drinkers',
            'Incubators',
            'Animal Feed & Concentrates',
            'Veterinary Care',
          ]),
        ],
      },
      {
        name: 'Irrigation & Water Pumps',
        slug: 'irrigation-water-pumps',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('item_type', 'Type', [
            'Drip Irrigation Kit',
            'Water Pump',
            'Sprinklers',
            'Storage Tank & Pipes',
          ]),
        ],
      },
      {
        name: 'Fertilizers & Soil Care',
        slug: 'fertilizers-soil-care',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('item_type', 'Type', [
            'Organic Fertilizer / Compost',
            'NPK / Mineral Fertilizer',
            'Crop Protection',
            'Soil Tester',
          ]),
          text('weight', 'Weight / Volume'),
        ],
      },
      {
        name: 'Agro-Processing Equipment',
        slug: 'agro-processing-equipment',
        size_scheme: 'none',
        has_dimensions: true,
        attributes: [
          sel('item_type', 'Type', [
            'Grinding Mill',
            'Dehydrator / Dryer',
            'Oil Press',
            'Sealing & Packaging Machine',
          ]),
        ],
      },
    ],
  },
  {
    name: 'Services',
    slug: 'services',
    size_scheme: 'none',
    has_dimensions: false,
    attributes: [
      sel('delivery_mode', 'Service Location', [
        'Remote / Online',
        'On-site (Client Location)',
        'At Provider Location',
        'Flexible',
      ]),
      text('turnaround', 'Turnaround / Duration'),
    ],
    children: [
      {
        name: 'Tech & Device Repairs',
        slug: 'tech-device-repairs',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('service_type', 'Specialty', [
            'Phone Screen / Repair',
            'Laptop Repair',
            'AC / Appliance Repair',
            'CCTV / Solar Install',
          ]),
        ],
      },
      {
        name: 'Events, Catering & Media',
        slug: 'events-catering-media',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('service_type', 'Specialty', [
            'Photography & Video',
            'Catering & Small Chops',
            'Event Decor & Planning',
            'DJ / MC',
          ]),
        ],
      },
      {
        name: 'Home & Cleaning Services',
        slug: 'home-cleaning-services',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('service_type', 'Specialty', [
            'Deep Cleaning',
            'Fumigation / Pest Control',
            'Plumbing & Electrical',
            'Painting & Carpentry',
          ]),
        ],
      },
      {
        name: 'Beauty & Salon Services',
        slug: 'beauty-salon-services',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('service_type', 'Specialty', [
            'Makeup Artist',
            'Wig Install & Braiding',
            'Mobile Barber',
            'Nails & Lash Tech',
            'Spa & Massage',
          ]),
        ],
      },
      {
        name: 'Delivery & Logistics',
        slug: 'delivery-logistics',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('service_type', 'Specialty', [
            'Same-Day Courier',
            'Inter-City Parcel',
            'Moving & Van Hire',
            'Errands',
          ]),
        ],
      },
      {
        name: 'Digital & Creative Services',
        slug: 'digital-creative-services',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('service_type', 'Specialty', [
            'Graphic & Logo Design',
            'Web & App Dev',
            'Social Media Management',
            'Video Editing & Copywriting',
          ]),
        ],
      },
      {
        name: 'Tailoring & Alterations',
        slug: 'tailoring-alterations',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('service_type', 'Specialty', [
            'Custom Bespoke',
            'Traditional / Kente Wear',
            'Suits & Formal',
            'Alterations',
          ]),
        ],
      },
      {
        name: 'Tutoring & Training',
        slug: 'tutoring-training',
        size_scheme: 'none',
        has_dimensions: false,
        attributes: [
          sel('service_type', 'Specialty', [
            'Academic / WASSCE Prep',
            'Coding & Tech',
            'Music & Arts',
            'Business & Languages',
          ]),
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
