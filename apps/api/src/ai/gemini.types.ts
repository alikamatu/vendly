import type { StructuredProductAttributes } from '../product/category-taxonomy';

export type AiProductCondition = 'new' | 'used' | 'refurbished';
export type AiConfidence = 'high' | 'medium' | 'low';

export interface AiProductGroupDraft {
  photo_indices: number[];
  title: string;
  description: string;
  category: string;
  subcategory?: string;
  condition: AiProductCondition;
  brand: string;
  tags: string[];
  attributes?: StructuredProductAttributes;
  suggested_price_ghs: number | null;
  confidence: AiConfidence;
}

export interface AiBulkPhotoAnalysisResult {
  products: AiProductGroupDraft[];
  model: string;
  totalPhotos: number;
}

export interface AiSingleProductDraft {
  title: string;
  description: string;
  category: string;
  subcategory?: string;
  condition: AiProductCondition;
  brand: string;
  tags: string[];
  attributes?: StructuredProductAttributes;
  suggested_price_ghs: number | null;
  confidence: AiConfidence;
}

export interface AiSinglePhotoAnalysisResult {
  product: AiSingleProductDraft;
  model: string;
}

export interface AiStatusResult {
  configured: boolean;
  provider: 'gemini';
  model: string;
}

export interface AiWhatsAppCatalogItem {
  title: string;
  description: string;
  price: number | null;
  original_price: number | null;
  currency: string;
  category: string;
  subcategory?: string;
  condition: AiProductCondition;
  brand: string;
  tags: string[];
  attributes?: StructuredProductAttributes;
  in_stock: boolean;
  source_screenshot_index: number;
  /** Normalized [ymin, xmin, ymax, xmax] (0..1000) bounding box of the product photo inside the screenshot */
  image_box_2d?: [number, number, number, number] | null;
}

export interface AiWhatsAppScreenshotsResult {
  products: AiWhatsAppCatalogItem[];
  model: string;
  totalScreenshots: number;
}

export type AiBuyerSearchSort =
  | 'newest'
  | 'price_asc'
  | 'price_desc'
  | 'popular'
  | 'discount_desc';

export type AiBuyerIntent = 'shop' | 'chat' | 'hybrid';

export interface AiConversationTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface AiBuyerSearchFilters {
  keywords: string[];
  tags?: string[];
  exclude_keywords?: string[];
  color?: string | null;
  category: string | null;
  subcategory?: string | null;
  brand?: string | null;
  min_price: number | null;
  max_price: number | null;
  condition: AiProductCondition | null;
  sort: AiBuyerSearchSort;
  in_stock_only: boolean;
}

export interface AiBuyerSearchCatalogCategory {
  name: string;
  count?: number;
  subcategories?: string[];
  topTags?: string[];
}

export interface AiBuyerSearchCatalogContext {
  categories: AiBuyerSearchCatalogCategory[];
  popularTags: string[];
  popularBrands?: string[];
}

export interface AiBuyerSearchCandidate {
  id: string;
  title: string;
  category: string;
  subcategory?: string | null;
  brand?: string | null;
  tags: string[];
  color?: string | null;
  condition?: string | null;
  price: number;
  description?: string | null;
}

export interface AiBuyerSearchRerankResult {
  selected_ids: string[];
  summary: string;
  follow_ups: string[];
}

export interface AiBuyerSearchPlan {
  intent?: AiBuyerIntent;
  summary: string;
  follow_ups?: string[];
  filters: AiBuyerSearchFilters;
}

export interface AiPolishListingInput {
  title: string;
  description?: string;
  category?: string;
  condition?: string;
  brand?: string;
  tags?: string[];
  price?: string | number;
}

export interface AiPolishListingResult {
  title: string;
  description: string;
  category: string;
  tags: string[];
  improvements: string[];
  model: string;
}

export type AiCardCopyTone = 'minimal' | 'luxury' | 'hype';

export interface AiCardCopyInput {
  title: string;
  description?: string;
  category?: string;
  brand?: string;
  condition?: string;
  price?: string | number;
  original_price?: string | number | null;
  currency?: string;
  store_name?: string;
  location?: string;
  tone?: AiCardCopyTone;
}

export interface AiCardCopyResult {
  badge: string;
  headline: string;
  tagline: string;
  blurb: string;
  cta: string;
  social_caption: string;
  model: string;
}

export type AiServiceArea = 'SAME_CITY' | 'NEARBY_STATES' | 'NATIONWIDE';
export type AiDeliveryTime =
  | 'SAME_DAY'
  | 'NEXT_DAY'
  | 'TWO_TO_THREE_DAYS'
  | 'FOUR_TO_SEVEN_DAYS'
  | 'MORE_THAN_ONE_WEEK';

export interface AiDraftStorefrontInput {
  store_name?: string;
  what_you_sell?: string;
  location?: string;
  service_area?: string;
  avg_delivery_time?: string;
  business_hours?: string;
}

export interface AiDraftStorefrontResult {
  bio: string;
  delivery_policies: string;
  business_hours: string;
  service_area: AiServiceArea | null;
  avg_delivery_time: AiDeliveryTime | null;
  model: string;
}

export interface AiOnboardingLocationOption {
  id: string;
  region: string;
  city: string;
}

export interface AiOnboardingAssistantInput {
  prompt?: string;
  website_url?: string;
  store_name?: string;
}

export interface AiOnboardingAssistantResult {
  store_name: string;
  store_slug: string;
  bio: string;
  business_hours: string;
  delivery_policies: string;
  whatsapp_number: string | null;
  matched_location: AiOnboardingLocationOption | null;
  area: string;
  service_area: AiServiceArea;
  avg_delivery_time: AiDeliveryTime;
  recommended_payment_timing: 'UPFRONT_ONLY' | 'BOTH';
  onboarding_tip: string;
  source_website_url: string | null;
  model: string;
}
