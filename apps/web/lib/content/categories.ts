export interface CategorySeoProfile {
  slug: string;
  /** Exact category name in the Verndly database / API */
  apiName: string;
  /** Display label */
  name: string;
  /** SEO page title */
  metaTitle: string;
  /** SEO meta description */
  metaDescription: string;
  /** Hero H1 */
  headline: string;
  /** Editorial subtitle */
  subheadline: string;
  /** Rich crawlable editorial paragraphs */
  editorialCopy: string[];
  /** Key highlights for buyers */
  buyerHighlights: Array<{ title: string; detail: string }>;
  /** Category-specific FAQs */
  faqs: Array<{ question: string; answer: string }>;
  /** Keywords */
  keywords: string[];
  /** Related guide slug */
  relatedGuideSlug?: string;
}

export const CATEGORY_PROFILES: CategorySeoProfile[] = [
  {
    slug: 'fashion',
    apiName: 'Fashion',
    name: 'Fashion & Apparel',
    metaTitle: 'Ghanaian Fashion from Verified Independent Brands Online',
    metaDescription:
      'Shop shirts, trousers, dresses, thrift, and bags by size from verified Ghanaian fashion brands on Verndly — backed by 3-day Paystack escrow.',
    headline: 'Ghanaian fashion from verified independent brands.',
    subheadline:
      'Discover streetwear, tailored pieces, footwear, bags, and curated thrift from vetted local designers and boutiques — every order protected by 3-day Paystack escrow.',
    editorialCopy: [
      "Ghana's most exciting fashion rarely lives in massive corporate warehouses — it comes from independent designers, campus labels, thrift curators, and small boutiques in Greater Accra and across Ghana. Until now, buying from independent fashion sellers meant paying Mobile Money up front in an Instagram DM and hoping the right size or fabric showed up.",
      'Every fashion store on Verndly is identity-verified before listing a single item. Your payment via MTN MoMo, Telecel Cash, AirtelTigo Money, or card is held safely in Paystack escrow until your order arrives and passes your 3-day inspection window. If a piece arrives damaged, stained, or completely different from the listing photos, you are protected for a free return or full refund.',
      'For fashion founders, Verndly charges a flat 4% fee (including Paystack processing) instead of the 20% fashion commission plus shipping deductions charged by legacy marketplaces — letting independent Ghanaian brands offer fairer prices directly to shoppers.',
    ],
    buyerHighlights: [
      {
        title: 'Verified boutiques & designers',
        detail:
          'Every seller passes identity and storefront checks before receiving a Verified Merchant badge.',
      },
      {
        title: '3-day inspection & fit protection',
        detail:
          'Received the wrong size, color, or defective stitching? Claim a protected return within 3 days of delivery.',
      },
      {
        title: 'Nationwide doorstep delivery',
        detail:
          'Same-day express in Accra & Kumasi, 24–48 hour inter-regional delivery, or free store pickup.',
      },
    ],
    faqs: [
      {
        question: 'Is it safe to buy clothes from independent Ghanaian brands on Verndly?',
        answer:
          'Yes. Unlike paying directly to an unverified Instagram vendor via MoMo, Verndly holds your payment in Paystack escrow until your order is delivered and backed by our 3-day buyer protection window.',
      },
      {
        question: 'What happens if the clothing I receive does not match the photos?',
        answer:
          'You have 3 calendar days from delivery confirmation to submit a return claim with photos. For wrong items, defects, or misrepresentation, the seller covers return courier fees and you receive a full Paystack refund.',
      },
      {
        question: 'How much does Verndly charge fashion sellers in Ghana?',
        answer:
          'Verndly charges a flat 4% platform fee (Paystack processing included) with zero buyer surcharges — compared to up to 20% commission plus shipping contributions on traditional marketplaces.',
      },
    ],
    keywords: [
      'ghanaian fashion brands online',
      'buy clothes online ghana',
      'independent fashion stores accra',
      'online thrift shop ghana',
      'verified clothing vendors ghana',
    ],
    relatedGuideSlug: 'sell-clothes-online-ghana',
  },
  {
    slug: 'electronics',
    apiName: 'Electronics',
    name: 'Electronics & Gadgets',
    metaTitle: 'Verified Electronics, Phones & Laptops in Ghana with Escrow',
    metaDescription:
      'Buy smartphones, laptops, audio gear, and tech accessories from verified Ghanaian tech vendors. Every purchase protected by 3-day Paystack escrow.',
    headline: 'Electronics and gadgets backed by 3-day escrow.',
    subheadline:
      'Shop smartphones, laptops, headphones, chargers, and accessories from verified Ghanaian tech stores without risking your Mobile Money.',
    editorialCopy: [
      'Buying a phone, laptop, or pair of headphones online in Ghana carries the highest scam risk on classifieds and social media — from swapped refurb devices to vanishing sellers after a MoMo transfer. Verndly eliminates pre-payment risk by holding your payment in Paystack escrow until your device is delivered and verified.',
      'Every electronics listing displays clear condition labels (Brand New, Refurbished, Used – Like New), storage specifications, and warranty terms directly from vetted Ghanaian merchants. You get 3 full calendar days from delivery to test battery health, ports, screen quality, and authenticity.',
    ],
    buyerHighlights: [
      {
        title: 'Zero fake-device risk',
        detail:
          'Test your phone, laptop, or accessory during the 3-day inspection period before funds settle permanently.',
      },
      {
        title: 'Clear condition & warranty specs',
        detail:
          'Listings specify Brand New, Refurbished, or Used grades alongside storage and warranty details.',
      },
      {
        title: 'Direct Paystack reversal on defects',
        detail:
          'Dead-on-arrival or misrepresented hardware qualifies for seller-paid return pickup and full refund.',
      },
    ],
    faqs: [
      {
        question: 'How does escrow protect me when buying a phone or laptop in Ghana?',
        answer:
          "Your Mobile Money or card payment stays in Verndly's Paystack escrow ledger while your device ships. You inspect and test the device for up to 3 days after delivery, and if it is faulty or counterfeit, you can file a claim for a full refund.",
      },
      {
        question: "Can I pick up electronics directly from the seller's shop?",
        answer:
          'Yes. Many verified tech merchants in Accra, Kumasi, and Takoradi offer free Store Pickup at checkout while keeping full escrow protection.',
      },
    ],
    keywords: [
      'buy electronics online ghana',
      'verified phone sellers accra',
      'laptops ghana escrow',
      'safe tech shopping ghana',
    ],
    relatedGuideSlug: 'how-to-shop-online-safely-in-ghana',
  },
  {
    slug: 'beauty-personal-care',
    apiName: 'Beauty & Personal Care',
    name: 'Beauty & Personal Care',
    metaTitle: 'Authentic Beauty, Skincare & Fragrance Brands in Ghana',
    metaDescription:
      'Shop genuine skincare, Ghanaian shea formulations, makeup, haircare, and fragrances from verified beauty stores on Verndly with 3-day buyer protection.',
    headline: 'Authentic beauty and skincare from vetted stores.',
    subheadline:
      'From locally formulated shea skincare and hair care to original fragrances and cosmetics — sourced exclusively from verified merchants.',
    editorialCopy: [
      'Counterfeit skincare and diluted fragrances are widespread across unmoderated marketplaces and pop-up social pages. On Verndly, every beauty merchant is verified with identity and proof of trade before opening a storefront, giving shoppers confidence in both international staples and authentic made-in-Ghana botanical brands.',
      'Pay safely with MTN MoMo, Telecel Cash, or card. Your funds remain protected in Paystack escrow so damaged bottles, expired stock, or wrong shades are immediately eligible for replacement or refund.',
    ],
    buyerHighlights: [
      {
        title: 'Vetted beauty merchants',
        detail:
          'Shop authentic local skincare formulators and verified cosmetics retailers in one place.',
      },
      {
        title: 'Transit-damage protection',
        detail:
          'Leaking bottles or shattered glass palettes delivered in transit are replaced or refunded in full.',
      },
      {
        title: 'Transparent product details',
        detail: 'Skin type, volume, and shelf-life details clearly listed before you check out.',
      },
    ],
    faqs: [
      {
        question: 'What if a skincare bottle leaks or breaks during delivery?',
        answer:
          "Take photos of the parcel and item within 3 days of delivery and open a return claim. Transit damage is covered 100% under Verndly's Buyer Protection Guarantee.",
      },
    ],
    keywords: [
      'beauty products ghana online',
      'skincare ghana verified',
      'authentic perfumes accra',
      'made in ghana skincare',
    ],
    relatedGuideSlug: 'how-to-check-if-online-seller-is-legit-ghana',
  },
  {
    slug: 'home-kitchen',
    apiName: 'Home & Kitchen',
    name: 'Home & Kitchen',
    metaTitle: 'Home Essentials, Appliances & Decor in Ghana — Verndly',
    metaDescription:
      'Shop furniture, kitchen appliances, lighting, and home decor from verified independent Ghanaian stores with escrow protection and nationwide courier delivery.',
    headline: 'Thoughtful home goods and kitchen appliances.',
    subheadline:
      'Furnish your space with appliances, cookware, lighting, and artisan decor from verified local shops across Ghana.',
    editorialCopy: [
      "Upgrading an apartment or stocking a kitchen shouldn't require navigating crowded markets or gambling on unverified delivery promises. Verndly connects you with verified Ghanaian homeware stores and independent makers offering tracked delivery and transparent shipping rates displayed right at checkout — with zero surprise rider surcharges.",
    ],
    buyerHighlights: [
      {
        title: 'Zero hidden delivery surcharges',
        detail:
          'The delivery fee shown at checkout is final. Couriers cannot demand extra gate or fuel fees.',
      },
      {
        title: 'Escrow-backed appliances',
        detail:
          'Verify that blenders, kettles, and electronics power on properly during your 3-day inspection period.',
      },
      {
        title: 'Flexible pickup or doorstep drop',
        detail: 'Choose tracked doorstep courier delivery or free store collection on bulky items.',
      },
    ],
    faqs: [
      {
        question: 'Can Verndly merchants deliver home appliances outside Accra?',
        answer:
          'Delivery reach is configured per merchant. Sellers based in Greater Accra today offer local courier delivery, free store pickup where enabled, and regional dispatch where their courier options support it.',
      },
    ],
    keywords: [
      'home appliances ghana online',
      'kitchenware accra',
      'furniture ghana verified stores',
      'home decor ghana',
    ],
    relatedGuideSlug: 'delivery-and-pickup-ghana',
  },
  {
    slug: 'food-beverages',
    apiName: 'Food & Beverages',
    name: 'Food & Beverages',
    metaTitle: 'Artisan Snacks, Groceries & Local Drinks in Ghana — Verndly',
    metaDescription:
      'Order packaged foods, spices, organic honey, snacks, and beverages directly from verified Ghanaian producers with fast dispatch.',
    headline: 'Packaged foods, spices, and Ghanaian pantry favorites.',
    subheadline:
      'Support local food entrepreneurs delivering fresh-packed snacks, spices, teas, and specialty beverages nationwide.',
    editorialCopy: [
      'From small-batch shito and organic northern honey to specialty coffee, granola, and hibiscus blends, independent Ghanaian food brands thrive on direct customer relationships. Verndly gives food entrepreneurs a flat 4% fee structure so more value goes into fresh ingredients and safe packaging.',
    ],
    buyerHighlights: [
      {
        title: 'Direct from local producers',
        detail: 'Buy fresh-batch pantry staples straight from verified Ghanaian food brands.',
      },
      {
        title: 'Fast same-day & 24h dispatch',
        detail:
          'Merchants publish clear dispatch windows so perishable or snack orders arrive fresh.',
      },
      {
        title: 'Safe MoMo & card checkout',
        detail: 'Pay seamlessly via Paystack with full order tracking from kitchen to doorstep.',
      },
    ],
    faqs: [
      {
        question: 'How quickly are food and snack orders delivered?',
        answer:
          'Intra-city orders in Accra or Kumasi with same-day dispatch typically arrive within 2 to 6 hours of courier handover.',
      },
    ],
    keywords: [
      'buy snacks online ghana',
      'made in ghana food brands',
      'groceries online accra',
      'ghanaian spices online',
    ],
  },
  {
    slug: 'books-stationery',
    apiName: 'Books & Stationery',
    name: 'Books & Stationery',
    metaTitle: 'Books, Journals & Stationery from Ghanaian Bookshops — Verndly',
    metaDescription:
      'Find African literature, university textbooks, planners, and office stationery from verified independent Ghanaian bookshops on Verndly.',
    headline: 'Books, planners, and stationery from local shops.',
    subheadline:
      'Explore textbooks, African fiction, business books, journals, and study essentials delivered to campuses and offices across Ghana.',
    editorialCopy: [
      'Whether you are sourcing university textbooks, African literary classics, or minimalist journals, Verndly connects readers directly with independent Ghanaian booksellers and stationery studios — complete with transparent pricing and campus-friendly courier delivery.',
    ],
    buyerHighlights: [
      {
        title: 'Independent Ghanaian bookshops',
        detail: 'Discover curated titles from local booksellers and student-run stationery brands.',
      },
      {
        title: 'Accra & inter-regional delivery',
        detail:
          'Same-day and next-day delivery in Accra (including Legon), plus inter-regional parcel dispatch arranged directly with participating sellers.',
      },
      {
        title: 'Escrow-protected orders',
        detail: 'Wrong edition or damaged spine? Protected by our 3-day return guarantee.',
      },
    ],
    faqs: [
      {
        question: 'Do sellers deliver books to university campuses across Ghana?',
        answer:
          'Yes. Each merchant sets their delivery coverage on their storefront — including Accra campus drop-offs, free store pickup where offered, and inter-regional parcel dispatch where supported.',
      },
    ],
    keywords: ['buy books online ghana', 'stationery shop accra', 'textbooks ghana online'],
  },
  {
    slug: 'jewelry-watches',
    apiName: 'Jewelry & Watches',
    name: 'Jewelry & Watches',
    metaTitle: 'Jewelry, Watches & Handcrafted Accessories in Ghana — Verndly',
    metaDescription:
      'Shop verified timepieces, minimalist jewelry, and Ghanaian beadwork from trusted independent makers with 3-day escrow protection.',
    headline: 'Fine jewelry, beadwork, and watches you can trust.',
    subheadline:
      'Shop authentic watches and handcrafted jewelry from verified Ghanaian artisans and jewelers with Paystack escrow protection.',
    editorialCopy: [
      'Jewelry and watches are among the most frequently misrepresented items on social media shops. Shopping through Verndly guarantees that your payment is protected in escrow while you confirm metal finish, craftsmanship, and watch functionality in person.',
    ],
    buyerHighlights: [
      {
        title: 'Verified jewelers & artisans',
        detail: 'Buy directly from vetted independent brands and traditional beadwork studios.',
      },
      {
        title: '3-day quality verification',
        detail: 'Confirm material finish and timepiece accuracy with zero pre-payment risk.',
      },
      {
        title: 'Gift-ready delivery',
        detail: 'Tracked courier delivery straight to you or your recipient anywhere in Ghana.',
      },
    ],
    faqs: [
      {
        question: 'What if a watch arrives non-functional or different from the listing?',
        answer:
          'Open a return claim within 3 calendar days of delivery for a seller-covered return pickup and full Paystack refund.',
      },
    ],
    keywords: ['jewelry online ghana', 'watches accra verified', 'ghanaian beadwork online'],
  },
  {
    slug: 'art-crafts',
    apiName: 'Art & Crafts',
    name: 'Art & Crafts',
    metaTitle: 'Handmade Art, Crafts & Made-in-Ghana Decor — Verndly',
    metaDescription:
      'Discover original paintings, textile art, ceramics, and handcrafted decor from independent Ghanaian artists on Verndly.',
    headline: 'Original art and handmade Ghanaian craft.',
    subheadline:
      'Collect paintings, woven textiles, pottery, and bespoke pieces directly from verified independent artists across Ghana.',
    editorialCopy: [
      'Ghanaian creators produce extraordinary paintings, kente-inspired textiles, woodcraft, and ceramics. Verndly gives artists a clean digital gallery with a flat 4% fee and escrow-backed checkout so collectors can commission and purchase confidently.',
    ],
    buyerHighlights: [
      {
        title: 'Direct from the creator',
        detail: '96% of every sale goes directly to the independent artist or craft studio.',
      },
      {
        title: 'Safe fragile-item transit',
        detail: 'Damage-in-transit protection ensures art arrives safely or is refunded in full.',
      },
      {
        title: 'Custom & made-to-order clarity',
        detail: 'Clear lead times and dimensions published upfront on every piece.',
      },
    ],
    faqs: [
      {
        question: 'Are fragile art and craft items protected during delivery?',
        answer:
          'Yes. If an artwork arrives damaged due to transit mishandling, document it within 3 days for a full escrow refund or replacement.',
      },
    ],
    keywords: ['made in ghana art online', 'ghanaian crafts marketplace', 'buy paintings accra'],
  },
  {
    slug: 'health-wellness',
    apiName: 'Health & Wellness',
    name: 'Health & Wellness',
    metaTitle: 'Health, Supplements & Wellness Products in Ghana — Verndly',
    metaDescription:
      'Shop verified wellness essentials, herbal formulations, and fitness gear from vetted Ghanaian stores with escrow protection.',
    headline: 'Health and wellness from verified stores.',
    subheadline:
      'Source supplements, herbal teas, and personal wellness tools from vetted merchants with transparent labeling.',
    editorialCopy: [
      'Trust matters most with anything that goes into or onto your body. Verndly vets every health and wellness merchant and holds checkout funds in Paystack escrow so expired, unsealed, or counterfeit items never cost you money.',
    ],
    buyerHighlights: [
      {
        title: 'Sealed & authentic guarantee',
        detail: 'Tampered seals or expired stock qualify immediately for full escrow refunds.',
      },
      {
        title: 'Verified Ghanaian herbal & wellness brands',
        detail: 'Discover trusted local and international wellness essentials in one directory.',
      },
      {
        title: 'Discreet tracked courier delivery',
        detail:
          'Seller-configured doorstep delivery in Greater Accra and regional dispatch where offered.',
      },
    ],
    faqs: [
      {
        question: 'What if a wellness product arrives expired or with a broken seal?',
        answer:
          'Do not use the product — photograph the expiry date or seal and file a claim within 3 days for an immediate full refund from escrow.',
      },
    ],
    keywords: [
      'health wellness ghana online',
      'supplements accra verified',
      'herbal products ghana',
    ],
  },
  {
    slug: 'sports-outdoors',
    apiName: 'Sports & Outdoors',
    name: 'Sports & Outdoors',
    metaTitle: 'Sports Gear, Gym Equipment & Outdoor Essentials in Ghana — Verndly',
    metaDescription:
      'Shop football boots, gym accessories, activewear, and outdoor gear from verified Ghanaian sports stores with 3-day buyer protection.',
    headline: 'Sports gear and fitness essentials built to perform.',
    subheadline:
      'Find gym equipment, football boots, activewear, and outdoor accessories from verified independent sports vendors across Ghana.',
    editorialCopy: [
      'Gear up for the pitch, gym, or weekend trail without worrying about knockoff cleats or flimsy equipment. Every sports store on Verndly is verified and backed by 3-day escrow protection.',
    ],
    buyerHighlights: [
      {
        title: 'Verified sports retailers',
        detail: 'Shop jerseys, boots, weights, and yoga gear from trusted local specialists.',
      },
      {
        title: 'Protected sizing & quality',
        detail: 'Wrong size delivered or defective gear? Covered by our 3-day return window.',
      },
      {
        title: 'Fast courier dispatch',
        detail: 'Same-day and next-day delivery options available across major cities.',
      },
    ],
    faqs: [
      {
        question: 'Can I pay with Mobile Money for sports equipment?',
        answer:
          'Yes — MTN MoMo, Telecel Cash, AirtelTigo Money, and bank cards are all supported through Paystack escrow.',
      },
    ],
    keywords: ['sports equipment ghana online', 'gym gear accra', 'football boots ghana'],
  },
  {
    slug: 'baby-kids',
    apiName: 'Baby & Kids',
    name: 'Baby & Kids',
    metaTitle: 'Baby Gear, Kids Clothing & Toys from Verified Stores in Ghana',
    metaDescription:
      'Shop safe baby essentials, kids apparel, and educational toys from vetted Ghanaian family shops with 3-day Paystack escrow protection.',
    headline: 'Everyday essentials for babies and growing kids.',
    subheadline:
      'Discover gentle babywear, nursery items, and kids clothing from trusted independent family boutiques across Ghana.',
    editorialCopy: [
      'Parents deserve dependable quality and stress-free delivery. Verndly verifies every baby and kids merchant and holds payments in escrow until your order reaches your doorstep in perfect condition.',
    ],
    buyerHighlights: [
      {
        title: 'Trusted family boutiques',
        detail: "Vetted independent Ghanaian baby and children's stores.",
      },
      {
        title: 'Age-clear product details',
        detail: 'Clear age-group sizing and material specs on every listing.',
      },
      {
        title: 'Doorstep convenience',
        detail: 'Skip traffic with tracked courier delivery right to your home.',
      },
    ],
    faqs: [
      {
        question: 'Are baby and kids orders covered by the 3-day return guarantee?',
        answer:
          'Yes. Unused, unopened items that arrive damaged, defective, or incorrect are eligible for a full refund or free replacement within 3 days.',
      },
    ],
    keywords: ['baby shop ghana online', 'kids clothing accra', 'baby gear ghana'],
  },
  {
    slug: 'office-supplies',
    apiName: 'Office Supplies',
    name: 'Office Supplies',
    metaTitle: 'Office Supplies, Desk Gear & Packaging in Ghana — Verndly',
    metaDescription:
      'Order desk accessories, printing supplies, and business packaging from verified Ghanaian suppliers with transparent pricing and escrow protection.',
    headline: 'Office essentials and business supplies delivered.',
    subheadline:
      'Keep your studio, startup, or home office stocked with supplies from verified Ghanaian merchants.',
    editorialCopy: [
      'From small business shipping boxes and thermal labels to desk setups and everyday stationery, Verndly makes sourcing reliable office supplies simple — with clean digital receipts and Paystack escrow protection on every order.',
    ],
    buyerHighlights: [
      {
        title: 'Digital receipts for every order',
        detail: 'Clean payment records for startup and SME bookkeeping.',
      },
      {
        title: 'Packaging for fellow sellers',
        detail: 'Find boxes, mailers, and branding supplies from verified local vendors.',
      },
      {
        title: 'Direct store pickup or office drop',
        detail: 'Fast intra-city dispatch straight to your workplace.',
      },
    ],
    faqs: [
      {
        question: 'Do I get an order receipt for business expenses?',
        answer:
          'Yes. Every completed Verndly order includes a downloadable digital order receipt in your account.',
      },
    ],
    keywords: [
      'office supplies ghana online',
      'packaging materials accra',
      'desk accessories ghana',
    ],
  },
  {
    slug: 'shoes-footwear',
    apiName: 'Shoes & Footwear',
    name: 'Shoes & Footwear',
    metaTitle: 'Sneakers, Shoes & Footwear in Ghana from Verified Stores',
    metaDescription:
      'Shop sneakers, loafers, heels, boots, sandals, and slides by exact EU/UK size from verified Ghanaian footwear stores with 3-day Paystack escrow.',
    headline: 'Sneakers, boots, heels, and everyday footwear in your exact size.',
    subheadline:
      'Pick your exact EU/UK shoe size and colour before checkout from verified Ghanaian footwear stores — every pair backed by 3-day Paystack escrow.',
    editorialCopy: [
      'Buying sneakers, dress shoes, or heels online in Ghana used to mean guessing fit over WhatsApp and risking a non-refundable MoMo transfer. On Verndly, every footwear listing uses structured EU/UK shoe sizes and colour swatches so you select your exact size before adding to cart.',
      'Your Mobile Money or card payment stays protected in 3-day Paystack escrow until your pair arrives and you confirm sizing, stitching, and authenticity.',
    ],
    buyerHighlights: [
      {
        title: 'Structured EU/UK size selection',
        detail: 'Pick exact sizes and colourways directly on product cards before checkout.',
      },
      {
        title: '3-day fit & quality protection',
        detail:
          'Wrong size sent or defective sole? File a protected return within 3 days of delivery.',
      },
      {
        title: 'Verified local sneaker & shoe stores',
        detail: 'Every footwear seller passes identity verification before taking orders.',
      },
    ],
    faqs: [
      {
        question: 'Can I choose my shoe size and colour before checking out on Verndly?',
        answer:
          'Yes. Every Shoes & Footwear listing supports structured size and colour selectors directly on product cards and product detail pages before you add to cart.',
      },
      {
        question: 'What if the wrong shoe size is delivered?',
        answer:
          'Submit a return claim within 3 calendar days of delivery with photos. If the seller sent the wrong size or colour, you are protected for a free exchange or full Paystack refund.',
      },
    ],
    keywords: [
      'buy sneakers online ghana',
      'shoes online accra',
      'footwear stores ghana',
      'loafers heels boots ghana',
      'verified sneaker shops accra',
    ],
  },
  {
    slug: 'home-furniture',
    apiName: 'Home & Furniture',
    name: 'Home & Furniture',
    metaTitle: 'Home Decor, Furniture & Kitchen Essentials in Ghana — Verndly',
    metaDescription:
      'Shop furniture, home decor, bedding, lighting, and kitchen essentials from verified Ghanaian stores with distance-priced delivery and 3-day escrow.',
    headline: 'Furniture, decor, and home essentials from verified Ghanaian makers.',
    subheadline:
      'Furnish your space with sofas, bedding, lighting, appliances, and handcrafted home decor backed by 3-day Paystack escrow.',
    editorialCopy: [
      'Discover furniture workshops, decor boutiques, and kitchenware stores across Ghana. Sellers configure transparent pickup or distance-based delivery pricing from their store location, while Paystack escrow protects high-value home purchases until safe delivery.',
    ],
    buyerHighlights: [
      {
        title: 'Escrow on big-ticket furniture',
        detail: 'Payments stay safely held until your items arrive intact and pass inspection.',
      },
      {
        title: 'Transparent delivery pricing',
        detail:
          'See seller pickup options or distance-calculated delivery fees upfront at checkout.',
      },
    ],
    faqs: [
      {
        question: 'Are furniture and appliance orders protected against transit damage?',
        answer:
          'Yes. Inspect your delivery upon arrival and file a claim within 3 days if anything arrives damaged or missing parts.',
      },
    ],
    keywords: [
      'furniture online ghana',
      'home decor accra',
      'bedding and lighting ghana',
      'kitchen appliances online ghana',
    ],
  },
  {
    slug: 'sports-fitness',
    apiName: 'Sports & Fitness',
    name: 'Sports & Fitness',
    metaTitle: 'Gym Gear, Activewear & Sports Equipment in Ghana — Verndly',
    metaDescription:
      'Order gym weights, activewear, jerseys, running shoes, and outdoor gear from verified Ghanaian sports stores with 3-day Paystack escrow.',
    headline: 'Gym equipment, activewear, and sports gear built for performance.',
    subheadline:
      'Shop verified Ghanaian fitness and sports vendors with transparent sizing, distance delivery, and 3-day buyer protection.',
    editorialCopy: [
      'Whether you are setting up a home gym in Accra or picking up match jerseys and training gear, Verndly connects you with verified sports vendors under 3-day Paystack escrow.',
    ],
    buyerHighlights: [
      {
        title: 'Verified sports & gym merchants',
        detail: 'Authentic dumbbells, mats, jerseys, and activewear from vetted stores.',
      },
      {
        title: '3-day inspection guarantee',
        detail: 'Confirm build quality and sizing before escrow settles to the seller.',
      },
    ],
    faqs: [
      {
        question: 'Can I pick up heavy gym equipment directly from the seller?',
        answer:
          'Yes. Sellers offering Store Pickup let you collect orders directly at zero delivery cost.',
      },
    ],
    keywords: [
      'gym equipment ghana online',
      'activewear accra',
      'sports gear ghana',
      'fitness accessories ghana',
    ],
  },
  {
    slug: 'groceries-food',
    apiName: 'Groceries & Food',
    name: 'Groceries & Food',
    metaTitle: 'Ghanaian Groceries, Pantry Staples & Artisanal Foods — Verndly',
    metaDescription:
      'Buy packaged Ghanaian groceries, spices, honey, snacks, and drinks from verified local food producers with fast delivery and Paystack escrow.',
    headline: 'Authentic Ghanaian pantry staples, spices, and local foods.',
    subheadline:
      'Order directly from verified food brands and specialty grocers across Ghana with Paystack escrow protection.',
    editorialCopy: [
      'Support local food makers producing organic honey, shito, roasted coffee, cocoa products, snacks, and everyday groceries — with clear weights, expiry dates, and reliable delivery.',
    ],
    buyerHighlights: [
      {
        title: 'Direct from Ghanaian producers',
        detail: 'Freshly packed local staples, spices, snacks, and beverages.',
      },
      {
        title: 'Protected delivery & seal checks',
        detail: 'Damaged seals or wrong items qualify for protected refunds under 3-day escrow.',
      },
    ],
    faqs: [
      {
        question: 'How fast are grocery orders delivered?',
        answer:
          'Greater Accra stores typically offer same-day dispatch or Store Pickup depending on the seller’s configured delivery zones.',
      },
    ],
    keywords: [
      'buy groceries online ghana',
      'ghanaian snacks and spices online',
      'artisanal food stores accra',
    ],
  },
  {
    slug: 'vehicles-auto-parts',
    apiName: 'Vehicles & Auto Parts',
    name: 'Vehicles & Auto Parts',
    metaTitle: 'Auto Parts, Car Accessories & Care Products in Ghana — Verndly',
    metaDescription:
      'Shop car accessories, spare parts, motor oils, dashcams, and auto care from verified Ghanaian auto stores with 3-day Paystack escrow.',
    headline: 'Auto parts, car accessories, and vehicle care from verified shops.',
    subheadline:
      'Find genuine car care kits, electronics, tires, and replacement parts with Paystack escrow peace of mind.',
    editorialCopy: [
      'Avoid counterfeit parts and unverified roadside transfers. Verndly lists verified Ghanaian auto accessory and spare-part merchants with clear compatibility details and 3-day buyer protection.',
    ],
    buyerHighlights: [
      {
        title: 'Compatibility & spec clarity',
        detail: 'Check brand, model fit, and condition before ordering.',
      },
      {
        title: 'Escrow-backed spare parts',
        detail: 'Protected refunds if a part arrives damaged or does not match the listing.',
      },
    ],
    faqs: [
      {
        question: 'Are car electronics and accessories covered by 3-day buyer protection?',
        answer:
          'Yes. Every online order on Verndly is protected by 3-day Paystack escrow for defects, damage, or misrepresentation.',
      },
    ],
    keywords: ['car accessories ghana online', 'auto parts accra', 'vehicle care products ghana'],
  },
  {
    slug: 'tools-hardware',
    apiName: 'Tools & Hardware',
    name: 'Tools & Hardware',
    metaTitle: 'Power Tools, Hardware & DIY Supplies in Ghana — Verndly',
    metaDescription:
      'Order power tools, hand tools, electricals, plumbing gear, and safety equipment from verified Ghanaian hardware stores with 3-day Paystack escrow.',
    headline: 'Reliable tools, hardware, and workshop gear delivered.',
    subheadline:
      'Source power tools, hand tools, electrical fittings, and DIY essentials from verified Ghanaian merchants.',
    editorialCopy: [
      'From home DIY toolkits to contractor-grade drills, solar fittings, and safety gear, Verndly gives buyers verified hardware suppliers and clean digital receipts under Paystack escrow.',
    ],
    buyerHighlights: [
      {
        title: 'Verified hardware merchants',
        detail: 'Order genuine power tools and electricals without pre-payment risk.',
      },
      {
        title: '3-day testing window',
        detail: 'Test tools on arrival before funds release to the seller.',
      },
    ],
    faqs: [
      {
        question: 'Can contractors get digital receipts for hardware orders?',
        answer: 'Yes. Every Verndly order generates a permanent digital receipt in your account.',
      },
    ],
    keywords: ['power tools ghana online', 'hardware store accra online', 'diy tools ghana'],
  },
  {
    slug: 'pets-animals',
    apiName: 'Pets & Animals',
    name: 'Pets & Animals',
    metaTitle: 'Pet Food, Toys & Grooming Supplies in Ghana — Verndly',
    metaDescription:
      'Shop dog and cat food, leashes, grooming supplies, and pet accessories from verified Ghanaian pet stores with 3-day Paystack escrow.',
    headline: 'Pet food, grooming gear, and accessories for happy pets.',
    subheadline:
      'Order trusted pet food, bowls, collars, and care supplies from verified Ghanaian pet shops.',
    editorialCopy: [
      'Keep your pets stocked with authentic food, treats, toys, and grooming products from verified local pet stores with convenient doorstep delivery or Store Pickup.',
    ],
    buyerHighlights: [
      {
        title: 'Trusted pet care vendors',
        detail: 'Authentic food and grooming essentials from vetted local pet stores.',
      },
      {
        title: 'Convenient home delivery',
        detail: 'Skip errands with distance-priced courier delivery across your area.',
      },
    ],
    faqs: [
      {
        question: 'Are sealed pet food orders protected by Verndly escrow?',
        answer:
          'Yes. Unopened or damaged-in-transit items are protected under our 3-day buyer protection policy.',
      },
    ],
    keywords: ['pet shop ghana online', 'dog food accra online', 'pet accessories ghana'],
  },
  {
    slug: 'gifts-hampers',
    apiName: 'Gifts & Hampers',
    name: 'Gifts & Hampers',
    metaTitle: 'Curated Gift Boxes, Hampers & Flowers in Ghana — Verndly',
    metaDescription:
      'Send curated gift boxes, birthday hampers, flowers, and custom presents from verified Ghanaian gift shops with 3-day Paystack escrow.',
    headline: 'Thoughtful gift boxes, hampers, and custom keepsakes.',
    subheadline:
      'Find birthday hampers, anniversary boxes, flowers, and personalized gifts from verified Ghanaian creators — or ask Verndly AI for gift ideas by budget.',
    editorialCopy: [
      'Celebrating a birthday, graduation, or corporate milestone in Ghana? Browse curated hampers and personalized gifts from verified local studios, or describe the recipient and your GH₵ budget to Verndly AI for instant matches.',
    ],
    buyerHighlights: [
      {
        title: 'Verndly AI gift finder',
        detail: 'Search by occasion and GH₵ budget in plain English to find curated gifts fast.',
      },
      {
        title: 'Verified gift studios',
        detail:
          'Pay safely via Paystack escrow even when ordering from abroad for loved ones in Ghana.',
      },
    ],
    faqs: [
      {
        question: 'Can I pay with a card or Mobile Money for a gift delivered in Accra?',
        answer:
          'Yes. Verndly accepts Visa, Mastercard, MTN MoMo, Telecel Cash, and AirtelTigo Money through Paystack escrow.',
      },
    ],
    keywords: [
      'gift hampers ghana online',
      'birthday gift boxes accra',
      'send gifts to ghana online',
    ],
  },
  {
    slug: 'computing',
    apiName: 'Computing',
    name: 'Computing',
    metaTitle: 'Desktops, Keyboards, PC Parts & Accessories in Ghana — Verndly',
    metaDescription:
      'Shop desktops, monitors, keyboards, mice, laptop bags, GPUs, and computer accessories from verified Ghanaian tech vendors with 3-day Paystack escrow.',
    headline: 'Computers, peripherals, and workspace gear built to perform.',
    subheadline:
      'Upgrade your desk with desktops, keyboards, docks, components, and laptop accessories from verified Ghanaian tech stores.',
    editorialCopy: [
      'Whether you are outfitting a developer workstation, gaming rig, or student laptop setup, Verndly connects you with vetted Ghanaian computer merchants backed by 3-day Paystack escrow so every component and peripheral arrives tested and authentic.',
    ],
    buyerHighlights: [
      {
        title: '3-day hardware testing window',
        detail: 'Check compatibility, ports, and performance before escrow settles to the seller.',
      },
      {
        title: 'Clear specs upfront',
        detail: 'RAM, storage, connectivity, and warranty terms listed clearly on every product.',
      },
    ],
    faqs: [
      {
        question: 'Can I return a computer accessory or component if it arrives defective?',
        answer:
          'Yes. File a return claim within 3 calendar days of delivery for a seller-covered return and full Paystack refund.',
      },
    ],
    keywords: ['computers ghana online', 'pc accessories accra', 'keyboards mice ghana'],
  },
  {
    slug: 'appliances',
    apiName: 'Appliances',
    name: 'Appliances',
    metaTitle: 'Home & Kitchen Appliances in Ghana with Escrow — Verndly',
    metaDescription:
      'Buy fridges, freezers, air conditioners, washing machines, cookers, blenders, air fryers, and generators from verified Ghanaian appliance stores.',
    headline: 'Major and small home appliances backed by 3-day escrow.',
    subheadline:
      'Shop refrigerators, washing machines, split ACs, gas cookers, blenders, air fryers, and backup power from vetted merchants across Ghana.',
    editorialCopy: [
      'Appliances are big household investments. On Verndly, your Mobile Money or card payment stays protected in Paystack escrow until your refrigerator, air conditioner, gas cooker, or air fryer arrives safely and powers on as advertised.',
    ],
    buyerHighlights: [
      {
        title: 'Protected high-value orders',
        detail: 'Verify power, cooling, and condition during your 3-day inspection window.',
      },
      {
        title: 'Transparent delivery or pickup',
        detail:
          'See upfront delivery fees or free store collection with zero surprise rider charges.',
      },
    ],
    faqs: [
      {
        question: 'What if an appliance arrives dented or dead on arrival?',
        answer:
          'Document the issue with photos within 3 calendar days of delivery to receive a replacement or full Paystack refund.',
      },
    ],
    keywords: [
      'home appliances ghana online',
      'fridges freezers accra',
      'air conditioners ghana',
      'blenders air fryers ghana',
    ],
  },
  {
    slug: 'gaming',
    apiName: 'Gaming',
    name: 'Gaming',
    metaTitle: 'PlayStation, Xbox, Nintendo & PC Gaming in Ghana — Verndly',
    metaDescription:
      'Shop PS5, Xbox, Nintendo Switch, controllers, gaming chairs, headsets, and VR gear from verified Ghanaian gaming stores with 3-day Paystack escrow.',
    headline: 'Consoles, controllers, and pro gaming setups with escrow.',
    subheadline:
      'Discover PlayStation, Xbox, Nintendo, gaming laptops, chairs, and headsets from verified local gaming retailers across Ghana.',
    editorialCopy: [
      'Avoid counterfeit DualSense controllers and risky pre-payments on social media. Every gaming merchant on Verndly is verified and every console, headset, or game disc is covered by 3-day Paystack escrow.',
    ],
    buyerHighlights: [
      {
        title: 'Authentic consoles & controllers',
        detail: 'Test sticks, triggers, and disc drives during your 3-day inspection window.',
      },
      {
        title: 'Verified Ghanaian gaming shops',
        detail: 'Pay safely via MTN MoMo, Telecel Cash, or card through Paystack escrow.',
      },
    ],
    faqs: [
      {
        question: 'Are PS5 and Xbox orders protected by Verndly escrow?',
        answer:
          'Yes. Your payment is held safely in Paystack escrow until your console or accessory is delivered and verified.',
      },
    ],
    keywords: ['ps5 ghana online', 'gaming consoles accra', 'gaming chairs headsets ghana'],
  },
  {
    slug: 'luggage-travel',
    apiName: 'Luggage & Travel',
    name: 'Luggage & Travel',
    metaTitle: 'Suitcases, Trolley Bags & Travel Gear in Ghana — Verndly',
    metaDescription:
      'Shop hardshell suitcases, luggage sets, travel backpacks, packing cubes, and travel accessories from verified Ghanaian stores with Paystack escrow.',
    headline: 'Suitcases, backpacks, and travel gear built for every journey.',
    subheadline:
      'Find cabin trolleys, 3-piece luggage sets, duffel bags, and travel organizers from vetted local stores across Ghana.',
    editorialCopy: [
      'Prepare for business trips, diaspora travel, or weekend getaways with durable suitcases and organizers delivered straight to your doorstep under 3-day Paystack escrow.',
    ],
    buyerHighlights: [
      {
        title: 'Clear luggage dimensions & sizes',
        detail: 'Compare cabin, medium, large, and multi-piece sets before checking out.',
      },
      {
        title: 'Damage-free delivery guarantee',
        detail:
          'Cracked shells or broken zippers on arrival qualify for free return or full refund.',
      },
    ],
    faqs: [
      {
        question: 'Can I order a full 3-piece luggage set for delivery in Accra?',
        answer:
          'Yes. Verified luggage sellers offer direct doorstep delivery or free store pickup at checkout.',
      },
    ],
    keywords: ['suitcases ghana online', 'luggage sets accra', 'travel bags ghana'],
  },
  {
    slug: 'garden-outdoor-living',
    apiName: 'Garden & Outdoor Living',
    name: 'Garden & Outdoor Living',
    metaTitle: 'Patio Furniture, Grills, Plants & Solar Lights in Ghana — Verndly',
    metaDescription:
      'Shop patio sets, BBQ grills, planters, garden tools, and solar floodlights from verified Ghanaian stores with 3-day Paystack escrow.',
    headline: 'Patio furniture, grills, plants, and solar outdoor lighting.',
    subheadline:
      'Upgrade your compound, balcony, or garden with verified outdoor furniture, BBQ gear, and solar lighting across Ghana.',
    editorialCopy: [
      'Transform outdoor spaces with weather-ready patio sets, planters, charcoal grills, and solar security lights sourced from trusted Ghanaian merchants.',
    ],
    buyerHighlights: [
      {
        title: 'Weather-ready outdoor gear',
        detail: 'Shop solar floodlights, grills, and patio furniture from verified sellers.',
      },
      {
        title: '3-day Paystack escrow',
        detail: 'Confirm quality and completeness on delivery before funds settle.',
      },
    ],
    faqs: [
      {
        question: 'Are solar floodlights and garden tools covered by buyer protection?',
        answer:
          'Yes. Test outdoor solar lighting and tools within 3 days of delivery under Paystack escrow.',
      },
    ],
    keywords: ['patio furniture ghana', 'bbq grill accra', 'solar outdoor lights ghana'],
  },
  {
    slug: 'musical-instruments',
    apiName: 'Musical Instruments',
    name: 'Musical Instruments',
    metaTitle: 'Guitars, Keyboards, Drums & Studio Gear in Ghana — Verndly',
    metaDescription:
      'Buy guitars, digital pianos, drum kits, microphones, audio interfaces, and DJ equipment from verified Ghanaian music shops with Paystack escrow.',
    headline: 'Instruments, studio monitors, and live sound gear you can trust.',
    subheadline:
      'Shop guitars, Yamaha keyboards, drums, DJ controllers, and recording gear from verified music stores across Ghana.',
    editorialCopy: [
      'From church PA systems and home recording studios to beginner acoustic guitars and DJ rigs, Verndly connects musicians with verified Ghanaian instrument retailers backed by 3-day Paystack escrow.',
    ],
    buyerHighlights: [
      {
        title: 'Test sound quality on arrival',
        detail: '3-day inspection window to verify audio interfaces, mics, and instruments.',
      },
      {
        title: 'Verified local music shops',
        detail: 'Shop genuine gear without risking upfront social-media transfers.',
      },
    ],
    faqs: [
      {
        question: 'Are studio microphones and keyboards protected by 3-day escrow?',
        answer:
          'Yes. If an instrument or audio interface arrives damaged or faulty, you can claim a full Paystack refund within 3 days.',
      },
    ],
    keywords: ['musical instruments ghana', 'keyboards guitars accra', 'studio gear ghana'],
  },
  {
    slug: 'agriculture-farming',
    apiName: 'Agriculture & Farming',
    name: 'Agriculture & Farming',
    metaTitle: 'Farm Tools, Seeds, Poultry & Irrigation Equipment in Ghana — Verndly',
    metaDescription:
      'Order knapsack sprayers, seeds, egg incubators, drip irrigation kits, water pumps, and agro-processing equipment from verified Ghanaian suppliers.',
    headline: 'Farm equipment, irrigation, seeds, and poultry supplies.',
    subheadline:
      'Source dependable agricultural tools, poultry incubators, pumps, and farm inputs from verified suppliers across Ghana.',
    editorialCopy: [
      'Equip your farm or agribusiness with verified sprayers, water pumps, drip irrigation kits, incubators, and fertilizers — backed by transparent pricing, digital receipts, and 3-day Paystack escrow.',
    ],
    buyerHighlights: [
      {
        title: 'Verified agro-dealers',
        detail: 'Order genuine pumps, sprayers, and incubators without pre-payment risk.',
      },
      {
        title: 'Digital business receipts',
        detail: 'Clean order records for farm bookkeeping and bulk procurement.',
      },
    ],
    faqs: [
      {
        question: 'Can farmers pay via Mobile Money for agricultural equipment?',
        answer:
          'Yes. MTN MoMo, Telecel Cash, AirtelTigo Money, and cards are all supported through Paystack escrow.',
      },
    ],
    keywords: ['farm equipment ghana', 'poultry supplies accra', 'irrigation kits ghana'],
  },
  {
    slug: 'services',
    apiName: 'Services',
    name: 'Services',
    metaTitle: 'Trusted Local & Digital Services in Ghana — Verndly',
    metaDescription:
      'Book verified tech repairs, photography, cleaning, salon services, tailoring, and digital creative work across Ghana on Verndly.',
    headline: 'Trusted local and creative services from verified pros.',
    subheadline:
      'Find vetted device repair technicians, photographers, makeup artists, tailors, cleaners, and designers across Ghana.',
    editorialCopy: [
      'Connect with verified independent professionals and studios offering transparent service packages across Greater Accra and beyond.',
    ],
    buyerHighlights: [
      {
        title: 'Verified service providers',
        detail: 'Every provider passes identity verification before listing packages.',
      },
      {
        title: 'Upfront pricing & scope',
        detail: 'Clear turnaround times, locations, and deliverables before you book.',
      },
    ],
    faqs: [
      {
        question: 'Can I book both remote and on-site services on Verndly?',
        answer:
          'Yes. Each service listing clearly specifies whether it is delivered remotely, on-site at your location, or at the provider’s studio.',
      },
    ],
    keywords: ['local services ghana', 'device repair accra', 'event photography ghana'],
  },
];

export function slugifyCategory(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, ' ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function getCategoryProfileBySlug(slug: string): CategorySeoProfile | undefined {
  const normalized = slug.toLowerCase().trim();
  return CATEGORY_PROFILES.find(
    (c) => c.slug === normalized || slugifyCategory(c.apiName) === normalized,
  );
}

export function getCategoryProfileByName(name: string): CategorySeoProfile | undefined {
  const normalized = slugifyCategory(name);
  return CATEGORY_PROFILES.find(
    (c) => c.slug === normalized || slugifyCategory(c.apiName) === normalized,
  );
}
