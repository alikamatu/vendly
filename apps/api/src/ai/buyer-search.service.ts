import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { GeminiService } from './gemini.service';
import {
  AiBuyerIntent,
  AiBuyerSearchCandidate,
  AiBuyerSearchCatalogCategory,
  AiBuyerSearchCatalogContext,
  AiBuyerSearchFilters,
  AiBuyerSearchPlan,
  AiConversationTurn,
} from './gemini.types';
import {
  PUBLIC_IN_STOCK_PRODUCT_WHERE,
  PUBLIC_PRODUCT_WHERE,
} from '../product/product-visibility';
import { attachProductSlugs } from '../product/product-slug';
import {
  CATEGORY_SUBCATEGORIES,
  findSubcategoryDefinition,
  matchSubcategoryName,
} from '../product/category-taxonomy';

const STOP_WORDS = new Set([
  'a',
  'an',
  'the',
  'for',
  'my',
  'me',
  'i',
  'want',
  'need',
  'looking',
  'find',
  'show',
  'under',
  'below',
  'less',
  'than',
  'above',
  'over',
  'more',
  'between',
  'and',
  'or',
  'in',
  'on',
  'to',
  'of',
  'with',
  'ghs',
  'ghc',
  'cedis',
  'cedi',
  'ghana',
  'brand',
  'new',
  'used',
  'refurbished',
  'cheap',
  'affordable',
  'budget',
  'stock',
  'best',
  'good',
  'nice',
  'please',
  'something',
  'can',
  'you',
  'help',
  'get',
  'buy',
  'shop',
  'recommend',
  'some',
  'any',
  'really',
  'very',
  'give',
  'suggest',
  'options',
  'items',
  'products',
  'available',
]);

const COLOR_WORDS = new Set([
  'black',
  'white',
  'red',
  'blue',
  'navy',
  'green',
  'yellow',
  'pink',
  'purple',
  'brown',
  'beige',
  'cream',
  'grey',
  'gray',
  'gold',
  'silver',
  'orange',
  'maroon',
  'burgundy',
  'olive',
  'khaki',
  'teal',
  'tan',
  'multicolour',
  'multicolor',
]);

const MODIFIER_WORDS = new Set([
  ...COLOR_WORDS,
  'leather',
  'cotton',
  'denim',
  'silk',
  'satin',
  'linen',
  'wool',
  'nylon',
  'canvas',
  'plastic',
  'metal',
  'wooden',
  'wood',
  'glass',
  'ceramic',
  'mini',
  'small',
  'medium',
  'large',
  'xl',
  'xxl',
  'oversized',
  'slim',
  'fit',
  'classic',
  'vintage',
  'modern',
  'casual',
  'formal',
  'luxury',
  'premium',
  'original',
  'authentic',
  'wireless',
  'bluetooth',
  'portable',
  'fast',
  'smart',
  'digital',
  'electric',
  'rechargeable',
  'waterproof',
  'heavy',
  'light',
  'mens',
  'men',
  'womens',
  'women',
  'ladies',
  'lady',
  'female',
  'male',
  'unisex',
  'kids',
  'boys',
  'girls',
  'gift',
  'present',
  'stylish',
  'trendy',
  'comfortable',
  'soft',
  'long',
  'short',
  'sleeve',
  'high',
  'low',
  'flat',
  'thick',
  'thin',
  'double',
  'single',
  'set',
  'pack',
  'pair',
  'piece',
  'pro',
  'max',
  'plus',
  'ultra',
  'lite',
  'deals',
  'deal',
  'sale',
  'discount',
  'promo',
  'trending',
  'popular',
  'top',
]);

const BROAD_CATEGORY_WORDS = new Set([
  'clothing',
  'clothes',
  'apparel',
  'wear',
  'fashion',
  'electronics',
  'electronic',
  'gadgets',
  'gadget',
  'tech',
  'beauty',
  'accessories',
  'accessory',
  'home',
  'living',
  'stuff',
  'things',
  'gear',
  'essentials',
  'collection',
  'outfit',
  'outfits',
]);

const BUNDLE_BONUS_RE =
  /\b(?:with|plus|incl(?:uding|udes)?|\+)\s+(?:a\s+)?(?:free\s+)?(?:phone\s+)?(?:case|cover|charger|cable|pouch|bag|strap|stand|screen\s*protector|tempered\s*glass)\b/gi;

const PLATFORM_HELP_RE =
  /\b(escrow|paystack|momo|mobile\s*money|telecel|airteltigo|how\s+do(es)?\s+(verndly|payment|delivery|return|refund|shipping)|sell\s+on\s+verndly|open\s+a\s+store|is\s+verndly\s+safe|buyer\s+protection|return\s+policy)\b/i;

const CORRECTION_RE =
  /\b(not what i|didn'?t ask|don'?t understand|do not understand|you don'?t understand|wrong|those are|these are|that(?:'s| is) not|you (?:gave|showed|recommended)|i said|i asked|i meant|stop (?:showing|recommending))\b/i;

const GARMENT_OR_PRODUCT_RE =
  /\b(shirts?|t-?shirts?|polos?|hoodies?|jeans|trousers?|pants|dresses?|gowns?|blouses?|skirts?|sneakers?|heels?|shoes?|sandals?|slippers?|boots?|loafers?|mules?|bags?|handbags?|backpacks?|totes?|luggage|suitcases?|watches?|phones?|iphones?|laptops?|macbooks?|tablets?|ipads?|perfumes?|colognes?|wigs?|tvs?|monitors?|fans?|jackets?|suits?|shorts|joggers?|headphones?|earbuds?|airpods?|speakers?|chargers?|power\s*banks?|cameras?|drones?|consoles?|controllers?|gamepads?|blenders?|fridges?|chairs?|desks?|lamps?|mugs?|jewelry|necklaces?|bracelets?|rings?|earrings?|sunglasses|glasses|belts?|hats?|caps?|wallets?|purses?|skincare|serums?|lotions?|makeup|lipsticks?)\b/i;

const SHOP_SIGNAL_RE =
  /\b(buy|looking\s+for|find\s+me|shop\s+for|deal|deals|gift|present|outfit|budget|cedis|ghs|gh₵)\b/i;

interface AccessoryRule {
  trigger: RegExp;
  subcategories?: string[];
  allowIfQueryMatches: RegExp;
  excludeTerms: string[];
  blockedSubcategories?: string[];
}

const ACCESSORY_CONFLICT_RULES: AccessoryRule[] = [
  {
    trigger:
      /\b(smartphones?|mobile\s*phones?|phones?|iphones?|samsung\s*galaxy\s*[aszm]|tecno|infinix|redmi|xiaomi|pixel|itel|oneplus)\b/i,
    subcategories: ['Phones'],
    allowIfQueryMatches:
      /\b(case|cases|cover|covers|charger|chargers|cable|cables|protector|protectors|tempered|pouch|holder|stand|power\s*bank|powerbank|adapter|earpiece|skin|tripod|gimbal|ring\s*light)\b/i,
    excludeTerms: [
      'phone case',
      'case',
      'cover',
      'charger',
      'cable',
      'screen protector',
      'tempered glass',
      'pouch',
      'holder',
      'phone stand',
      'power bank',
      'powerbank',
      'adapter',
    ],
    blockedSubcategories: ['Chargers & Accessories'],
  },
  {
    trigger:
      /\b(laptops?|macbooks?|thinkpads?|elitebooks?|chromebooks?|ultrabooks?|notebooks?)\b/i,
    subcategories: ['Laptops'],
    allowIfQueryMatches:
      /\b(bag|bags|sleeve|sleeves|stand|charger|adapter|skin|sticker|cooler|cooling|dock|hub|case|cover|backpack|keyboard|mouse)\b/i,
    excludeTerms: [
      'laptop bag',
      'sleeve',
      'laptop stand',
      'stand',
      'charger',
      'adapter',
      'skin',
      'sticker',
      'cooling pad',
      'cooler',
    ],
    blockedSubcategories: ['Chargers & Accessories'],
  },
  {
    trigger: /\b(tablets?|ipads?|galaxy\s*tab)\b/i,
    subcategories: ['Tablets'],
    allowIfQueryMatches:
      /\b(case|cover|keyboard|stylus|pen|protector|charger|stand)\b/i,
    excludeTerms: [
      'case',
      'cover',
      'screen protector',
      'stylus',
      'stand',
      'charger',
    ],
    blockedSubcategories: ['Chargers & Accessories'],
  },
  {
    trigger:
      /\b(watches?|smart\s*watches?|smartwatches?|apple\s*watch|galaxy\s*watch|rolex|casio)\b/i,
    subcategories: ['Smartwatches', 'Watches'],
    allowIfQueryMatches: /\b(strap|band|charger|case|protector|box|link)\b/i,
    excludeTerms: [
      'watch strap',
      'strap',
      'watch band',
      'band',
      'charger',
      'screen protector',
    ],
    blockedSubcategories: ['Chargers & Accessories'],
  },
  {
    trigger:
      /\b(sneakers?|trainers?|shoes?|heels?|sandals?|boots?|loafers?|oxfords?|mules?)\b/i,
    subcategories: ['Sneakers', 'Heels', 'Sandals & Slippers', 'Formal Shoes'],
    allowIfQueryMatches:
      /\b(lace|laces|sock|socks|cleaner|insole|polish|brush|tree|rack)\b/i,
    excludeTerms: [
      'shoelace',
      'laces',
      'socks',
      'shoe cleaner',
      'insole',
      'shoe polish',
      'shoe rack',
    ],
  },
  {
    trigger: /\b(tvs?|televisions?|smart\s*tvs?|monitors?)\b/i,
    subcategories: ['TVs & Monitors'],
    allowIfQueryMatches:
      /\b(remote|mount|bracket|stand|cable|box|stick|guard|protector)\b/i,
    excludeTerms: [
      'remote',
      'wall mount',
      'bracket',
      'tv stand',
      'hdmi cable',
      'tv box',
    ],
  },
  {
    trigger: /\b(cameras?|dslrs?|gopros?|drones?)\b/i,
    subcategories: ['Cameras & Drones'],
    allowIfQueryMatches:
      /\b(bag|strap|tripod|cap|battery|charger|card|case|protector)\b/i,
    excludeTerms: ['camera bag', 'strap', 'lens cap', 'screen protector'],
  },
  {
    trigger: /\b(playstation|ps5|ps4|xbox|nintendo\s*switch)\b/i,
    subcategories: ['Gaming'],
    allowIfQueryMatches:
      /\b(skin|sticker|cover|case|stand|cooling|cable|grip|thumb|bag|controller|gamepad)\b/i,
    excludeTerms: [
      'skin',
      'sticker',
      'dust cover',
      'thumb grip',
      'cooling stand',
    ],
  },
];

export type ApparelAudience = 'men' | 'women';

export function detectApparelAudience(text: string): ApparelAudience | null {
  const women =
    /\b(women(?:'s|s)?|womenswear|lad(?:y|ies)|female|for\s+her)\b/i.test(text);
  const men =
    /\b(men(?:'s|s)?|menswear|gentlemen(?:'s)?|male|for\s+him)\b/i.test(text);
  if (women && !men) return 'women';
  if (men && !women) return 'men';
  return null;
}

export function looksLikeWomensProduct(text: string): boolean {
  if (
    /\b(women(?:'s|s)?|womenswear|lad(?:y|ies)|female|blouse|crop\s*tops?|skirts?|bodysuits?|lingerie|bikinis?|maxi\s*dress|midi\s*dress|mini\s*dress|evening\s*dress|sundress|bodycon|stilettos?|high\s*heels?|handbag|clutch)\b/i.test(
      text,
    )
  ) {
    return true;
  }
  return /\bdress(?:es)?\b/i.test(text) && !/\bdress\s*shoes?\b/i.test(text);
}

export function looksLikeMensProduct(text: string): boolean {
  return /\b(men(?:'s|s)?|menswear|gentlemen(?:'s)?|male|boxers?|briefs)\b/i.test(
    text,
  );
}

export function productFitsAudience(
  text: string,
  audience: ApparelAudience,
): boolean {
  const womens = looksLikeWomensProduct(text);
  const mens = looksLikeMensProduct(text);
  if (audience === 'men') return !womens || mens;
  return !mens || womens;
}

function readAttrString(attributes: unknown, key: string): string {
  if (
    attributes &&
    typeof attributes === 'object' &&
    !Array.isArray(attributes)
  ) {
    const val = (attributes as Record<string, unknown>)[key];
    return typeof val === 'string' ? val.trim() : '';
  }
  return '';
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasWordBoundary(haystack: string, needle: string): boolean {
  const clean = needle.trim().toLowerCase();
  if (!clean) return false;
  const escaped = escapeRegExp(clean);
  const re = new RegExp(
    `(?:^|[^a-z0-9])${escaped}(?:e?s)?(?:$|[^a-z0-9])`,
    'i',
  );
  return re.test(haystack);
}

export function singularizeSimple(term: string): string {
  const clean = term.trim().toLowerCase();
  if (clean.length <= 3) return clean;
  if (clean.endsWith('ies') && clean.length > 4) {
    return `${clean.slice(0, -3)}y`;
  }
  if (
    (clean.endsWith('sses') ||
      clean.endsWith('ches') ||
      clean.endsWith('shes') ||
      clean.endsWith('xes') ||
      clean.endsWith('zes')) &&
    clean.length > 4
  ) {
    return clean.slice(0, -2);
  }
  if (clean.endsWith('s') && !clean.endsWith('ss') && !clean.endsWith('us')) {
    return clean.slice(0, -1);
  }
  return clean;
}

export function expandTermVariants(terms: string[]): string[] {
  const out = new Set<string>();
  for (const raw of terms) {
    const clean = (raw || '').trim().toLowerCase();
    if (clean.length < 2) continue;
    out.add(clean);
    const singular = singularizeSimple(clean);
    if (singular.length >= 2) out.add(singular);
    if (!clean.endsWith('s') && clean.length >= 3 && !clean.includes(' ')) {
      out.add(`${clean}s`);
    }
  }
  return Array.from(out);
}

function toTitleCase(value: string): string {
  return value.replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
}

/**
 * Prisma `tags: { hasSome: [...] }` is case-sensitive in PostgreSQL, so we expand
 * lowercase, Title Case, and singular/plural variants to catch tags reliably.
 */
export function buildTagMatchCandidates(terms: string[]): string[] {
  const expanded = expandTermVariants(terms);
  const out = new Set<string>();
  for (const term of expanded) {
    out.add(term);
    out.add(toTitleCase(term));
    if (term.length <= 6) out.add(term.toUpperCase());
  }
  return Array.from(out).slice(0, 60);
}

export function inferCategoryFromSubcategory(
  subcategory: string | null | undefined,
  availableCategories: string[],
): string | null {
  const cleanSub = (subcategory || '').trim().toLowerCase();
  if (!cleanSub || availableCategories.length === 0) return null;

  const entry = CATEGORY_SUBCATEGORIES.find((catEntry) =>
    catEntry.subcategories.some((s) => s.name.toLowerCase() === cleanSub),
  );
  if (!entry) return null;

  const exactBucket = availableCategories.find(
    (c) => c.trim().toLowerCase() === entry.bucket,
  );
  if (exactBucket) return exactBucket;

  const tokenMatch = availableCategories.find((c) => {
    const lower = c.trim().toLowerCase();
    return entry.categoryTokens.some((tok) => lower.includes(tok));
  });
  return tokenMatch || null;
}

function getCategoryBucket(
  categoryName: string | null | undefined,
): string | null {
  const clean = (categoryName || '').trim().toLowerCase();
  if (!clean) return null;
  const exact = CATEGORY_SUBCATEGORIES.find((entry) => entry.bucket === clean);
  if (exact) return exact.bucket;
  const partial = CATEGORY_SUBCATEGORIES.find((entry) =>
    entry.categoryTokens.some((tok) => clean.includes(tok)),
  );
  return partial ? partial.bucket : null;
}

export function inferAccessoryExclusions(
  query: string,
  filters: AiBuyerSearchFilters,
): { terms: string[]; blockedSubcategories: Set<string> } {
  const lowerQuery = query.toLowerCase();
  const combined = `${query} ${(filters.keywords || []).join(' ')} ${(filters.tags || []).join(' ')}`;
  const terms = new Set<string>();
  const blockedSubcategories = new Set<string>();

  for (const ex of filters.exclude_keywords || []) {
    const clean = ex.trim().toLowerCase();
    if (clean.length >= 2 && !hasWordBoundary(lowerQuery, clean)) {
      terms.add(clean);
    }
  }

  for (const rule of ACCESSORY_CONFLICT_RULES) {
    const matchesSub = Boolean(
      filters.subcategory &&
      rule.subcategories?.some(
        (s) => s.toLowerCase() === filters.subcategory?.toLowerCase(),
      ),
    );
    if (!matchesSub && !rule.trigger.test(combined)) continue;
    if (rule.allowIfQueryMatches.test(lowerQuery)) continue;

    for (const ex of rule.excludeTerms) {
      if (!hasWordBoundary(lowerQuery, ex)) {
        terms.add(ex);
      }
    }
    for (const blockedSub of rule.blockedSubcategories || []) {
      blockedSubcategories.add(blockedSub.toLowerCase());
    }
  }

  return { terms: Array.from(terms), blockedSubcategories };
}

function splitCoreAndModifierTerms(terms: string[]): {
  core: string[];
  modifiers: string[];
} {
  const core: string[] = [];
  const modifiers: string[] = [];
  const seenCore = new Set<string>();
  const seenMod = new Set<string>();

  for (const raw of terms) {
    const clean = (raw || '').trim().toLowerCase();
    if (clean.length < 2) continue;
    const words = clean.split(/\s+/).filter(Boolean);
    const allModifiers =
      words.length > 0 && words.every((w) => MODIFIER_WORDS.has(w));
    if (allModifiers) {
      if (!seenMod.has(clean)) {
        seenMod.add(clean);
        modifiers.push(clean);
      }
    } else if (!seenCore.has(clean)) {
      seenCore.add(clean);
      core.push(clean);
    }
  }

  return { core, modifiers };
}

export function messageWantsProducts(
  rawQuery: string,
  availableCategories: string[] = [],
  catalogTags: string[] = [],
): boolean {
  const clean = rawQuery.trim();
  const lower = clean.toLowerCase();
  if (!clean) return false;

  const correction = CORRECTION_RE.test(clean);
  const hasGarment = GARMENT_OR_PRODUCT_RE.test(clean);
  const hasPrice =
    /(?:under|below|less than|above|over|more than|between)\s+(?:gh[s₵¢]?\s*)?\d/i.test(
      lower,
    ) || /\b\d+\s*(?:cedis|ghs|gh₵)\b/i.test(lower);
  const hasCategory = availableCategories.some((cat) =>
    lower.includes(cat.toLowerCase()),
  );
  const hasSubcategory = Boolean(
    matchSubcategoryName(null, null, { title: clean }),
  );
  const hasCatalogTag =
    catalogTags.length > 0 &&
    catalogTags.some(
      (tag) =>
        tag.length >= 3 &&
        !STOP_WORDS.has(tag) &&
        !MODIFIER_WORDS.has(tag) &&
        hasWordBoundary(lower, tag),
    );

  if (correction && !hasGarment && !hasPrice && !hasCatalogTag) return false;
  if (hasPrice || hasCategory || hasSubcategory || hasGarment || hasCatalogTag)
    return true;
  return SHOP_SIGNAL_RE.test(clean);
}

function conversationalPlan(clean: string): AiBuyerSearchPlan {
  const lower = clean.toLowerCase();
  let summary: string;

  if (/\b(thanks|thank\s+you|thx|cheers)\b/i.test(lower)) {
    summary =
      "You're welcome. Whenever you want to keep talking or actually shop, just say it plainly.";
  } else if (/\b(who\s+are\s+you|what\s+can\s+you\s+do)\b/i.test(lower)) {
    summary =
      "I'm Verndly AI. I can chat with you, and I can find in-stock products from verified Ghanaian stores when you tell me what you want, who it's for, and a GH₵ budget.";
  } else if (/\b(bye|goodbye|see\s+ya)\b/i.test(lower)) {
    summary = 'Catch you later. Come back when you want to talk or shop.';
  } else if (
    /\b(how\s+are\s+you|how're\s+you|how\s+you\s+doing|how\s+far|what'?s\s+up|whats\s+up)\b/i.test(
      lower,
    )
  ) {
    summary =
      "I'm doing well, thanks for asking. We can just talk, or I can help you shop — tell me the item and whether it's for men or women if it's clothing.";
  } else if (CORRECTION_RE.test(clean) || /\bwomen/i.test(lower)) {
    summary =
      "You're right to correct that. I won't pass women's wear off as men's, or the other way around. Say the audience and the item again, like men's shirts or women's dresses, and I'll stick to it.";
  } else if (/\b(joke|funny|bored|chat|talk)\b/i.test(lower)) {
    summary =
      "We can talk. I won't turn that into a product search. Ask me something direct, or name a product when you want listings.";
  } else {
    summary = `I hear you. That isn't a request to browse products, so I won't show a random catalog. If you want to keep talking, go ahead — if you want to shop, tell me the item, who it's for, and a budget.`;
  }

  return {
    intent: 'chat',
    summary,
    follow_ups: [
      "Men's shirts in stock",
      "Women's dresses",
      'How does escrow work?',
    ],
    filters: EMPTY_FILTERS(),
  };
}

const EMPTY_FILTERS = (): AiBuyerSearchFilters => ({
  keywords: [],
  category: null,
  subcategory: null,
  brand: null,
  min_price: null,
  max_price: null,
  condition: null,
  sort: 'newest',
  in_stock_only: true,
});

/**
 * Deterministic fallback parser when Verndly AI is unavailable or times out.
 * Handles casual greetings, platform help questions, category + subcategory
 * inference, catalog tags matching, color, price limits, condition, sort,
 * and accessory exclusions cleanly.
 */
export function extractFallbackSearchPlan(
  rawQuery: string,
  availableCategories: string[],
  catalogTags: string[] = [],
): AiBuyerSearchPlan {
  const clean = rawQuery.trim();
  const lower = clean.toLowerCase();

  // 1. Verndly platform / escrow / payment questions
  if (
    PLATFORM_HELP_RE.test(lower) &&
    !/\b(buy|find|show|under\s*\d+)\b/i.test(lower)
  ) {
    if (/\b(sell|open\s+a\s+store)\b/i.test(lower)) {
      return {
        intent: 'chat',
        summary:
          'Selling on Verndly has zero monthly rent! You can set up your storefront in minutes, upload products with AI (photos, website links, or WhatsApp screenshots), and complete quick seller verification to start receiving orders.',
        follow_ups: ['How does escrow work?', 'Best deals right now'],
        filters: EMPTY_FILTERS(),
      };
    }
    return {
      intent: 'chat',
      summary:
        'Every online payment on Verndly (MTN MoMo, Telecel Cash, AirtelTigo Money, or card) stays safely in 3-day Paystack escrow until your order arrives and you inspect it. If anything is off, you can request a return right from your order page!',
      follow_ups: [
        'Best deals right now',
        'Popular phones in stock',
        'How do I sell on Verndly?',
      ],
      filters: EMPTY_FILTERS(),
    };
  }

  // 2. Casual conversation, corrections, and anything that is not a product request
  if (!messageWantsProducts(clean, availableCategories, catalogTags)) {
    return conversationalPlan(clean);
  }

  // 3. Shopping search extraction
  let min_price: number | null = null;
  let max_price: number | null = null;

  const betweenMatch = lower.match(
    /between\s+(?:gh[s₵¢]?\s*)?(\d+(?:\.\d+)?)\s+(?:and|to|-)\s+(?:gh[s₵¢]?\s*)?(\d+(?:\.\d+)?)/i,
  );
  if (betweenMatch) {
    min_price = Math.round(Number(betweenMatch[1]));
    max_price = Math.round(Number(betweenMatch[2]));
  } else {
    const maxMatch = lower.match(
      /(?:under|below|less than|max|up to|<=?)\s*(?:gh[s₵¢]?\s*)?(\d+(?:\.\d+)?)/i,
    );
    if (maxMatch) max_price = Math.round(Number(maxMatch[1]));

    const minMatch = lower.match(
      /(?:above|over|more than|min|at least|>=?)\s*(?:gh[s₵¢]?\s*)?(\d+(?:\.\d+)?)/i,
    );
    if (minMatch) min_price = Math.round(Number(minMatch[1]));
  }

  let condition: 'new' | 'used' | 'refurbished' | null = null;
  if (/\brefurbished\b/.test(lower)) condition = 'refurbished';
  else if (/\b(used|pre-owned|preowned|second[- ]?hand)\b/.test(lower))
    condition = 'used';
  else if (/\bbrand\s+new\b|\bnew\b/.test(lower)) condition = 'new';

  let sort: AiBuyerSearchFilters['sort'] = 'newest';
  if (/\b(cheap|cheapest|affordable|budget|lowest)\b/.test(lower)) {
    sort = 'price_asc';
  } else if (/\b(expensive|luxury|premium|highest)\b/.test(lower)) {
    sort = 'price_desc';
  } else if (/\b(deal|deals|discount|sale|promo)\b/.test(lower)) {
    sort = 'discount_desc';
  } else if (/\b(popular|trending|top)\b/.test(lower)) {
    sort = 'popular';
  }

  const rawTokens = Array.from(
    new Set(
      lower
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 2 && !/^\d+$/.test(w) && !STOP_WORDS.has(w)),
    ),
  );

  const detectedColor = rawTokens.find((t) => COLOR_WORDS.has(t)) || null;
  const { core, modifiers } = splitCoreAndModifierTerms(
    rawTokens.filter((t) => t !== detectedColor),
  );
  const keywords = [...core, ...modifiers].slice(0, 6);

  let matchedCategory =
    availableCategories.find((cat) => lower.includes(cat.toLowerCase())) ||
    null;

  const matchedSubcategory =
    matchSubcategoryName(null, matchedCategory, { title: clean }) || null;

  if (!matchedCategory && matchedSubcategory) {
    matchedCategory = inferCategoryFromSubcategory(
      matchedSubcategory,
      availableCategories,
    );
  }

  const matchedTags = new Set<string>();
  for (const tag of catalogTags) {
    const t = tag.trim().toLowerCase();
    if (t.length >= 2 && hasWordBoundary(lower, t)) {
      matchedTags.add(t);
    }
  }
  for (const kw of core) {
    matchedTags.add(kw);
  }
  const audience = detectApparelAudience(clean);
  if (audience === 'men') matchedTags.add('mens');
  if (audience === 'women') matchedTags.add('womens');
  if (detectedColor) matchedTags.add(detectedColor);

  const tags = Array.from(matchedTags).slice(0, 8);

  const baseFilters: AiBuyerSearchFilters = {
    keywords,
    ...(tags.length > 0 ? { tags } : {}),
    ...(detectedColor ? { color: detectedColor } : {}),
    category: matchedCategory,
    subcategory: matchedSubcategory,
    brand: null,
    min_price,
    max_price,
    condition,
    sort,
    in_stock_only: true,
  };

  const { terms: excludeTerms } = inferAccessoryExclusions(clean, baseFilters);
  const filters: AiBuyerSearchFilters = {
    ...baseFilters,
    ...(excludeTerms.length > 0
      ? { exclude_keywords: excludeTerms.slice(0, 8) }
      : {}),
  };

  const priceSummary =
    min_price !== null && max_price !== null
      ? ` between GH₵ ${min_price} and GH₵ ${max_price}`
      : max_price !== null
        ? ` under GH₵ ${max_price}`
        : min_price !== null
          ? ` from GH₵ ${min_price}`
          : '';

  const label =
    matchedSubcategory || keywords.join(', ') || matchedCategory || clean;
  const followUps: string[] = [];
  if (max_price === null) followUps.push(`Under GH₵ 300`);
  if (!condition) followUps.push('Brand new only');
  if (sort !== 'price_asc') followUps.push('Sort by lowest price');

  return {
    intent: 'shop',
    summary: `Looking for ${label}${priceSummary} across verified stores on Verndly.`,
    follow_ups: followUps.slice(0, 3),
    filters,
  };
}

export function buildBrowseUrl(filters: AiBuyerSearchFilters): string {
  const params = new URLSearchParams();
  if (filters.keywords.length > 0 && !filters.subcategory) {
    params.set('search', filters.keywords[0]);
  }
  if (filters.category) params.set('category', filters.category);
  if (filters.subcategory) params.set('subcategory', filters.subcategory);
  if (filters.brand) params.set('brand', filters.brand);
  if (filters.min_price !== null)
    params.set('min_price', String(filters.min_price));
  if (filters.max_price !== null)
    params.set('max_price', String(filters.max_price));
  if (filters.condition) params.set('condition', filters.condition);
  if (filters.sort && filters.sort !== 'newest')
    params.set('sort', filters.sort);
  if (filters.in_stock_only) params.set('in_stock', 'true');

  const qs = params.toString();
  return qs ? `/products?${qs}` : '/products';
}

export interface BuyerSearchResponse {
  query: string;
  intent: AiBuyerIntent;
  summary: string;
  follow_ups: string[];
  filters: AiBuyerSearchFilters;
  browseUrl: string;
  products: Record<string, unknown>[];
  total: number;
  relaxed: boolean;
  usedAi: boolean;
}

interface CatalogCacheEntry {
  names: string[];
  context: AiBuyerSearchCatalogContext;
  expiresAt: number;
}

const CATEGORY_CACHE_TTL_MS = 5 * 60 * 1000;
const PLAN_CACHE_TTL_MS = 3 * 60 * 1000;
const PLAN_CACHE_MAX = 200;
const AI_SEARCH_BUDGET_MS = 8_500;
const AI_RERANK_BUDGET_MS = 4_200;
const MIN_SPECIFIC_RELEVANCE_SCORE = 18;

@Injectable()
export class BuyerSearchService {
  private readonly logger = new Logger(BuyerSearchService.name);
  private catalogCache: CatalogCacheEntry | null = null;
  private readonly planCache = new Map<
    string,
    { plan: AiBuyerSearchPlan; usedAi: boolean; expiresAt: number }
  >();

  constructor(
    private readonly prisma: PrismaService,
    private readonly geminiService: GeminiService,
  ) {}

  private async getCatalogGroundTruth(): Promise<{
    names: string[];
    context: AiBuyerSearchCatalogContext;
  }> {
    if (this.catalogCache && this.catalogCache.expiresAt > Date.now()) {
      return {
        names: this.catalogCache.names,
        context: this.catalogCache.context,
      };
    }

    const categories = await this.prisma.category.findMany({
      select: { name: true },
      orderBy: { name: 'asc' },
    });
    const baseNames = categories.map((c) => c.name).filter(Boolean);
    const namesSet = new Set<string>(
      baseNames.length > 0 ? baseNames : ['General'],
    );

    const catMap = new Map<
      string,
      { count: number; subcategories: Set<string>; tags: string[] }
    >();
    const ensureCat = (name: string) => {
      const key = name.trim();
      if (!key) return null;
      if (!catMap.has(key)) {
        catMap.set(key, { count: 0, subcategories: new Set(), tags: [] });
      }
      return catMap.get(key)!;
    };
    for (const n of namesSet) ensureCat(n);

    const popularTags: string[] = [];
    const popularBrands: string[] = [];

    // Aggregate live in-stock categories, subcategories, tags, and brands via SQL
    // (fast ~3ms query in Postgres, gracefully skipped when mocked without $queryRaw)
    if (typeof this.prisma.$queryRaw === 'function') {
      try {
        const [catRows, tagRows, brandRows] = await Promise.all([
          this.prisma.$queryRaw<
            Array<{ category: string; subcategory: string; cnt: number }>
          >`
            SELECT p.category,
                   COALESCE(p.attributes->>'subcategory', '') AS subcategory,
                   COUNT(*)::int AS cnt
            FROM products p
            JOIN seller_profiles s ON s.id = p.seller_id
            JOIN users u ON u.id = s.user_id
            WHERE LOWER(p.status) IN ('active', 'published', 'approved')
              AND p.quantity_available > 0
              AND u.is_suspended = false
              AND u.disabled_at IS NULL
              AND u.deletion_scheduled_for IS NULL
            GROUP BY p.category, COALESCE(p.attributes->>'subcategory', '')
            ORDER BY cnt DESC
            LIMIT 120
          `,
          this.prisma.$queryRaw<
            Array<{ category: string; tag: string; cnt: number }>
          >`
            SELECT p.category,
                   LOWER(TRIM(tag)) AS tag,
                   COUNT(*)::int AS cnt
            FROM products p
            JOIN seller_profiles s ON s.id = p.seller_id
            JOIN users u ON u.id = s.user_id,
                 unnest(p.tags) AS tag
            WHERE LOWER(p.status) IN ('active', 'published', 'approved')
              AND p.quantity_available > 0
              AND u.is_suspended = false
              AND u.disabled_at IS NULL
              AND u.deletion_scheduled_for IS NULL
              AND LENGTH(TRIM(tag)) >= 2
            GROUP BY p.category, LOWER(TRIM(tag))
            ORDER BY cnt DESC
            LIMIT 220
          `,
          this.prisma.$queryRaw<Array<{ brand: string; cnt: number }>>`
            SELECT TRIM(p.brand) AS brand,
                   COUNT(*)::int AS cnt
            FROM products p
            JOIN seller_profiles s ON s.id = p.seller_id
            JOIN users u ON u.id = s.user_id
            WHERE LOWER(p.status) IN ('active', 'published', 'approved')
              AND p.quantity_available > 0
              AND u.is_suspended = false
              AND u.disabled_at IS NULL
              AND u.deletion_scheduled_for IS NULL
              AND p.brand IS NOT NULL
              AND LENGTH(TRIM(p.brand)) >= 2
            GROUP BY TRIM(p.brand)
            ORDER BY cnt DESC
            LIMIT 40
          `,
        ]);

        for (const row of catRows || []) {
          const catName = (row.category || '').trim();
          if (!catName) continue;
          namesSet.add(catName);
          const entry = ensureCat(catName);
          if (!entry) continue;
          entry.count += Number(row.cnt) || 0;
          const sub = (row.subcategory || '').trim();
          if (sub) entry.subcategories.add(sub);
        }

        const globalTagCounts = new Map<string, number>();
        for (const row of tagRows || []) {
          const tag = (row.tag || '').trim().toLowerCase();
          if (!tag || tag.length < 2) continue;
          const cnt = Number(row.cnt) || 1;
          globalTagCounts.set(tag, (globalTagCounts.get(tag) || 0) + cnt);
          const catName = (row.category || '').trim();
          const entry = ensureCat(catName);
          if (entry && entry.tags.length < 12 && !entry.tags.includes(tag)) {
            entry.tags.push(tag);
          }
        }

        const sortedGlobalTags = Array.from(globalTagCounts.entries())
          .sort((a, b) => b[1] - a[1])
          .map(([t]) => t)
          .slice(0, 80);
        popularTags.push(...sortedGlobalTags);

        for (const row of brandRows || []) {
          const b = (row.brand || '').trim();
          if (b && !popularBrands.includes(b)) {
            popularBrands.push(b);
          }
        }
      } catch (err) {
        this.logger.warn(
          `Failed to aggregate live catalog tags/categories; falling back to category list: ${(err as Error)?.message}`,
        );
      }
    }

    const resolvedNames = Array.from(namesSet);
    const catalogCategories: AiBuyerSearchCatalogCategory[] = Array.from(
      catMap.entries(),
    )
      .sort((a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0]))
      .map(([name, info]) => ({
        name,
        ...(info.count > 0 ? { count: info.count } : {}),
        ...(info.subcategories.size > 0
          ? { subcategories: Array.from(info.subcategories) }
          : {}),
        ...(info.tags.length > 0 ? { topTags: info.tags } : {}),
      }));

    const context: AiBuyerSearchCatalogContext = {
      categories: catalogCategories,
      popularTags,
      ...(popularBrands.length > 0 ? { popularBrands } : {}),
    };

    this.catalogCache = {
      names: resolvedNames,
      context,
      expiresAt: Date.now() + CATEGORY_CACHE_TTL_MS,
    };

    return { names: resolvedNames, context };
  }

  private getCachedPlan(
    key: string,
  ): { plan: AiBuyerSearchPlan; usedAi: boolean } | null {
    const entry = this.planCache.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.planCache.delete(key);
      return null;
    }
    return { plan: entry.plan, usedAi: entry.usedAi };
  }

  private setCachedPlan(
    key: string,
    plan: AiBuyerSearchPlan,
    usedAi: boolean,
  ): void {
    if (this.planCache.size >= PLAN_CACHE_MAX) {
      const oldestKey = this.planCache.keys().next().value;
      if (oldestKey) this.planCache.delete(oldestKey);
    }
    this.planCache.set(key, {
      plan,
      usedAi,
      expiresAt: Date.now() + PLAN_CACHE_TTL_MS,
    });
  }

  private buildWhereClause(
    filters: AiBuyerSearchFilters,
    opts: {
      includeCategory: boolean;
      includeSubcategory: boolean;
      includeKeywords: boolean;
      includeTags?: boolean;
      includeBrand: boolean;
      includeColor?: boolean;
      audience?: ApparelAudience | null;
      excludeTerms?: string[];
      /** When true, use a single union OR across subcategory, tags, and keywords */
      unionSignals?: boolean;
    },
  ): Prisma.ProductWhereInput {
    const base: Prisma.ProductWhereInput = filters.in_stock_only
      ? { ...PUBLIC_IN_STOCK_PRODUCT_WHERE }
      : { ...PUBLIC_PRODUCT_WHERE };

    const andConditions: Prisma.ProductWhereInput[] = [];

    if (opts.includeCategory && filters.category) {
      andConditions.push({
        OR: [
          { category: { equals: filters.category, mode: 'insensitive' } },
          {
            catalog_category: {
              name: { equals: filters.category, mode: 'insensitive' },
            },
          },
        ],
      });
    }

    if (opts.includeBrand && filters.brand) {
      andConditions.push({
        OR: [
          { brand: { contains: filters.brand, mode: 'insensitive' } },
          { title: { contains: filters.brand, mode: 'insensitive' } },
          {
            tags: {
              hasSome: buildTagMatchCandidates([filters.brand]),
            },
          },
        ],
      });
    }

    if (filters.condition) {
      andConditions.push({
        condition: { equals: filters.condition, mode: 'insensitive' },
      });
    }

    if (filters.min_price !== null || filters.max_price !== null) {
      const priceFilter: Prisma.DecimalFilter = {};
      if (filters.min_price !== null) priceFilter.gte = filters.min_price;
      if (filters.max_price !== null) priceFilter.lte = filters.max_price;
      andConditions.push({ price: priceFilter });
    }

    if (filters.sort === 'discount_desc') {
      andConditions.push({ original_price: { not: null } });
    }

    if (opts.includeColor && filters.color) {
      andConditions.push({
        OR: [
          {
            attributes: {
              path: ['color'],
              string_contains: filters.color,
            },
          },
          { title: { contains: filters.color, mode: 'insensitive' } },
          { tags: { hasSome: buildTagMatchCandidates([filters.color]) } },
        ],
      });
    }

    if (opts.audience === 'men') {
      andConditions.push({
        NOT: {
          OR: [
            'women',
            'ladies',
            'blouse',
            'skirt',
            'lingerie',
            'bikini',
            'heels',
          ].flatMap((needle) => [
            { title: { contains: needle, mode: 'insensitive' as const } },
            { tags: { hasSome: buildTagMatchCandidates([needle]) } },
          ]),
        },
      });
    } else if (opts.audience === 'women') {
      andConditions.push({
        NOT: {
          OR: ["men's", 'menswear', 'boxers'].flatMap((needle) => [
            { title: { contains: needle, mode: 'insensitive' as const } },
            { tags: { hasSome: buildTagMatchCandidates([needle]) } },
          ]),
        },
      });
    }

    if (opts.excludeTerms && opts.excludeTerms.length > 0) {
      const strongExclusions = opts.excludeTerms.slice(0, 10);
      andConditions.push({
        NOT: {
          OR: strongExclusions.flatMap((needle) => [
            { title: { contains: needle, mode: 'insensitive' as const } },
            { tags: { hasSome: buildTagMatchCandidates([needle]) } },
          ]),
        },
      });
    }

    // Build subcategory OR clauses (title, attributes.subcategory, and tags — avoiding broad description noise)
    const subOr: Prisma.ProductWhereInput[] = [];
    if (opts.includeSubcategory && filters.subcategory) {
      const subDef = findSubcategoryDefinition(
        filters.subcategory,
        filters.category,
      );
      subOr.push(
        {
          attributes: {
            path: ['subcategory'],
            string_contains: filters.subcategory,
          },
        },
        { title: { contains: filters.subcategory, mode: 'insensitive' } },
        { tags: { hasSome: buildTagMatchCandidates([filters.subcategory]) } },
      );
      if (subDef) {
        const subTagCandidates = buildTagMatchCandidates(
          subDef.keywords.slice(0, 10),
        );
        if (subTagCandidates.length > 0) {
          subOr.push({ tags: { hasSome: subTagCandidates } });
        }
        for (const kw of subDef.keywords.slice(0, 8)) {
          subOr.push({ title: { contains: kw, mode: 'insensitive' } });
        }
      }
    }

    // Build keyword + tag OR clauses, prioritizing core product nouns over generic modifiers
    const keywordTagOr: Prisma.ProductWhereInput[] = [];
    const { core: coreKeywords, modifiers: modKeywords } =
      splitCoreAndModifierTerms(filters.keywords || []);
    const activeKeywords = coreKeywords.length > 0 ? coreKeywords : modKeywords;

    const { core: coreTags } = splitCoreAndModifierTerms(filters.tags || []);
    const activeTags =
      opts.includeTags !== false
        ? coreTags.length > 0
          ? coreTags
          : filters.tags || []
        : [];

    const combinedSearchTerms = Array.from(
      new Set([...(opts.includeKeywords ? activeKeywords : []), ...activeTags]),
    );

    if (combinedSearchTerms.length > 0) {
      const tagVariants = buildTagMatchCandidates(combinedSearchTerms);
      if (tagVariants.length > 0) {
        keywordTagOr.push({ tags: { hasSome: tagVariants } });
      }
      for (const term of expandTermVariants(combinedSearchTerms).slice(0, 12)) {
        keywordTagOr.push(
          { title: { contains: term, mode: 'insensitive' } },
          { brand: { contains: term, mode: 'insensitive' } },
          { category: { contains: term, mode: 'insensitive' } },
        );
        if (term.length >= 4 && !MODIFIER_WORDS.has(term)) {
          keywordTagOr.push({
            description: { contains: term, mode: 'insensitive' },
          });
        }
      }
    }

    if (opts.unionSignals) {
      const combined = [...subOr, ...keywordTagOr];
      if (combined.length > 0) {
        andConditions.push({ OR: combined });
      }
    } else {
      if (subOr.length > 0) {
        andConditions.push({ OR: subOr });
      }
      if (keywordTagOr.length > 0) {
        andConditions.push({ OR: keywordTagOr });
      }
    }

    return andConditions.length > 0 ? { ...base, AND: andConditions } : base;
  }

  private buildOrderBy(
    sort: AiBuyerSearchFilters['sort'],
  ): Prisma.ProductOrderByWithRelationInput[] {
    switch (sort) {
      case 'price_asc':
        return [{ price: 'asc' }, { created_at: 'desc' }];
      case 'price_desc':
        return [{ price: 'desc' }, { created_at: 'desc' }];
      case 'popular':
        return [{ views_count: 'desc' }, { created_at: 'desc' }];
      case 'discount_desc':
        return [{ is_featured: 'desc' }, { created_at: 'desc' }];
      case 'newest':
      default:
        return [{ is_featured: 'desc' }, { created_at: 'desc' }];
    }
  }

  private async runProductQuery(
    where: Prisma.ProductWhereInput,
    orderBy: Prisma.ProductOrderByWithRelationInput[],
    limit: number,
  ) {
    return this.prisma.product.findMany({
      where,
      orderBy,
      take: limit,
      select: {
        id: true,
        title: true,
        description: true,
        price: true,
        original_price: true,
        currency: true,
        condition: true,
        quantity_available: true,
        status: true,
        is_featured: true,
        views_count: true,
        category: true,
        brand: true,
        attributes: true,
        image_urls: true,
        video_url: true,
        tags: true,
        created_at: true,
        seller: {
          select: {
            store_name: true,
            logo_url: true,
            store_link: true,
          },
        },
      },
    });
  }

  /**
   * Multi-signal deterministic relevance scorer & hard relevance gate.
   * Uses product tags, category, subcategory, title, brand, color, and exclusions
   * to drop irrelevant matches BEFORE applying explicit price/popularity sorts.
   */
  scoreAndFilterCandidates(
    products: any[],
    filters: AiBuyerSearchFilters,
    opts: {
      query: string;
      audience: ApparelAudience | null;
      excludeTerms: string[];
      blockedSubcategories: Set<string>;
      relaxed?: boolean;
    },
  ): Array<{ product: any; score: number }> {
    if (products.length === 0) return [];

    const subNeedle = (filters.subcategory || '').trim().toLowerCase();
    const subDef = filters.subcategory
      ? findSubcategoryDefinition(filters.subcategory, filters.category)
      : null;
    const catNeedle = (filters.category || '').trim().toLowerCase();
    const targetBucket = getCategoryBucket(filters.category);
    const brandNeedle = (filters.brand || '').trim().toLowerCase();
    const colorNeedle = (filters.color || '').trim().toLowerCase();

    const { core: coreKeywords, modifiers: modKeywords } =
      splitCoreAndModifierTerms(filters.keywords || []);
    const { core: coreTags, modifiers: modTags } = splitCoreAndModifierTerms(
      filters.tags || [],
    );

    const coreTerms = Array.from(new Set([...coreKeywords, ...coreTags]));
    const targetTags = Array.from(
      new Set(
        (filters.tags || []).map((t) => t.trim().toLowerCase()).filter(Boolean),
      ),
    );
    const modifierTerms = Array.from(new Set([...modKeywords, ...modTags]));

    const hasSpecificIntent =
      coreTerms.length > 0 ||
      targetTags.length > 0 ||
      Boolean(subNeedle) ||
      Boolean(brandNeedle);

    const scored: Array<{ product: any; score: number }> = [];

    for (const p of products) {
      const title = String(p.title || '').toLowerCase();
      const desc = String(p.description || '').toLowerCase();
      const brand = String(p.brand || '').toLowerCase();
      const category = String(p.category || '').toLowerCase();
      const tags: string[] = Array.isArray(p.tags)
        ? p.tags
            .filter((t: unknown): t is string => typeof t === 'string')
            .map((t: string) => t.trim().toLowerCase())
            .filter(Boolean)
        : [];
      const tagsJoined = tags.join(' ');
      const pSub = readAttrString(p.attributes, 'subcategory').toLowerCase();
      const pColor = readAttrString(p.attributes, 'color').toLowerCase();

      // 1. Hard audience filter
      if (opts.audience) {
        const audienceText = `${title} ${desc} ${tagsJoined} ${pSub}`;
        if (!productFitsAudience(audienceText, opts.audience)) {
          continue;
        }
      }

      // 2. Hard accessory / wrong product-type exclusion filter
      //    Strip bundle phrases like "with free case" so genuine bundles aren't excluded.
      if (pSub && opts.blockedSubcategories.has(pSub)) {
        continue;
      }
      const titleForExclusion = title.replace(BUNDLE_BONUS_RE, ' ');
      const hitsExclusion = opts.excludeTerms.some(
        (ex) =>
          hasWordBoundary(titleForExclusion, ex) ||
          tags.some((t) => t === ex || hasWordBoundary(t, ex)),
      );
      if (hitsExclusion) {
        continue;
      }

      let score = 0;
      let matchedCoreCount = 0;
      let matchedTagCount = 0;
      let matchedTitleOrTag = false;
      let matchedSubcategory = false;
      let matchedCategory = false;
      let matchedBrand = false;

      // 3. Core product noun matching (title > tags > brand > category/sub > description)
      for (const term of coreTerms) {
        const variants = expandTermVariants([term]);
        let termMatched = false;

        if (variants.some((v) => hasWordBoundary(title, v))) {
          score += 42;
          matchedTitleOrTag = true;
          termMatched = true;
        } else if (variants.some((v) => title.includes(v))) {
          score += 26;
          matchedTitleOrTag = true;
          termMatched = true;
        }

        if (tags.some((t) => variants.includes(t))) {
          score += 36;
          matchedTitleOrTag = true;
          matchedTagCount++;
          termMatched = true;
        } else if (
          tags.some((t) => variants.some((v) => hasWordBoundary(t, v)))
        ) {
          score += 24;
          matchedTitleOrTag = true;
          matchedTagCount++;
          termMatched = true;
        }

        if (brand && variants.some((v) => hasWordBoundary(brand, v))) {
          score += 22;
          matchedTitleOrTag = true;
          termMatched = true;
        }

        if (
          !termMatched &&
          variants.some(
            (v) => hasWordBoundary(pSub, v) || hasWordBoundary(category, v),
          )
        ) {
          score += 14;
          termMatched = true;
        }

        if (!termMatched && variants.some((v) => hasWordBoundary(desc, v))) {
          score += 8;
        }

        if (termMatched) matchedCoreCount++;
      }

      // 4. Explicit tag matching (product.tags assisted suggestion)
      for (const targetTag of targetTags) {
        if (coreTerms.includes(targetTag)) continue; // already scored above
        const variants = expandTermVariants([targetTag]);
        if (tags.some((t) => variants.includes(t))) {
          score += 28;
          matchedTagCount++;
          matchedTitleOrTag = true;
        } else if (
          tags.some((t) => variants.some((v) => hasWordBoundary(t, v)))
        ) {
          score += 18;
          matchedTagCount++;
          matchedTitleOrTag = true;
        } else if (variants.some((v) => hasWordBoundary(title, v))) {
          score += 14;
        }
      }

      // Multi-term coverage boost
      if (coreTerms.length > 1 && matchedCoreCount > 0) {
        score += Math.round((matchedCoreCount / coreTerms.length) * 20);
      }

      // 5. Subcategory alignment & conflict detection
      const inferredProductSub =
        pSub ||
        (
          matchSubcategoryName(null, p.category, {
            title: p.title,
            tags: p.tags,
          }) || ''
        ).toLowerCase();

      if (subNeedle) {
        if (pSub && (pSub === subNeedle || pSub.includes(subNeedle))) {
          score += 48;
          matchedSubcategory = true;
        } else if (
          inferredProductSub &&
          (inferredProductSub === subNeedle ||
            inferredProductSub.includes(subNeedle))
        ) {
          score += 36;
          matchedSubcategory = true;
        } else if (
          subDef &&
          subDef.patterns.some((pat) => pat.test(title) || pat.test(tagsJoined))
        ) {
          score += 30;
          matchedSubcategory = true;
        } else if (
          inferredProductSub &&
          inferredProductSub !== subNeedle &&
          !matchedTitleOrTag
        ) {
          // Product clearly belongs to a different subcategory (e.g. Sandals when Sneakers requested)
          score -= 40;
        }
      }

      // 6. Category alignment & cross-bucket conflict penalty
      if (catNeedle) {
        if (
          category === catNeedle ||
          category.includes(catNeedle) ||
          catNeedle.includes(category)
        ) {
          score += 22;
          matchedCategory = true;
        } else {
          const productBucket = getCategoryBucket(p.category);
          if (
            targetBucket &&
            productBucket &&
            targetBucket !== productBucket &&
            !matchedSubcategory
          ) {
            // Different top-level domain (e.g. Fashion item when Electronics requested)
            score -= matchedTitleOrTag ? 18 : 48;
          }
        }
      }

      // 7. Brand alignment
      if (brandNeedle) {
        if (
          hasWordBoundary(brand, brandNeedle) ||
          hasWordBoundary(title, brandNeedle) ||
          tags.some((t) => hasWordBoundary(t, brandNeedle))
        ) {
          score += 35;
          matchedBrand = true;
        } else {
          score -= 28;
        }
      }

      // 8. Color & modifier alignment
      if (colorNeedle) {
        if (
          hasWordBoundary(pColor, colorNeedle) ||
          hasWordBoundary(title, colorNeedle) ||
          tags.some((t) => hasWordBoundary(t, colorNeedle))
        ) {
          score += 20;
        } else {
          const hasConflictingColor = Array.from(COLOR_WORDS).some(
            (c) =>
              c !== colorNeedle &&
              (hasWordBoundary(pColor, c) || hasWordBoundary(title, c)),
          );
          if (hasConflictingColor) score -= 14;
        }
      }

      for (const mod of modifierTerms) {
        if (
          hasWordBoundary(title, mod) ||
          tags.some((t) => hasWordBoundary(t, mod))
        ) {
          score += 6;
        }
      }

      // 9. Minimum relevance gate for specific searches
      if (hasSpecificIntent) {
        if (
          coreTerms.length > 0 &&
          matchedCoreCount === 0 &&
          matchedTagCount === 0 &&
          !matchedSubcategory
        ) {
          // Only matched a modifier, price, or accidental description word — reject!
          continue;
        }
        if (brandNeedle && !matchedBrand && !opts.relaxed) {
          continue;
        }
        if (score < MIN_SPECIFIC_RELEVANCE_SCORE) {
          continue;
        }
      } else if (catNeedle && !matchedCategory && score <= 0) {
        continue;
      }

      // 10. Small quality tie-breaker (never overrides relevance)
      if (p.is_featured) score += 5;
      score += Math.min(6, Math.log10((Number(p.views_count) || 0) + 1) * 2);

      scored.push({ product: p, score });
    }

    // Apply requested sort AFTER filtering out irrelevant candidates
    if (filters.sort === 'price_asc') {
      return scored.sort(
        (a, b) => Number(a.product.price) - Number(b.product.price),
      );
    }
    if (filters.sort === 'price_desc') {
      return scored.sort(
        (a, b) => Number(b.product.price) - Number(a.product.price),
      );
    }
    if (filters.sort === 'popular') {
      return scored.sort(
        (a, b) =>
          b.score - a.score ||
          (Number(b.product.views_count) || 0) -
            (Number(a.product.views_count) || 0),
      );
    }

    return scored.sort((a, b) => b.score - a.score);
  }

  private buildZeroResultsReply(
    query: string,
    filters: AiBuyerSearchFilters,
    catalogContext: AiBuyerSearchCatalogContext,
  ): { summary: string; follow_ups: string[] } {
    const labelParts: string[] = [];
    if (filters.color) labelParts.push(filters.color);
    if (filters.brand) labelParts.push(filters.brand);
    if (filters.keywords.length > 0) {
      labelParts.push(filters.keywords.slice(0, 2).join(' '));
    } else if (filters.subcategory) {
      labelParts.push(filters.subcategory);
    } else if (filters.category) {
      labelParts.push(filters.category);
    }
    const subject = labelParts.join(' ').trim() || query;
    const priceNote =
      filters.max_price !== null
        ? ` under GH₵ ${filters.max_price}`
        : filters.min_price !== null
          ? ` from GH₵ ${filters.min_price}`
          : '';

    const activeCategories = catalogContext.categories
      .filter((c) => (c.count || 0) > 0)
      .slice(0, 3)
      .map((c) => c.name);

    const followUps: string[] = [];
    if (filters.max_price !== null) {
      followUps.push(
        `${filters.subcategory || filters.keywords[0] || filters.category || 'Items'} under GH₵ ${Math.round(filters.max_price * 1.5)}`,
      );
    }
    if (filters.color) {
      followUps.push(
        `${filters.subcategory || filters.keywords[0] || 'Options'} in any color`,
      );
    }
    if (filters.category) {
      followUps.push(`Browse all ${filters.category}`);
    }
    for (const cat of activeCategories) {
      if (followUps.length < 3 && !followUps.some((f) => f.includes(cat))) {
        followUps.push(`Show ${cat} in stock`);
      }
    }
    if (followUps.length === 0) {
      followUps.push('Best deals right now', 'Popular items in stock');
    }

    return {
      summary: `I couldn't find an exact in-stock match for "${subject}"${priceNote} right now, so I left unrelated listings out. Try broadening the budget, brand, or category and I'll check again.`,
      follow_ups: followUps.slice(0, 3).map((f) => f.slice(0, 42)),
    };
  }

  async search(
    rawQuery: string,
    rawLimit = 12,
    history: AiConversationTurn[] = [],
  ): Promise<BuyerSearchResponse> {
    const query = (rawQuery || '').trim();
    if (query.length < 2) {
      throw new BadRequestException(
        'Enter at least 2 characters to chat with Verndly AI.',
      );
    }

    const limit = Math.min(Math.max(1, Math.trunc(Number(rawLimit) || 12)), 24);
    const { names: categories, context: catalogContext } =
      await this.getCatalogGroundTruth();
    const hasHistory = Array.isArray(history) && history.length > 0;
    const cacheKey = hasHistory ? '' : query.toLowerCase().replace(/\s+/g, ' ');

    let plan: AiBuyerSearchPlan;
    let usedAi = true;

    const cached = cacheKey ? this.getCachedPlan(cacheKey) : null;
    if (cached) {
      plan = cached.plan;
      usedAi = cached.usedAi;
    } else if (this.geminiService.isConfigured()) {
      let budgetTimer: NodeJS.Timeout | undefined;
      try {
        plan = await Promise.race([
          this.geminiService.parseBuyerSearchQuery(
            query,
            categories,
            history,
            catalogContext,
          ),
          new Promise<never>((_, reject) => {
            budgetTimer = setTimeout(
              () => reject(new Error('AI_SEARCH_BUDGET_EXCEEDED')),
              AI_SEARCH_BUDGET_MS,
            );
          }),
        ]);
        if (cacheKey) this.setCachedPlan(cacheKey, plan, true);
      } catch (err) {
        this.logger.warn(
          `Verndly AI buyer search fell back to deterministic parser: ${(err as Error)?.message}`,
        );
        usedAi = false;
        plan = extractFallbackSearchPlan(
          query,
          categories,
          catalogContext.popularTags,
        );
      } finally {
        if (budgetTimer) clearTimeout(budgetTimer);
      }
    } else {
      usedAi = false;
      plan = extractFallbackSearchPlan(
        query,
        categories,
        catalogContext.popularTags,
      );
    }

    // Clone filters so cached plan objects are never mutated across requests
    plan = {
      ...plan,
      filters: {
        ...plan.filters,
        keywords: [...(plan.filters.keywords || [])],
        ...(plan.filters.tags ? { tags: [...plan.filters.tags] } : {}),
        ...(plan.filters.exclude_keywords
          ? { exclude_keywords: [...plan.filters.exclude_keywords] }
          : {}),
      },
    };

    const genericCatalogReply =
      !plan.summary ||
      /pulling the best|here are the best verndly picks|searching verndly/i.test(
        plan.summary,
      );
    const wantsProducts =
      messageWantsProducts(query, categories, catalogContext.popularTags) ||
      (hasHistory &&
        usedAi &&
        plan.intent === 'shop' &&
        (plan.filters.keywords.length > 0 ||
          Boolean(plan.filters.subcategory) ||
          Boolean(plan.filters.category)) &&
        !CORRECTION_RE.test(query));

    if (!wantsProducts) {
      const conversational = conversationalPlan(query);
      const modelAnswered =
        usedAi && Boolean(plan.summary) && !genericCatalogReply;
      if (!(modelAnswered && plan.intent === 'hybrid')) {
        plan = modelAnswered
          ? {
              ...plan,
              intent: 'chat',
              filters: EMPTY_FILTERS(),
              follow_ups: plan.follow_ups?.length
                ? plan.follow_ups
                : conversational.follow_ups,
            }
          : conversational;
      }
    } else {
      const audience = detectApparelAudience(query);
      if (audience === 'men' && /women/i.test(plan.filters.subcategory || '')) {
        plan.filters.subcategory = "Men's Clothing";
      } else if (
        audience === 'women' &&
        plan.filters.subcategory &&
        /men'?s/i.test(plan.filters.subcategory) &&
        !/women/i.test(plan.filters.subcategory)
      ) {
        plan.filters.subcategory = "Women's Clothing";
      }
      if (
        audience === 'men' &&
        /\bwomen/i.test(plan.summary) &&
        !/\bwomen/i.test(query)
      ) {
        plan.summary =
          "These are men's picks only. I left women's wear out of the results.";
      } else if (
        audience === 'women' &&
        /\bmen'?s\b/i.test(plan.summary) &&
        !/\bmen\b/i.test(query)
      ) {
        plan.summary =
          "These are women's picks only. I left men's wear out of the results.";
      }
    }

    const intent: AiBuyerIntent = plan.intent || 'shop';

    // Pure casual chat / platform help — return warm response without bogus product search
    if (intent === 'chat') {
      return {
        query,
        intent: 'chat',
        summary: plan.summary,
        follow_ups: plan.follow_ups || [],
        filters: plan.filters,
        browseUrl: '/products',
        products: [],
        total: 0,
        relaxed: false,
        usedAi,
      };
    }

    // Enrich subcategory & category deterministically using taxonomy + tags
    if (!plan.filters.subcategory) {
      const inferredSub = matchSubcategoryName(null, plan.filters.category, {
        title: `${query} ${plan.filters.keywords.join(' ')}`,
        tags: plan.filters.tags,
      });
      if (inferredSub) {
        plan.filters.subcategory = inferredSub;
      }
    }
    if (!plan.filters.category && plan.filters.subcategory) {
      const inferredCat = inferCategoryFromSubcategory(
        plan.filters.subcategory,
        categories,
      );
      if (inferredCat) {
        plan.filters.category = inferredCat;
      }
    }

    // Enrich tags from live catalog tags when query tokens directly match active catalog tags
    if (catalogContext.popularTags.length > 0) {
      const lowerQuery = query.toLowerCase();
      const existingTags = new Set(plan.filters.tags || []);
      for (const liveTag of catalogContext.popularTags) {
        if (
          liveTag.length >= 3 &&
          !STOP_WORDS.has(liveTag) &&
          hasWordBoundary(lowerQuery, liveTag)
        ) {
          existingTags.add(liveTag);
          if (existingTags.size >= 8) break;
        }
      }
      if (existingTags.size > 0) {
        plan.filters.tags = Array.from(existingTags);
      }
    }

    const orderBy = this.buildOrderBy(plan.filters.sort);
    const candidateLimit = Math.min(48, Math.max(limit * 3, 24));
    const audience = detectApparelAudience(
      `${query} ${plan.filters.subcategory || ''}`,
    );
    const { terms: excludeTerms, blockedSubcategories } =
      inferAccessoryExclusions(query, plan.filters);

    const { core: coreKeywords } = splitCoreAndModifierTerms(
      plan.filters.keywords || [],
    );
    const { core: coreTags } = splitCoreAndModifierTerms(
      plan.filters.tags || [],
    );
    const hasSpecificIntent =
      coreKeywords.length > 0 ||
      coreTags.length > 0 ||
      Boolean(plan.filters.subcategory) ||
      Boolean(plan.filters.brand);

    const narrowTerms = [...coreKeywords, ...coreTags].filter(
      (t) =>
        !BROAD_CATEGORY_WORDS.has(t) &&
        t !== (plan.filters.category || '').toLowerCase() &&
        t !== (plan.filters.subcategory || '').toLowerCase(),
    );
    const hasNarrowItemTerms = narrowTerms.length > 0;

    // 1. Strict pass (category + subcategory + tags/keywords + brand + color + price + condition + exclusions)
    let relaxed = false;
    let rawProducts = await this.runProductQuery(
      this.buildWhereClause(plan.filters, {
        includeCategory: Boolean(plan.filters.category),
        includeSubcategory: Boolean(plan.filters.subcategory),
        includeKeywords: hasNarrowItemTerms,
        includeTags: hasNarrowItemTerms,
        includeBrand: Boolean(plan.filters.brand),
        includeColor: Boolean(plan.filters.color),
        audience,
        excludeTerms,
      }),
      orderBy,
      candidateLimit,
    );

    let scored = this.scoreAndFilterCandidates(rawProducts, plan.filters, {
      query,
      audience,
      excludeTerms,
      blockedSubcategories,
      relaxed: false,
    });

    // 2. Relaxation pass 1: drop category & color restrictions (catches miscategorized sellers!)
    let ranPass2 = false;
    if (
      scored.length === 0 &&
      (plan.filters.category || plan.filters.color) &&
      (plan.filters.subcategory ||
        plan.filters.keywords.length > 0 ||
        (plan.filters.tags?.length ?? 0) > 0)
    ) {
      ranPass2 = true;
      rawProducts = await this.runProductQuery(
        this.buildWhereClause(plan.filters, {
          includeCategory: false,
          includeSubcategory: Boolean(plan.filters.subcategory),
          includeKeywords: plan.filters.keywords.length > 0,
          includeTags: (plan.filters.tags?.length ?? 0) > 0,
          includeBrand: Boolean(plan.filters.brand),
          includeColor: false,
          audience,
          excludeTerms,
          unionSignals: true,
        }),
        orderBy,
        candidateLimit,
      );
      scored = this.scoreAndFilterCandidates(rawProducts, plan.filters, {
        query,
        audience,
        excludeTerms,
        blockedSubcategories,
        relaxed: true,
      });
      if (scored.length > 0) relaxed = true;
    }

    // 3. Relaxation pass 2: drop brand/subcategory across all categories
    //    (skip when Pass 2 already queried the full union without a brand filter)
    if (
      scored.length === 0 &&
      (plan.filters.keywords.length > 0 ||
        (plan.filters.tags?.length ?? 0) > 0) &&
      (Boolean(plan.filters.brand) ||
        (!ranPass2 && Boolean(plan.filters.subcategory)))
    ) {
      rawProducts = await this.runProductQuery(
        this.buildWhereClause(plan.filters, {
          includeCategory: false,
          includeSubcategory: false,
          includeKeywords: plan.filters.keywords.length > 0,
          includeTags: (plan.filters.tags?.length ?? 0) > 0,
          includeBrand: false,
          includeColor: false,
          audience,
          excludeTerms,
          unionSignals: true,
        }),
        orderBy,
        candidateLimit,
      );
      scored = this.scoreAndFilterCandidates(rawProducts, plan.filters, {
        query,
        audience,
        excludeTerms,
        blockedSubcategories,
        relaxed: true,
      });
      if (scored.length > 0) relaxed = true;
    }

    // 4. Broad browse fallback ONLY when shopper did NOT ask for a specific product
    //    (e.g. "electronics under 500" or "best fashion deals"). Never dump random items
    //    when a specific item like "red leather boots" or "iPhone 15" has 0 matches!
    if (
      scored.length === 0 &&
      !hasSpecificIntent &&
      (plan.filters.category ||
        plan.filters.max_price !== null ||
        plan.filters.min_price !== null)
    ) {
      rawProducts = await this.runProductQuery(
        this.buildWhereClause(plan.filters, {
          includeCategory: Boolean(plan.filters.category),
          includeSubcategory: false,
          includeKeywords: false,
          includeTags: false,
          includeBrand: false,
          includeColor: false,
          audience,
          excludeTerms,
        }),
        orderBy,
        candidateLimit,
      );
      scored = this.scoreAndFilterCandidates(rawProducts, plan.filters, {
        query,
        audience,
        excludeTerms,
        blockedSubcategories,
        relaxed: true,
      });
      if (scored.length > 0) relaxed = true;
    }

    // Check if raw items existed but were all filtered out strictly due to gender audience mismatch
    if (scored.length === 0 && audience && rawProducts.length > 0) {
      const anyFitsAudience = rawProducts.some((product) => {
        const tags = Array.isArray(product.tags) ? product.tags.join(' ') : '';
        const sub = readAttrString(product.attributes, 'subcategory');
        return productFitsAudience(
          `${product.title || ''} ${product.description || ''} ${tags} ${sub}`,
          audience,
        );
      });
      if (!anyFitsAudience) {
        return {
          query,
          intent,
          summary:
            audience === 'men'
              ? "I found listings, but they are women's wear, so I won't show them as men's. Name a men's style or brand and I'll search that."
              : "I found listings, but they are men's wear, so I won't show them as women's. Name a women's style or brand and I'll search that.",
          follow_ups:
            audience === 'men'
              ? ["Men's polos", "Men's jeans", "Men's sneakers"]
              : ["Women's dresses", "Women's blouses", "Women's heels"],
          filters: plan.filters,
          browseUrl: buildBrowseUrl(plan.filters),
          products: [],
          total: 0,
          relaxed,
          usedAi,
        };
      }
    }

    let finalProducts = scored.map((entry) => entry.product);
    let finalSummary = plan.summary;
    let finalFollowUps = plan.follow_ups || [];

    // 5. Stage-2 AI relevance judge & grounded summary (when configured & candidates found)
    if (
      finalProducts.length > 0 &&
      this.geminiService.isConfigured() &&
      typeof this.geminiService.rerankBuyerSearchResults === 'function'
    ) {
      const rerankPool = finalProducts.slice(
        0,
        Math.min(20, Math.max(limit * 2, 12)),
      );
      const candidatePayloads: AiBuyerSearchCandidate[] = rerankPool.map(
        (p) => ({
          id: String(p.id),
          title: String(p.title || ''),
          category: String(p.category || ''),
          subcategory: readAttrString(p.attributes, 'subcategory') || null,
          brand: typeof p.brand === 'string' ? p.brand : null,
          tags: Array.isArray(p.tags)
            ? p.tags.filter((t: unknown): t is string => typeof t === 'string')
            : [],
          color: readAttrString(p.attributes, 'color') || null,
          condition: typeof p.condition === 'string' ? p.condition : null,
          price: Number(p.price) || 0,
          description:
            typeof p.description === 'string'
              ? p.description.slice(0, 120)
              : null,
        }),
      );

      let rerankTimer: NodeJS.Timeout | undefined;
      try {
        const reranked = await Promise.race([
          this.geminiService.rerankBuyerSearchResults({
            query,
            history,
            filters: plan.filters,
            candidates: candidatePayloads,
            limit,
            catalogContext,
          }),
          new Promise<never>((_, reject) => {
            rerankTimer = setTimeout(
              () => reject(new Error('AI_RERANK_BUDGET_EXCEEDED')),
              AI_RERANK_BUDGET_MS,
            );
          }),
        ]);

        const byId = new Map(rerankPool.map((p) => [String(p.id), p]));
        const selected = reranked.selected_ids
          .map((id) => byId.get(id))
          .filter(Boolean);

        // Preserve explicit price sorting even after AI selection
        if (plan.filters.sort === 'price_asc') {
          selected.sort((a, b) => Number(a.price) - Number(b.price));
        } else if (plan.filters.sort === 'price_desc') {
          selected.sort((a, b) => Number(b.price) - Number(a.price));
        }

        finalProducts = selected;
        if (reranked.summary) {
          finalSummary = reranked.summary;
        }
        if (reranked.follow_ups.length > 0) {
          finalFollowUps = reranked.follow_ups;
        }
      } catch (err) {
        this.logger.warn(
          `Verndly AI stage-2 rerank skipped (using deterministic relevance ranking): ${(err as Error)?.message}`,
        );
      } finally {
        if (rerankTimer) clearTimeout(rerankTimer);
      }
    }

    // 6. Grounded zero-result messaging (never claim we found matches when products is empty)
    if (finalProducts.length === 0) {
      const zeroReply = this.buildZeroResultsReply(
        query,
        plan.filters,
        catalogContext,
      );
      if (
        !finalSummary ||
        /here are|pulling|looking for|found/i.test(finalSummary)
      ) {
        finalSummary = zeroReply.summary;
      }
      if (finalFollowUps.length === 0) {
        finalFollowUps = zeroReply.follow_ups;
      }
    }

    const sliced = finalProducts.slice(0, limit);
    const withSlugs = attachProductSlugs(
      sliced as unknown as Array<{ id: string; title?: string | null }>,
    );

    return {
      query,
      intent,
      summary: finalSummary,
      follow_ups: finalFollowUps,
      filters: plan.filters,
      browseUrl: buildBrowseUrl(plan.filters),
      products: withSlugs as unknown as Record<string, unknown>[],
      total: withSlugs.length,
      relaxed,
      usedAi,
    };
  }
}
