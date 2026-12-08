export interface User {
  id: string;
  full_name: string;
  email: string;
  school?: string;
  role: string;
  is_verified: boolean;
  has_verification_doc?: boolean;
  approval_status: 'PENDING' | 'APPROVED' | 'REJECTED' | string | null;
  phone_e164?: string | null;
  seller_profile?: {
    store_name?: string;
    store_link?: string;
    logo_url?: string | null;
    is_shop_open?: boolean;
    shop_closed_message?: string | null;
    shop_reopens_at?: string | null;
    can_receive_orders?: boolean;
  } | null;
  created_at?: string;
}

export interface LoginResponse {
  totp_required?: boolean;
  method?: 'TOTP' | 'SMS';
  phone_hint?: string | null;
  message?: string;
  access_token?: string;
  user?: User;
}

export interface SellerSummary {
  store_name: string;
  store_link: string;
  logo_url?: string | null;
  user_id?: string;
  whatsapp_number?: string | null;
  is_verified?: boolean;
  is_seller_verified?: boolean;
  is_shop_open?: boolean;
  shop_closed_message?: string | null;
  shop_reopens_at?: string | null;
  can_receive_orders?: boolean;
  is_pro?: boolean;
}

export interface Product {
  id: string;
  title: string;
  description?: string | null;
  price: string | number;
  original_price?: string | number | null;
  currency: string;
  condition: string;
  quantity_available: number;
  status: string;
  is_featured: boolean;
  views_count?: number;
  category: string;
  category_id?: string | null;
  brand?: string | null;
  image_urls: string[];
  video_url?: string | null;
  tags: string[];
  created_at: string;
  rating_avg?: number;
  rating_count?: number;
  variants?: ProductVariant[];
  attributes?: Record<string, unknown> | null;
  seller: SellerSummary;
}

export interface ProductVariant {
  id: string;
  sku?: string | null;
  size_label?: string | null;
  attributes: Record<string, string>;
  price?: string | null;
  quantity_available: number;
  image_url?: string | null;
  is_active: boolean;
}

export interface ProductDetail extends Product {
  variants?: ProductVariant[];
  attributes?: Record<string, unknown> | null;
}

export type ProductSort =
  | 'newest'
  | 'oldest'
  | 'price_asc'
  | 'price_desc'
  | 'popular'
  | 'discount_desc';
export type ProductCondition = 'new' | 'used' | 'refurbished' | string;

export interface BrowseProductsParams {
  search?: string;
  category?: string;
  subcategory?: string;
  brand?: string;
  min_price?: number;
  max_price?: number;
  minPrice?: number;
  maxPrice?: number;
  condition?: string;
  has_video?: boolean;
  in_stock?: boolean;
  inStock?: boolean;
  hasDiscount?: boolean;
  is_featured?: boolean;
  min_discount?: number;
  sort?: ProductSort;
  page?: number;
  limit?: number;
}

export interface Paginated<T> {
  data: T[];
  meta: { total: number; page: number; limit: number; totalPages: number };
}

export interface Category {
  id: string;
  name: string;
  category: string;
  count: number;
  description?: string | null;
  image_url?: string | null;
  fields?: unknown[];
}

export interface Brand {
  id: string;
  name: string;
  brand: string;
  count: number;
  image_url?: string | null;
  category_id?: string;
}

export interface ShowcaseProduct {
  id: string;
  title: string;
  price: number;
  image_url: string | null;
}

export interface BrowseStore {
  id: string;
  store_name: string;
  store_link: string;
  logo_url: string | null;
  banner_url?: string | null;
  bio: string | null;
  location: string | null;
  area: string | null;
  products_count: number;
  is_pro: boolean;
  is_verified: boolean;
  is_shop_open?: boolean;
  shop_closed_message?: string | null;
  shop_reopens_at?: string | null;
  can_receive_orders?: boolean;
  products: ShowcaseProduct[];
  previewProducts?: Product[];
}

export interface BrowseStoresParams {
  search?: string;
  location?: string;
  is_pro?: boolean;
  isPro?: boolean;
  sort?: 'newest' | 'products' | 'alphabetical' | 'default';
  page?: number;
  limit?: number;
}

export interface BrowseStoresResponse {
  stores: BrowseStore[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface TopProVendor {
  id: string;
  store_name: string;
  store_link: string;
  logo_url: string | null;
  banner_url?: string | null;
  bio: string | null;
  location: string | null;
  area?: string | null;
  products_count: number;
  is_pro: boolean;
  is_verified?: boolean;
  is_shop_open?: boolean;
  shop_reopens_at?: string | null;
  can_receive_orders?: boolean;
  products?: ShowcaseProduct[];
  previewProducts?: Product[];
}

export interface StoreDetail {
  id: string;
  store_name: string;
  store_link: string;
  logo_url?: string | null;
  banner_url?: string | null;
  bio?: string | null;
  whatsapp_number?: string | null;
  location?: string | null;
  area?: string | null;
  delivery_policies?: string | null;
  business_hours?: string | null;
  typical_dispatch_hours?: number | null;
  social_links?: Record<string, string> | null;
  payment_timing?: 'BOTH' | 'UPFRONT_ONLY' | 'DELIVERY_ONLY';
  accepted_payment_methods?: string[];
  service_area?: 'SAME_CITY' | 'NEARBY_STATES' | 'NATIONWIDE' | null;
  avg_delivery_time?:
    | 'SAME_DAY'
    | 'NEXT_DAY'
    | 'TWO_TO_THREE_DAYS'
    | 'FOUR_TO_SEVEN_DAYS'
    | 'MORE_THAN_ONE_WEEK'
    | null;
  is_pro?: boolean;
  is_verified?: boolean;
  is_seller_verified?: boolean;
  is_shop_open?: boolean;
  shop_closed_message?: string | null;
  shop_reopens_at?: string | null;
  can_receive_orders?: boolean;
  member_since?: string | null;
  created_at?: string | null;
  products_count?: number;
  rating_avg?: number;
  rating_count?: number;
  products?: Product[];
}

export interface Address {
  id: string;
  label: string | null;
  name: string;
  phone: string;
  street: string;
  city: string;
  region: string | null;
  is_default: boolean;
}

export interface OrderItem {
  id: string;
  quantity: number;
  price: string | number;
  variant_id?: string | null;
  product?: {
    id: string;
    title: string;
    image_urls?: string[];
    video_url?: string | null;
    seller?: SellerSummary & { whatsapp_number?: string | null };
  };
}

export interface Transaction {
  reference: string;
  amount: string | number;
  status: string;
  provider: string;
}

export interface OrderEscrowInfo {
  window_days: number;
  is_escrow_protected: boolean;
  escrow_released: boolean;
  delivered_at?: string | null;
  auto_release_at?: string | null;
  buyer_confirmed_at?: string | null;
  escrow_release_reason?: string | null;
  is_dispute_paused?: boolean;
  awaiting_buyer_confirmation?: boolean;
}

export interface Order {
  id: string;
  status: string;
  total_amount: string | number;
  created_at: string;
  customer_name?: string | null;
  customer_phone?: string | null;
  delivery_method?: 'PICKUP' | 'DELIVERY' | string | null;
  delivery_location?: string | null;
  delivery_notes?: string | null;
  transaction?: Transaction | null;
  return_request?: { id: string; status: string; reason?: string | null } | null;
  escrow_info?: OrderEscrowInfo | null;
  items: OrderItem[];
}

export interface CreateOrderResult {
  id?: string;
  orderId?: string;
  total?: number | string;
  total_amount?: number | string;
  reference?: string;
  authorization_url?: string | null;
  access_code?: string | null;
}

export interface Favorite {
  id: string;
  product: Product;
}

export interface Review {
  id: string;
  product_id: string;
  seller_id: string;
  buyer_id: string;
  order_item_id: string;
  rating: number;
  title: string | null;
  body: string | null;
  comment?: string | null;
  reviewer_name?: string | null;
  verified_purchase: boolean;
  is_verified_purchase?: boolean;
  helpful_count: number;
  seller_reply: string | null;
  seller_replied_at: string | null;
  created_at: string;
  buyer?: { id: string; full_name: string };
}

export interface ReviewList {
  items: Review[];
  reviews: Review[];
  total: number;
  nextCursor: number | null;
}

export interface ReviewSummary {
  count: number;
  average: number;
  totalReviews: number;
  averageRating: number;
  distribution: { 1: number; 2: number; 3: number; 4: number; 5: number };
}

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  message?: string;
  link: string | null;
  data: Record<string, unknown> | null;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
}

export interface NotificationPage {
  items: NotificationItem[];
  data: NotificationItem[];
  nextCursor: string | null;
}

export interface CatalogChild {
  id: string;
  name: string;
  slug: string;
  size_scheme: string | null;
  has_dimensions: boolean;
}

export interface CatalogParent {
  id: string;
  name: string;
  slug: string;
  size_scheme: string | null;
  has_dimensions: boolean;
  children: CatalogChild[];
}

export interface CatalogAttributeDef {
  id: string;
  key: string;
  name: string;
  type: 'text' | 'number' | 'select' | 'multi_select' | 'boolean';
  options?: string[] | null;
  unit?: string | null;
  is_required: boolean;
  is_filterable: boolean;
}

export interface CatalogSchema {
  id: string;
  name: string;
  slug: string;
  parent: { id: string; name: string; slug: string | null } | null;
  size_scheme: string;
  sizes: string[];
  has_dimensions: boolean;
  attributes: CatalogAttributeDef[];
}

export type AiBuyerIntent = 'shop' | 'chat' | 'hybrid';

export interface AiConversationTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface AiBuyerSearchFilters {
  keywords: string[];
  category: string | null;
  subcategory?: string | null;
  brand?: string | null;
  min_price: number | null;
  max_price: number | null;
  condition: ProductCondition | null;
  sort: ProductSort;
  in_stock_only: boolean;
}

export interface AiBuyerSearchProduct {
  id: string;
  slug?: string;
  title: string;
  price: number | string;
  original_price?: number | string | null;
  currency?: string;
  condition?: string;
  category: string;
  image_urls: string[];
  video_url?: string | null;
  seller: {
    store_name: string;
    logo_url?: string | null;
    store_link: string;
  };
}

export interface AiBuyerSearchResponse {
  query: string;
  intent?: AiBuyerIntent;
  summary: string;
  follow_ups?: string[];
  filters: AiBuyerSearchFilters;
  browseUrl: string;
  products: AiBuyerSearchProduct[];
  total: number;
  relaxed: boolean;
  usedAi: boolean;
}
