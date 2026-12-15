'use client';

import React, { useMemo, useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  Store,
  Truck,
  CreditCard,
  Banknote,
  CheckCircle2,
  ShieldCheck,
} from 'lucide-react';
import Header from '@/components/layout/Header';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Textarea from '@/components/ui/Textarea';
import Alert from '@/components/ui/Alert';
import { isOwnStore } from '@/lib/utils/ownership';
import { useCart, cartItemKey } from '@/lib/contexts/cart-context';
import { useAuth } from '@/lib/contexts/auth-context';
import { storeApi, type DeliveryBand } from '@/lib/api/store';
import { productApi } from '@/lib/api/product';
import { orderApi } from '@/lib/api/order';
import { addressApi, Address } from '@/lib/api/address';
import { launchPaystackInline } from '@/lib/paystack';
import PaymentProcessingModal from '@/components/orders/PaymentProcessingModal';
import { guardPhoneKeyDown, sanitizePhoneNumber, validatePhoneNumber } from '@/lib/utils/phone';
import clsx from '@/utils/clsx';
import { DeliveryReachNote, useDeliveryReach } from '@/components/location/AddressAutocomplete';
import OpenStreetMapLocationPicker, {
  EMPTY_SYNCED_LOCATION,
  type SyncedLocationValue,
} from '@/components/location/OpenStreetMapLocationPicker';
import { storeDeliversNearby, type DevicePoint } from '@/lib/location/device-location';
import { offersDelivery, offersPickup } from '@/components/onboarding/FulfillmentSelect';
import { isGuestCheckoutEnabled } from '@/lib/feature-flags';
import GuestCheckoutForm from '@/components/checkout/GuestCheckoutForm';
import EscrowProtectionToggle, {
  ESCROW_FEE_PERCENT,
  calculateEscrowFee,
} from '@/components/checkout/EscrowProtectionToggle';

// ─── Input sanitizers ────────────────────────────────────────────────────────

const sanitizeName = (raw: string) =>
  raw
    .replace(/[^\p{L}\s'\-]/gu, '')
    .replace(/\s+/g, ' ')
    .slice(0, 60);

const sanitizeFreeText = (raw: string, max = 200) =>
  raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F<>]/g, '').slice(0, max);

const validateName = (v: string) => (v.trim().length < 2 ? 'Please enter your full name' : null);
const validatePhone = (v: string) => validatePhoneNumber(v);
const validateLocation = (v: string) =>
  v.trim().length < 3 ? 'Please enter a delivery / pickup location' : null;

export default function CheckoutPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const storeLink = searchParams.get('store');
  const { groupedByVendor, removeItem, updateQuantity } = useCart();
  const { token, user } = useAuth();

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLoadingStore, setIsLoadingStore] = useState(false);
  const [storeAcceptsOrders, setStoreAcceptsOrders] = useState(true);
  const [storeVerified, setStoreVerified] = useState(true);
  const [escrowEnabled, setEscrowEnabled] = useState(true);
  const [isCheckingStock, setIsCheckingStock] = useState(true);
  const [liveStocks, setLiveStocks] = useState<Record<string, number | null>>({});
  const [paymentTiming, setPaymentTiming] = useState('BOTH');
  const [error, setError] = useState<string | null>(null);

  const [formData, setFormData] = useState({
    customerName: '',
    customerPhone: '',
    deliveryMethod: 'PICKUP',
    deliveryLocation: 'Store Pickup',
    deliveryNotes: '',
    paymentMethod: 'PAYSTACK',
  });

  const [savedAddresses, setSavedAddresses] = useState<Address[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string | 'new'>('new');
  const [serviceArea, setServiceArea] = useState<string | null>(null);
  const [fulfillmentMode, setFulfillmentMode] = useState<string>('BOTH');
  const [deliveryPricing, setDeliveryPricing] = useState<{
    free: boolean;
    bands: DeliveryBand[];
  }>({ free: false, bands: [] });
  const [buyerPoint, setBuyerPoint] = useState<DevicePoint | null>(null);
  const [deliveryMapLocation, setDeliveryMapLocation] =
    useState<SyncedLocationValue>(EMPTY_SYNCED_LOCATION);
  const { reach, checking } = useDeliveryReach(
    formData.deliveryMethod === 'DELIVERY' ? storeLink : null,
    buyerPoint,
  );

  const [paymentModalState, setPaymentModalState] = useState<
    'verifying' | 'success' | 'failed' | null
  >(null);
  const [paymentOrderId, setPaymentOrderId] = useState<string>('');
  const [paymentOrderNumber, setPaymentOrderNumber] = useState<string>('');
  const [paymentOrderTotal, setPaymentOrderTotal] = useState<number | string>('');
  const [paymentReference, setPaymentReference] = useState<string>('');
  const [paymentErrorMessage, setPaymentErrorMessage] = useState<string>('');

  const group = useMemo(
    () => groupedByVendor.find((vendor) => vendor.storeLink === storeLink),
    [groupedByVendor, storeLink],
  );

  // Verify live inventory before allowing checkout submission
  useEffect(() => {
    let cancelled = false;
    if (!group || group.items.length === 0) {
      setIsCheckingStock(false);
      return;
    }
    const productIds = Array.from(new Set(group.items.map((i) => i.productId)));
    setIsCheckingStock(true);
    Promise.all(
      productIds.map(async (pid) => {
        try {
          const p: any = await productApi.getProductById(pid);
          return { pid, product: p };
        } catch {
          return { pid, product: null };
        }
      }),
    ).then((results) => {
      if (cancelled) return;
      const next: Record<string, number | null> = {};
      for (const { pid, product } of results) {
        for (const it of group.items) {
          if (it.productId !== pid) continue;
          const key = it.variantId ? `${pid}::${it.variantId}` : pid;
          if (
            !product ||
            (product.status && product.status !== 'published' && product.status !== 'active')
          ) {
            next[key] = 0;
            continue;
          }
          if (it.variantId && Array.isArray(product.variants)) {
            const v = product.variants.find((x: any) => x.id === it.variantId);
            next[key] = v && v.is_active !== false ? Number(v.quantity_available ?? 0) : 0;
          } else {
            next[key] = Number(product.quantity_available ?? 0);
          }
        }
      }
      setLiveStocks(next);
      setIsCheckingStock(false);
    });
    return () => {
      cancelled = true;
    };
  }, [group]);

  const stockIssues = useMemo(() => {
    if (!group || isCheckingStock) return [];
    const issues: Array<{ key: string; title: string; requested: number; available: number }> = [];
    for (const item of group.items) {
      const stockKey = item.variantId ? `${item.productId}::${item.variantId}` : item.productId;
      const avail = liveStocks[stockKey];
      if (typeof avail === 'number' && item.quantity > avail) {
        issues.push({
          key: cartItemKey(item),
          title: item.title,
          requested: item.quantity,
          available: Math.max(0, avail),
        });
      }
    }
    return issues;
  }, [group, liveStocks, isCheckingStock]);

  const fixStockIssues = () => {
    for (const issue of stockIssues) {
      if (issue.available <= 0) {
        removeItem(issue.key);
      } else {
        updateQuantity(issue.key, issue.available, issue.available);
      }
    }
    setError(null);
  };

  useEffect(() => {
    const loadStore = async () => {
      if (!storeLink) return;
      setIsLoadingStore(true);
      try {
        const store = await storeApi.getStoreBySlug(storeLink);
        setServiceArea(store.service_area ?? null);
        const mode = store.fulfillment_mode || 'BOTH';
        setFulfillmentMode(mode);
        setFormData((prev) => {
          if (mode === 'PICKUP_ONLY') {
            return { ...prev, deliveryMethod: 'PICKUP', deliveryLocation: 'Store Pickup' };
          }
          if (mode === 'DELIVERY_ONLY') {
            return {
              ...prev,
              deliveryMethod: 'DELIVERY',
              deliveryLocation:
                prev.deliveryLocation === 'Store Pickup' ? '' : prev.deliveryLocation,
            };
          }
          return prev;
        });
        setDeliveryPricing({
          free: Boolean(store.delivery_free),
          bands: Array.isArray(store.delivery_bands) ? store.delivery_bands : [],
        });
        const isUnverified = store.is_seller_verified === false || store.is_verified === false;
        setStoreVerified(!isUnverified);
        const isClosed = store.is_shop_open === false;
        const acceptsOrders = store.can_receive_orders !== false && !isUnverified && !isClosed;
        setStoreAcceptsOrders(acceptsOrders);
        if (!acceptsOrders) {
          if (isUnverified) {
            setError(
              'This store has not completed seller verification yet and cannot receive orders right now.',
            );
          } else {
            const reopenStr = store.shop_reopens_at
              ? ` Reopens ${new Date(store.shop_reopens_at).toLocaleString(undefined, {
                  weekday: 'short',
                  month: 'short',
                  day: 'numeric',
                  hour: 'numeric',
                  minute: '2-digit',
                })}.`
              : '';
            const note = store.shop_closed_message ? ` “${store.shop_closed_message}”` : '';
            setError(
              `${store.store_name || 'This shop'} is temporarily closed and not accepting new orders right now.${note}${reopenStr}`,
            );
          }
        }
        const timing = store.payment_timing || 'BOTH';
        setPaymentTiming(timing);
        setFormData((prev) => ({
          ...prev,
          paymentMethod:
            timing === 'UPFRONT_ONLY'
              ? 'PAYSTACK'
              : timing === 'DELIVERY_ONLY'
                ? 'CASH_ON_DELIVERY'
                : prev.paymentMethod,
        }));
      } catch (err: any) {
        setError(err.message || 'Failed to load store payment setup');
      } finally {
        setIsLoadingStore(false);
      }
    };
    loadStore();
  }, [storeLink]);

  const hasInitializedAddressRef = React.useRef(false);

  const handleAddressSelect = React.useCallback(
    (id: string | 'new', addressesList = savedAddresses) => {
      setSelectedAddressId(id);
      if (id === 'new') {
        setBuyerPoint(null);
        setDeliveryMapLocation(EMPTY_SYNCED_LOCATION);
        setFormData((prev) => ({
          ...prev,
          deliveryLocation: '',
          customerName: prev.customerName || user?.full_name || '',
          customerPhone: prev.customerPhone || sanitizePhoneNumber(user?.phone_e164 || ''),
        }));
      } else {
        const addr = addressesList.find((a) => a.id === id);
        if (addr) {
          const lat = addr.latitude != null ? Number(addr.latitude) : null;
          const lng = addr.longitude != null ? Number(addr.longitude) : null;
          const formatted = `${addr.street}, ${addr.city}${addr.region ? `, ${addr.region}` : ''}`;
          if (lat != null && lng != null) {
            setBuyerPoint({ latitude: lat, longitude: lng });
          } else {
            setBuyerPoint(null);
          }
          setDeliveryMapLocation({
            latitude: lat,
            longitude: lng,
            location_id: '',
            region: addr.region || '',
            city: addr.city || '',
            address: formatted,
            area: '',
          });
          setFormData((prev) => ({
            ...prev,
            customerName: addr.name,
            customerPhone: sanitizePhoneNumber(addr.phone),
            deliveryLocation: formatted,
          }));
        }
      }
    },
    [savedAddresses, user],
  );

  const handleMapLocationChange = React.useCallback((next: SyncedLocationValue) => {
    setDeliveryMapLocation(next);
    const hasPin = next.latitude != null && next.longitude != null;
    setBuyerPoint(hasPin ? { latitude: next.latitude!, longitude: next.longitude! } : null);
    const label = sanitizeFreeText(
      next.address || [next.city, next.region].filter(Boolean).join(', '),
      180,
    );
    setSelectedAddressId('new');
    setFormData((prev) => ({
      ...prev,
      deliveryLocation: label,
    }));
  }, []);

  useEffect(() => {
    if (!token) return;
    let isMounted = true;

    const loadAddresses = async () => {
      try {
        const addresses = await addressApi.getAddresses(token);
        if (!isMounted) return;
        setSavedAddresses(addresses);

        if (!hasInitializedAddressRef.current) {
          hasInitializedAddressRef.current = true;
          if (addresses.length > 0) {
            const defaultAddr = addresses.find((a) => a.is_default) || addresses[0];
            setSelectedAddressId(defaultAddr.id);
            const lat = defaultAddr.latitude != null ? Number(defaultAddr.latitude) : null;
            const lng = defaultAddr.longitude != null ? Number(defaultAddr.longitude) : null;
            const formatted = `${defaultAddr.street}, ${defaultAddr.city}${
              defaultAddr.region ? `, ${defaultAddr.region}` : ''
            }`;
            if (lat != null && lng != null) {
              setBuyerPoint({ latitude: lat, longitude: lng });
            }
            setDeliveryMapLocation({
              latitude: lat,
              longitude: lng,
              location_id: '',
              region: defaultAddr.region || '',
              city: defaultAddr.city || '',
              address: formatted,
              area: '',
            });
            setFormData((prev) => ({
              ...prev,
              customerName: prev.customerName || defaultAddr.name || '',
              customerPhone: prev.customerPhone || sanitizePhoneNumber(defaultAddr.phone) || '',
              deliveryLocation:
                prev.deliveryLocation && prev.deliveryLocation !== 'Store Pickup'
                  ? prev.deliveryLocation
                  : formatted,
            }));
          } else if (user?.full_name) {
            setFormData((prev) => ({
              ...prev,
              customerName: prev.customerName || user.full_name || '',
              customerPhone: prev.customerPhone || sanitizePhoneNumber(user.phone_e164 || '') || '',
            }));
          }
        }
      } catch (err) {
        console.error('Failed to load addresses', err);
      }
    };

    loadAddresses();

    return () => {
      isMounted = false;
    };
  }, [token, user]);

  const fieldErrors = {
    customerName: validateName(formData.customerName),
    customerPhone: validatePhone(formData.customerPhone),
    deliveryLocation: validateLocation(formData.deliveryLocation),
  };
  const formValid =
    !fieldErrors.customerName && !fieldErrors.customerPhone && !fieldErrors.deliveryLocation;

  const submitOrder = async () => {
    if (!token || !group) return;
    if (!storeAcceptsOrders) {
      setError(
        'This store has not completed seller verification yet and cannot receive orders right now.',
      );
      return;
    }
    if (isOwnStore(user, { store_link: group.storeLink })) {
      setError('You cannot purchase products from your own store.');
      return;
    }
    if (stockIssues.length > 0) {
      const first = stockIssues[0];
      setError(
        first.available <= 0
          ? `"${first.title}" is out of stock. Please remove it before checking out.`
          : `Only ${first.available} of "${first.title}" available in stock. Please adjust your quantity.`,
      );
      return;
    }
    const nearbyDelivery =
      formData.deliveryMethod === 'DELIVERY' && storeDeliversNearby(serviceArea);
    const selectedAddress = savedAddresses.find((addr) => addr.id === selectedAddressId);
    if (nearbyDelivery && !buyerPoint && !selectedAddress?.has_location) {
      setError('Please pin your delivery location on the map or use your current location.');
      return;
    }
    if (formData.deliveryMethod === 'DELIVERY' && reach && !reach.covers) {
      setError(reach.message);
      return;
    }
    if (formData.deliveryMethod === 'DELIVERY' && !deliveryQuote.ready) {
      setError(deliveryQuote.label);
      return;
    }
    if (!formValid) {
      setError(
        fieldErrors.customerName ||
          fieldErrors.customerPhone ||
          fieldErrors.deliveryLocation ||
          'Please complete all required fields.',
      );
      return;
    }

    setIsSubmitting(true);
    setError(null);
    try {
      const isOnlinePayment = formData.paymentMethod === 'PAYSTACK';
      const effectiveEscrow = isOnlinePayment && (!storeVerified || escrowEnabled);
      const orderPayload = {
        customerName: formData.customerName.trim(),
        customerPhone: formData.customerPhone.trim(),
        deliveryMethod: formData.deliveryMethod,
        deliveryLocation: formData.deliveryLocation.trim(),
        deliveryNotes: formData.deliveryNotes.trim() ? formData.deliveryNotes.trim() : undefined,
        paymentMethod: formData.paymentMethod,
        addressId: selectedAddressId !== 'new' ? selectedAddressId : undefined,
        buyerLatitude: buyerPoint?.latitude,
        buyerLongitude: buyerPoint?.longitude,
        escrowEnabled: effectiveEscrow,
      };

      const result = await orderApi.createOrder(
        token,
        group.storeLink,
        group.items.map((i) => ({
          productId: i.productId,
          variantId: i.variantId ?? null,
          quantity: i.quantity,
        })),
        orderPayload,
      );

      group.items.forEach((item) => {
        removeItem(cartItemKey(item));
      });

      const orderId = result.orderId || result.id;
      const orderTotal = Number(result.total ?? result.total_amount ?? subtotal);
      const orderNumber = (orderId ? orderId.slice(-8) : '').toUpperCase();
      const reference = result.reference;

      if (result.authorization_url || result.access_code) {
        setPaymentOrderId(orderId);
        setPaymentOrderNumber(orderNumber);
        setPaymentOrderTotal(orderTotal);
        setPaymentReference(reference || '');
        const checkoutEmail =
          user?.email && user.email.includes('@') ? user.email : 'customer@verndly.com';

        await launchPaystackInline({
          email: checkoutEmail,
          amount: orderTotal,
          reference: reference,
          accessCode: result.access_code,
          authorizationUrl: result.authorization_url,
          onSuccess: async (res) => {
            setPaymentModalState('verifying');
            try {
              await orderApi.verifyOrderPayment(token, res.reference, orderId);
              setPaymentModalState('success');
            } catch (verifyErr: any) {
              setPaymentErrorMessage(verifyErr.message || 'Payment verification failed');
              setPaymentModalState('failed');
            }
          },
          onClose: () => {
            router.push(`/orders/${orderId}`);
          },
        });
        return;
      }

      router.push(`/orders/${orderId}`);
    } catch (err: any) {
      setError(err.message || 'Failed to place order');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!group || !storeLink) {
    return (
      <div className="bg-background text-foreground min-h-screen">
        <Header />
        <main className="mx-auto max-w-2xl px-4 pb-20 pt-16">
          <div className="bg-surface/40 space-y-4 rounded-2xl p-8">
            <h2 className="text-base font-semibold">Store group not found in cart.</h2>
            <p className="text-muted-foreground text-xs">
              The products you selected may have already been checked out or removed.
            </p>
            <Link href="/cart">
              <Button variant="secondary" size="sm">
                Back to Cart
              </Button>
            </Link>
          </div>
        </main>
      </div>
    );
  }

  if (!token && isGuestCheckoutEnabled()) {
    return (
      <div className="bg-background text-foreground min-h-screen">
        <Header />
        <GuestCheckoutForm
          group={group}
          fulfillmentMode={fulfillmentMode}
          serviceArea={serviceArea}
          deliveryPricing={deliveryPricing}
          storeAcceptsOrders={storeAcceptsOrders}
          storeVerified={storeVerified}
          storeError={error}
          stockIssues={stockIssues}
          onFixStockIssues={fixStockIssues}
        />
      </div>
    );
  }

  const subtotal = group.totalPrice;
  const deliveryQuote = (() => {
    if (formData.deliveryMethod !== 'DELIVERY') {
      return { amount: 0, label: 'Pickup', ready: true };
    }
    if (deliveryPricing.free) {
      return { amount: 0, label: 'Free delivery', ready: true };
    }
    if (deliveryPricing.bands.length === 0) {
      return { amount: 0, label: 'Not set by the store', ready: true };
    }
    if (!reach || checking) {
      return { amount: 0, label: 'Choose an address to calculate delivery', ready: false };
    }
    return {
      amount: Number(reach.delivery_fee) || 0,
      label: reach.delivery_label || 'Delivery',
      ready: reach.delivery_ready !== false,
    };
  })();
  const baseDue = subtotal + deliveryQuote.amount;
  const isOnlinePayment = formData.paymentMethod === 'PAYSTACK';
  const effectiveEscrow = isOnlinePayment && (!storeVerified || escrowEnabled);
  const escrowFee = calculateEscrowFee(baseDue, effectiveEscrow);
  const amountDue = baseDue + escrowFee;

  return (
    <div className="bg-background text-foreground min-h-screen">
      <Header />

      <main className="mx-auto max-w-3xl space-y-6 px-4 pb-28 pt-8 sm:px-6">
        {/* Navigation Breadcrumb */}
        <Link
          href="/cart"
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-2 text-xs transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Cart
        </Link>

        {/* Page Header */}
        <div className="flex flex-wrap items-end justify-between gap-2 pb-2">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Checkout</h1>
            <p className="text-muted-foreground mt-1 text-xs">
              Store: <span className="text-foreground font-semibold">{group.storeName}</span>
            </p>
          </div>
          <div className="flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-1 text-xs text-emerald-600">
            <ShieldCheck className="h-3.5 w-3.5" />
            <span className="text-[11px] font-semibold">Protected Checkout</span>
          </div>
        </div>

        {error && (
          <Alert
            variant="error"
            title="Checkout Error"
            message={error}
            onDismiss={() => setError(null)}
          />
        )}

        {/* Main Content Form (Borderless & Shadowless) */}
        <div className="space-y-6">
          {/* Order Summary Strip */}
          <div className="bg-surface/40 space-y-3 rounded-2xl p-5">
            <div className="text-muted-foreground flex items-center justify-between text-xs font-semibold uppercase tracking-wider">
              <span>Items ({group.items.length})</span>
              <span>Subtotal</span>
            </div>
            <div className="divide-border/40 divide-y">
              {group.items.map((item) => (
                <div
                  key={item.productId}
                  className="flex items-center justify-between gap-3 py-2.5 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <img
                      src={item.imageUrl || '/placeholder-product.png'}
                      alt=""
                      className="bg-surface h-10 w-10 shrink-0 rounded-xl object-contain object-center p-1"
                    />
                    <div className="min-w-0">
                      <p className="text-foreground truncate font-medium">{item.title}</p>
                      <p className="text-muted-foreground text-[11px]">Qty: {item.quantity}</p>
                    </div>
                  </div>
                  <span className="text-foreground shrink-0 font-semibold">
                    GH₵ {(Number(item.price) * item.quantity).toFixed(2)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* 1. Order Type Selection */}
          <div className="bg-surface/40 space-y-4 rounded-2xl p-5">
            <div>
              <h2 className="text-muted-foreground text-xs font-semibold uppercase tracking-wider">
                1. Delivery Method
              </h2>
            </div>

            <div
              className={clsx(
                'grid grid-cols-1 gap-3',
                offersPickup(fulfillmentMode) &&
                  offersDelivery(fulfillmentMode) &&
                  'sm:grid-cols-2',
              )}
            >
              {offersPickup(fulfillmentMode) && (
                <button
                  type="button"
                  onClick={() =>
                    setFormData((prev) => ({
                      ...prev,
                      deliveryMethod: 'PICKUP',
                      deliveryLocation: 'Store Pickup',
                    }))
                  }
                  className={clsx(
                    'flex items-start gap-3 rounded-2xl p-4 text-left transition-all',
                    formData.deliveryMethod === 'PICKUP'
                      ? 'bg-foreground/[0.08] text-foreground'
                      : 'bg-surface/40 hover:bg-surface/70 text-muted-foreground',
                  )}
                >
                  <div
                    className={clsx(
                      'shrink-0 rounded-xl p-2.5',
                      formData.deliveryMethod === 'PICKUP'
                        ? 'bg-foreground text-background'
                        : 'bg-surface text-muted-foreground',
                    )}
                  >
                    <Store className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between">
                      <span className="text-foreground text-xs font-semibold">Store Pickup</span>
                      {formData.deliveryMethod === 'PICKUP' && (
                        <CheckCircle2 className="text-foreground h-4 w-4" />
                      )}
                    </div>
                    <p className="text-muted-foreground mt-0.5 text-[11px]">
                      Collect directly from the seller premises
                    </p>
                    <span className="mt-1 block text-[10px] font-semibold text-emerald-600">
                      Free
                    </span>
                  </div>
                </button>
              )}

              {offersDelivery(fulfillmentMode) && (
                <button
                  type="button"
                  onClick={() => {
                    setFormData((prev) => ({
                      ...prev,
                      deliveryMethod: 'DELIVERY',
                      deliveryLocation: '',
                    }));
                    if (savedAddresses.length > 0 && selectedAddressId !== 'new') {
                      handleAddressSelect(selectedAddressId);
                    }
                  }}
                  className={clsx(
                    'flex items-start gap-3 rounded-2xl p-4 text-left transition-all',
                    formData.deliveryMethod === 'DELIVERY'
                      ? 'bg-foreground/[0.08] text-foreground'
                      : 'bg-surface/40 hover:bg-surface/70 text-muted-foreground',
                  )}
                >
                  <div
                    className={clsx(
                      'shrink-0 rounded-xl p-2.5',
                      formData.deliveryMethod === 'DELIVERY'
                        ? 'bg-foreground text-background'
                        : 'bg-surface text-muted-foreground',
                    )}
                  >
                    <Truck className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between">
                      <span className="text-foreground text-xs font-semibold">
                        Courier Delivery
                      </span>
                      {formData.deliveryMethod === 'DELIVERY' && (
                        <CheckCircle2 className="text-foreground h-4 w-4" />
                      )}
                    </div>
                    <p className="text-muted-foreground mt-0.5 text-[11px]">
                      Dispatched directly to your address
                    </p>
                    <span className="mt-1 block text-[10px] font-semibold text-emerald-600">
                      Priced by distance
                    </span>
                  </div>
                </button>
              )}
            </div>
          </div>

          {/* 2. Contact & Address Details */}
          <div className="bg-surface/40 space-y-4 rounded-2xl p-5">
            <h2 className="text-muted-foreground text-xs font-semibold uppercase tracking-wider">
              2. Contact &amp; Location
            </h2>

            {/* Address Switcher for Delivery */}
            {formData.deliveryMethod === 'DELIVERY' && savedAddresses.length > 0 && (
              <div className="space-y-2">
                <label className="text-muted-foreground text-xs font-medium">
                  Select Delivery Address
                </label>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {savedAddresses.map((addr) => (
                    <button
                      key={addr.id}
                      type="button"
                      onClick={() => handleAddressSelect(addr.id)}
                      className={clsx(
                        'rounded-xl p-3.5 text-left text-xs transition-all',
                        selectedAddressId === addr.id
                          ? 'bg-foreground/[0.08] text-foreground font-semibold'
                          : 'bg-surface/30 text-muted-foreground hover:bg-surface/60',
                      )}
                    >
                      <p className="text-foreground font-semibold">
                        {addr.label ? `${addr.label} · ` : ''}
                        {addr.name}
                      </p>
                      <p className="text-muted-foreground mt-0.5 truncate text-[11px]">
                        {addr.street}, {addr.city}
                      </p>
                      <p className="text-muted-foreground mt-0.5 text-[10px]">{addr.phone}</p>
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => handleAddressSelect('new')}
                    className={clsx(
                      'flex items-center justify-center rounded-xl p-3.5 text-left text-xs transition-all',
                      selectedAddressId === 'new'
                        ? 'bg-foreground/[0.08] text-foreground font-semibold'
                        : 'bg-surface/30 text-muted-foreground hover:bg-surface/60',
                    )}
                  >
                    + Enter new address
                  </button>
                </div>
              </div>
            )}

            {/* Inputs using Custom Components */}
            <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
              <Input
                label="Full Name"
                placeholder="e.g. Ama Mensah"
                value={formData.customerName}
                onChange={(e) =>
                  setFormData((prev) => ({
                    ...prev,
                    customerName: sanitizeName(e.target.value),
                  }))
                }
                error={formData.customerName ? fieldErrors.customerName || undefined : undefined}
                required
              />

              <Input
                label="Phone Number (Mobile Money / SMS)"
                labelRight={
                  <span
                    className={clsx(
                      'font-mono text-[10px] font-medium tracking-wide',
                      formData.customerPhone.length === 10
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-muted-foreground',
                    )}
                  >
                    {formData.customerPhone.length}/10 digits
                  </span>
                }
                placeholder="e.g. 0244123456"
                type="tel"
                inputMode="numeric"
                onKeyDown={(e) => guardPhoneKeyDown(e)}
                value={formData.customerPhone}
                onChange={(e) =>
                  setFormData((prev) => ({
                    ...prev,
                    customerPhone: sanitizePhoneNumber(e.target.value),
                  }))
                }
                error={formData.customerPhone ? fieldErrors.customerPhone || undefined : undefined}
                hint="Used for rider updates and payment SMS (strictly 10 digits)"
                required
              />
            </div>

            {formData.deliveryMethod === 'DELIVERY' && (
              <div className="space-y-2">
                <OpenStreetMapLocationPicker
                  value={deliveryMapLocation}
                  onChange={handleMapLocationChange}
                  disabled={isSubmitting}
                  label="Delivery Location"
                  helperText="Search places in Ghana or use your current location to calculate delivery."
                  showLandmarkOption={false}
                  error={
                    formData.deliveryLocation
                      ? fieldErrors.deliveryLocation || undefined
                      : undefined
                  }
                />
                <DeliveryReachNote reach={reach} checking={checking} />
              </div>
            )}

            <Textarea
              label={
                formData.deliveryMethod === 'DELIVERY'
                  ? 'Delivery Instructions (Optional)'
                  : 'Pickup Notes (Optional)'
              }
              placeholder={
                formData.deliveryMethod === 'DELIVERY'
                  ? 'e.g. Call when outside the gate'
                  : 'e.g. Picking up around 3pm'
              }
              value={formData.deliveryNotes}
              onChange={(e) =>
                setFormData((prev) => ({
                  ...prev,
                  deliveryNotes: sanitizeFreeText(e.target.value, 500),
                }))
              }
              rows={2}
            />
          </div>

          {/* 3. Payment Method Selection */}
          <div className="bg-surface/40 space-y-4 rounded-2xl p-5">
            <h2 className="text-muted-foreground text-xs font-semibold uppercase tracking-wider">
              3. Payment Channel
            </h2>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setFormData((prev) => ({ ...prev, paymentMethod: 'PAYSTACK' }))}
                disabled={paymentTiming === 'DELIVERY_ONLY'}
                className={clsx(
                  'flex items-start gap-3 rounded-2xl p-4 text-left transition-all',
                  formData.paymentMethod === 'PAYSTACK'
                    ? 'bg-foreground/[0.08] text-foreground'
                    : 'bg-surface/40 hover:bg-surface/70 text-muted-foreground',
                  paymentTiming === 'DELIVERY_ONLY' && 'cursor-not-allowed opacity-40',
                )}
              >
                <div
                  className={clsx(
                    'shrink-0 rounded-xl p-2.5',
                    formData.paymentMethod === 'PAYSTACK'
                      ? 'bg-foreground text-background'
                      : 'bg-surface text-muted-foreground',
                  )}
                >
                  <CreditCard className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between">
                    <span className="text-foreground text-xs font-semibold">
                      Pay Online (Paystack)
                    </span>
                    {formData.paymentMethod === 'PAYSTACK' && (
                      <CheckCircle2 className="text-foreground h-4 w-4" />
                    )}
                  </div>
                  <p className="text-muted-foreground mt-0.5 text-[11px]">
                    Instant MoMo, Card, and Bank Transfer
                  </p>
                  <span className="mt-1 block text-[10px] font-semibold text-blue-600 dark:text-blue-400">
                    Instant Verification
                  </span>
                </div>
              </button>

              <button
                type="button"
                onClick={() =>
                  setFormData((prev) => ({ ...prev, paymentMethod: 'CASH_ON_DELIVERY' }))
                }
                disabled={paymentTiming === 'UPFRONT_ONLY'}
                className={clsx(
                  'flex items-start gap-3 rounded-2xl p-4 text-left transition-all',
                  formData.paymentMethod === 'CASH_ON_DELIVERY'
                    ? 'bg-foreground/[0.08] text-foreground'
                    : 'bg-surface/40 hover:bg-surface/70 text-muted-foreground',
                  paymentTiming === 'UPFRONT_ONLY' && 'cursor-not-allowed opacity-40',
                )}
              >
                <div
                  className={clsx(
                    'shrink-0 rounded-xl p-2.5',
                    formData.paymentMethod === 'CASH_ON_DELIVERY'
                      ? 'bg-foreground text-background'
                      : 'bg-surface text-muted-foreground',
                  )}
                >
                  <Banknote className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between">
                    <span className="text-foreground text-xs font-semibold">
                      Pay on Delivery / Pickup
                    </span>
                    {formData.paymentMethod === 'CASH_ON_DELIVERY' && (
                      <CheckCircle2 className="text-foreground h-4 w-4" />
                    )}
                  </div>
                  <p className="text-muted-foreground mt-0.5 text-[11px]">
                    Pay cash upon receiving your order
                  </p>
                  <span className="text-muted-foreground mt-1 block text-[10px] font-semibold">
                    Cash Handover
                  </span>
                </div>
              </button>
            </div>

            {isOnlinePayment && (
              <EscrowProtectionToggle
                enabled={escrowEnabled}
                onChange={setEscrowEnabled}
                baseAmount={baseDue}
                canOptOut={storeVerified}
                disabled={isSubmitting}
              />
            )}
          </div>

          {/* 4. Financial Breakdown */}
          <div className="bg-surface/40 space-y-3 rounded-2xl p-5">
            <h2 className="text-muted-foreground text-xs font-semibold uppercase tracking-wider">
              Order Total Breakdown
            </h2>

            <div className="space-y-2 pt-1 text-xs">
              <div className="text-muted-foreground flex justify-between">
                <span>Items Subtotal</span>
                <span className="text-foreground font-medium">GH₵ {subtotal.toFixed(2)}</span>
              </div>

              <div className="text-muted-foreground flex justify-between gap-3">
                <span>Delivery</span>
                <span
                  className={`text-right font-medium ${
                    deliveryQuote.amount === 0 && deliveryQuote.ready
                      ? 'text-emerald-600'
                      : 'text-foreground'
                  }`}
                >
                  {deliveryQuote.ready
                    ? `${deliveryQuote.label} · GH₵ ${deliveryQuote.amount.toFixed(2)}`
                    : deliveryQuote.label}
                </span>
              </div>

              {isOnlinePayment && (
                <div className="text-muted-foreground flex justify-between gap-3">
                  <span>Escrow Protection ({ESCROW_FEE_PERCENT}%)</span>
                  <span
                    className={`font-medium ${
                      effectiveEscrow ? 'text-foreground' : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {effectiveEscrow ? `GH₵ ${escrowFee.toFixed(2)}` : 'GH₵ 0.00 (Direct Pay)'}
                  </span>
                </div>
              )}

              <div className="border-border/60 flex items-center justify-between border-t pt-3 text-sm">
                <span className="text-foreground font-bold">Total to Pay</span>
                <span className="text-foreground text-lg font-bold">
                  GH₵ {amountDue.toFixed(2)}
                </span>
              </div>
            </div>

            {stockIssues.length > 0 && (
              <div className="space-y-2 rounded-xl bg-red-500/10 p-3 text-xs text-red-500">
                <p className="font-semibold">Stock updated — adjust quantities before paying:</p>
                <ul className="space-y-1 text-[11px]">
                  {stockIssues.map((issue) => (
                    <li key={issue.key}>
                      • {issue.title}: you have {issue.requested} in cart,{' '}
                      {issue.available <= 0
                        ? 'currently out of stock'
                        : `only ${issue.available} available`}
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  onClick={fixStockIssues}
                  className="rounded-lg bg-red-500 px-3 py-1.5 text-[11px] font-semibold text-white transition-opacity hover:opacity-90"
                >
                  Adjust to Available Stock
                </button>
              </div>
            )}

            <div className="pt-3">
              <Button
                variant="primary"
                onClick={submitOrder}
                isLoading={isSubmitting}
                disabled={
                  isSubmitting ||
                  isLoadingStore ||
                  isCheckingStock ||
                  stockIssues.length > 0 ||
                  !formValid
                }
                className="h-12 w-full rounded-xl text-xs font-semibold uppercase tracking-wider"
              >
                {isSubmitting
                  ? 'Processing Order...'
                  : formData.paymentMethod === 'PAYSTACK'
                    ? `Pay GH₵ ${amountDue.toFixed(2)} Now`
                    : 'Confirm & Place Order'}
              </Button>
            </div>
          </div>
        </div>
      </main>

      {paymentModalState && (
        <PaymentProcessingModal
          isOpen={!!paymentModalState}
          onClose={() => {
            setPaymentModalState(null);
            if (paymentOrderId) router.push(`/orders/${paymentOrderId}`);
          }}
          status={paymentModalState}
          errorMessage={paymentErrorMessage}
          orderNumber={paymentOrderNumber}
          reference={paymentReference}
          amount={paymentOrderTotal}
          onViewOrder={() => router.push(`/orders/${paymentOrderId}`)}
          onViewReceipt={() => router.push(`/orders/${paymentOrderId}?receipt=1`)}
        />
      )}
    </div>
  );
}
