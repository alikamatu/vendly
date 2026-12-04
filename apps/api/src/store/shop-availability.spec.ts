import {
  canStoreReceiveOrders,
  formatClosedStoreMessage,
  resolveShopAvailability,
} from './shop-availability';

describe('shop-availability', () => {
  const now = new Date('2026-12-04T12:00:00.000Z');

  it('defaults to open when flag is true or missing', () => {
    expect(resolveShopAvailability({ is_shop_open: true }, now)).toEqual({
      is_shop_open: true,
      shop_closed_message: null,
      shop_reopens_at: null,
      shop_closed_at: null,
    });
    expect(resolveShopAvailability({}, now).is_shop_open).toBe(true);
  });

  it('returns closed state with trimmed message and future reopen time', () => {
    const future = new Date('2026-12-06T09:00:00.000Z');
    const state = resolveShopAvailability(
      {
        is_shop_open: false,
        shop_closed_message: '  Restocking inventory  ',
        shop_reopens_at: future,
        shop_closed_at: new Date('2026-12-04T10:00:00.000Z'),
      },
      now,
    );
    expect(state).toEqual({
      is_shop_open: false,
      shop_closed_message: 'Restocking inventory',
      shop_reopens_at: future.toISOString(),
      shop_closed_at: '2026-12-04T10:00:00.000Z',
    });
  });

  it('auto-reopens immediately once shop_reopens_at is in the past', () => {
    const past = new Date('2026-12-04T11:59:00.000Z');
    const state = resolveShopAvailability(
      {
        is_shop_open: false,
        shop_closed_message: 'Back soon',
        shop_reopens_at: past,
      },
      now,
    );
    expect(state.is_shop_open).toBe(true);
    expect(state.shop_closed_message).toBeNull();
    expect(state.shop_reopens_at).toBeNull();
  });

  it('gates canStoreReceiveOrders on both verification and open status', () => {
    expect(
      canStoreReceiveOrders(
        { is_seller_verified: true, is_shop_open: true },
        undefined,
        now,
      ),
    ).toBe(true);
    expect(
      canStoreReceiveOrders(
        { is_seller_verified: true, is_shop_open: false },
        undefined,
        now,
      ),
    ).toBe(false);
    expect(
      canStoreReceiveOrders(
        { is_seller_verified: false, is_shop_open: true },
        undefined,
        now,
      ),
    ).toBe(false);
    expect(
      canStoreReceiveOrders(
        {
          is_seller_verified: true,
          is_shop_open: false,
          shop_reopens_at: new Date('2026-12-04T11:00:00.000Z'),
        },
        undefined,
        now,
      ),
    ).toBe(true);
  });

  it('formats buyer-facing closed message cleanly', () => {
    const msg = formatClosedStoreMessage('Accra Kicks', {
      is_shop_open: false,
      shop_closed_message: 'Back Monday',
      shop_reopens_at: null,
      shop_closed_at: null,
    });
    expect(msg).toContain('Accra Kicks is temporarily closed');
  });
});
