export interface ShopAvailabilityInput {
  is_shop_open?: boolean | null;
  shop_closed_message?: string | null;
  shop_reopens_at?: Date | string | null;
  shop_closed_at?: Date | string | null;
  is_seller_verified?: boolean | null;
}

export interface ShopAvailabilityState {
  is_shop_open: boolean;
  shop_closed_message: string | null;
  shop_reopens_at: string | null;
  shop_closed_at: string | null;
}

function toValidDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Resolves live shop open/closed availability.
 * If a seller scheduled `shop_reopens_at` and that time has passed, the shop is
 * immediately treated as open even before the background cron persists the flip.
 */
export function resolveShopAvailability(
  seller: ShopAvailabilityInput | null | undefined,
  now: Date = new Date(),
): ShopAvailabilityState {
  if (!seller || seller.is_shop_open !== false) {
    return {
      is_shop_open: true,
      shop_closed_message: null,
      shop_reopens_at: null,
      shop_closed_at: null,
    };
  }

  const reopensAt = toValidDate(seller.shop_reopens_at);
  if (reopensAt && reopensAt.getTime() <= now.getTime()) {
    return {
      is_shop_open: true,
      shop_closed_message: null,
      shop_reopens_at: null,
      shop_closed_at: null,
    };
  }

  const closedAt = toValidDate(seller.shop_closed_at);
  const message =
    typeof seller.shop_closed_message === 'string' &&
    seller.shop_closed_message.trim().length > 0
      ? seller.shop_closed_message.trim()
      : null;

  return {
    is_shop_open: false,
    shop_closed_message: message,
    shop_reopens_at: reopensAt ? reopensAt.toISOString() : null,
    shop_closed_at: closedAt ? closedAt.toISOString() : null,
  };
}

export function canStoreReceiveOrders(
  seller: ShopAvailabilityInput | null | undefined,
  sellerVerifiedOverride?: boolean,
  now: Date = new Date(),
): boolean {
  const verified =
    typeof sellerVerifiedOverride === 'boolean'
      ? sellerVerifiedOverride
      : Boolean(seller?.is_seller_verified);
  if (!verified) return false;
  return resolveShopAvailability(seller, now).is_shop_open;
}

export function formatClosedStoreMessage(
  storeName: string | null | undefined,
  availability: ShopAvailabilityState,
): string {
  const name = (storeName || 'This shop').trim();
  if (availability.shop_reopens_at) {
    const formatted = new Date(availability.shop_reopens_at).toLocaleString(
      'en-GB',
      {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      },
    );
    return `${name} is temporarily closed and reopens on ${formatted}.`;
  }
  return `${name} is temporarily closed and not accepting new orders right now.`;
}
