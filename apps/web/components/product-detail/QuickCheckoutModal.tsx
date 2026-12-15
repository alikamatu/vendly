'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  ShoppingBag,
  Truck,
  Store,
  CreditCard,
  Banknote,
  Minus,
  Plus,
  ArrowRight,
  Lock,
  Smartphone,
  ShieldCheck,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useAuth, type User } from '@/lib/contexts/auth-context';
import { orderApi } from '@/lib/api/order';
import { addressApi, type Address } from '@/lib/api/address';
import { launchPaystackInline } from '@/lib/paystack';
import Spinner from '@/components/ui/Spinner';
import Select from '@/components/ui/Select';
import PaymentProcessingModal from '@/components/orders/PaymentProcessingModal';
import { guardPhoneKeyDown, sanitizePhoneNumber, validatePhoneNumber } from '@/lib/utils/phone';
import { detectNetworkDefault, normalizeGhPhone, type GhMobileNetwork } from '@/lib/utils/gh-phone';
import { isGuestCheckoutEnabled } from '@/lib/feature-flags';
import { guestCheckoutApi } from '@/lib/api/guest-checkout';
import { resolveGuestErrorCopy } from '@/lib/guest-checkout/error-map';
import { guestCheckoutAnalytics } from '@/lib/guest-checkout/analytics';
import {
  paymentSessionStorageKey,
  type StoredPaymentSession,
} from '@/components/checkout/GuestCheckoutForm';
import EscrowProtectionToggle, {
  ESCROW_FEE_PERCENT,
  calculateEscrowFee,
} from '@/components/checkout/EscrowProtectionToggle';
import { toast } from 'sonner';
import Alert from '@/components/ui/Alert';
import { isOwnStore } from '@/lib/utils/ownership';
import { DeliveryReachNote, useDeliveryReach } from '@/components/location/AddressAutocomplete';
import OpenStreetMapLocationPicker, {
  EMPTY_SYNCED_LOCATION,
  type SyncedLocationValue,
} from '@/components/location/OpenStreetMapLocationPicker';
import { storeDeliversNearby, type DevicePoint } from '@/lib/location/device-location';
import { offersDelivery, offersPickup } from '@/components/onboarding/FulfillmentSelect';

const MotionDiv = motion.div as any;

const GUEST_NETWORK_OPTIONS: Array<{ id: GhMobileNetwork; label: string }> = [
  { id: 'mtn', label: 'MTN MoMo' },
  { id: 'vod', label: 'Telecel Cash' },
  { id: 'atl', label: 'AirtelTigo' },
];

function makeQuickIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `qc_${crypto.randomUUID()}`;
  }
  return `qc_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

interface QuickCheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  product: {
    id: string;
    title: string;
    price: string | number;
    original_price?: string | number | null;
    quantity_available?: number | null;
    image_urls: string[];
    seller: {
      id?: string;
      store_name: string;
      store_link: string;
      logo_url?: string | null;
      payment_timing?: string | null;
      is_seller_verified?: boolean;
      is_shop_open?: boolean;
      shop_closed_message?: string | null;
      shop_reopens_at?: string | null;
      can_receive_orders?: boolean;
      service_area?: string | null;
      fulfillment_mode?: 'PICKUP_ONLY' | 'DELIVERY_ONLY' | 'BOTH' | null;
      delivery_free?: boolean;
      delivery_bands?: { up_to_km: number; fee: number }[];
    };
  };
  selectedVariant?: {
    id: string;
    title?: string;
    sku?: string | null;
    price?: number | string | null;
    quantity_available?: number | null;
    image_url?: string | null;
    attributes?: Record<string, string>;
  } | null;
  selectedVariantAttrs?: Record<string, string>;
}

export default function QuickCheckoutModal({
  isOpen,
  onClose,
  product,
  selectedVariant,
  selectedVariantAttrs,
}: QuickCheckoutModalProps) {
  const router = useRouter();
  const { user, token, isAuthenticated, setAuthData } = useAuth();
  const guestCheckoutEnabled = isGuestCheckoutEnabled();
  const isGuestMode = (!isAuthenticated || !token) && guestCheckoutEnabled;

  const [quantity, setQuantity] = useState(1);
  const [deliveryMethod, setDeliveryMethod] = useState<'PICKUP' | 'DELIVERY'>('DELIVERY');
  const fulfillmentMode = product.seller?.fulfillment_mode || 'BOTH';
  const storeVerified = product.seller?.is_seller_verified !== false;
  const [paymentMethod, setPaymentMethod] = useState<'PAYSTACK' | 'CASH'>('PAYSTACK');
  const [escrowEnabled, setEscrowEnabled] = useState(true);

  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [deliveryLocation, setDeliveryLocation] = useState('');
  const [deliveryNotes, setDeliveryNotes] = useState('');

  // Guest Mobile Money state
  const [guestContactPhone, setGuestContactPhone] = useState('');
  const [useDifferentWallet, setUseDifferentWallet] = useState(false);
  const [guestWalletPhone, setGuestWalletPhone] = useState('');
  const [momoNetwork, setMomoNetwork] = useState<GhMobileNetwork>('mtn');
  const [networkManuallyChosen, setNetworkManuallyChosen] = useState(false);
  const [guestEmail, setGuestEmail] = useState('');
  const [guestIdempotencyKey, setGuestIdempotencyKey] = useState<string>(() =>
    makeQuickIdempotencyKey(),
  );
  const [returningPrompt, setReturningPrompt] = useState<string | null>(null);
  const [showOtpLogin, setShowOtpLogin] = useState(false);
  const [otpSentMessage, setOtpSentMessage] = useState<string | null>(null);
  const [loginOtpCode, setLoginOtpCode] = useState('');
  const [otpBusy, setOtpBusy] = useState(false);
  const lastCheckedPhoneRef = useRef<string>('');

  const contactCheck = useMemo(() => normalizeGhPhone(guestContactPhone), [guestContactPhone]);
  const activeWalletRaw = useDifferentWallet ? guestWalletPhone : guestContactPhone;
  const walletCheck = useMemo(() => normalizeGhPhone(activeWalletRaw), [activeWalletRaw]);

  useEffect(() => {
    if (!isGuestMode || networkManuallyChosen) return;
    const detected = detectNetworkDefault(activeWalletRaw);
    if (detected && detected !== momoNetwork) {
      setMomoNetwork(detected);
    }
  }, [isGuestMode, activeWalletRaw, networkManuallyChosen, momoNetwork]);

  useEffect(() => {
    if (!isOpen || !isGuestMode) return;
    setGuestIdempotencyKey(makeQuickIdempotencyKey());
  }, [isOpen, isGuestMode, product.id, selectedVariant?.id, quantity]);

  useEffect(() => {
    if (!isOpen || !isGuestMode || !contactCheck.ok) {
      setReturningPrompt(null);
      return;
    }
    if (lastCheckedPhoneRef.current === contactCheck.e164) return;
    const timer = setTimeout(() => {
      lastCheckedPhoneRef.current = contactCheck.e164;
      guestCheckoutApi
        .checkReturningPhone(contactCheck.e164)
        .then((res) => {
          setReturningPrompt(res.returning ? res.prompt : null);
        })
        .catch(() => {
          setReturningPrompt(null);
        });
    }, 350);
    return () => clearTimeout(timer);
  }, [isOpen, isGuestMode, contactCheck]);

  const handleRequestLoginOtp = async () => {
    if (!contactCheck.ok) return;
    setOtpBusy(true);
    setError(null);
    try {
      const res = await guestCheckoutApi.requestPhoneLoginOtp(contactCheck.e164);
      setShowOtpLogin(true);
      setOtpSentMessage(`Code sent to ${res.maskedPhone}`);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Could not send a verification code right now.',
      );
    } finally {
      setOtpBusy(false);
    }
  };

  const handleVerifyLoginOtp = async () => {
    if (!contactCheck.ok || loginOtpCode.trim().length !== 6) return;
    setOtpBusy(true);
    setError(null);
    try {
      const res = await guestCheckoutApi.verifyPhoneLoginOtp(
        contactCheck.e164,
        loginOtpCode.trim(),
      );
      setAuthData(res.access_token, {
        ...res.user,
        email: res.user.email ?? '',
      } as User);
      setShowOtpLogin(false);
      setReturningPrompt(null);
      toast.success('Signed in!');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Incorrect verification code.');
    } finally {
      setOtpBusy(false);
    }
  };

  useEffect(() => {
    if (fulfillmentMode === 'PICKUP_ONLY') setDeliveryMethod('PICKUP');
    if (fulfillmentMode === 'DELIVERY_ONLY') setDeliveryMethod('DELIVERY');
  }, [fulfillmentMode]);

  const [savedAddresses, setSavedAddresses] = useState<Address[]>([]);
  const [buyerPoint, setBuyerPoint] = useState<DevicePoint | null>(null);
  const [deliveryMapLocation, setDeliveryMapLocation] =
    useState<SyncedLocationValue>(EMPTY_SYNCED_LOCATION);
  const { reach, checking } = useDeliveryReach(
    deliveryMethod === 'DELIVERY' ? product.seller?.store_link : null,
    buyerPoint,
  );
  const [selectedAddressId, setSelectedAddressId] = useState<string>('new');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [orderSuccess, setOrderSuccess] = useState<{ id: string; reference?: string } | null>(null);

  const [paymentModalState, setPaymentModalState] = useState<
    'verifying' | 'success' | 'failed' | null
  >(null);
  const [paymentOrderId, setPaymentOrderId] = useState<string>('');
  const [paymentOrderNumber, setPaymentOrderNumber] = useState<string>('');
  const [paymentOrderTotal, setPaymentOrderTotal] = useState<number | string>('');
  const [paymentReference, setPaymentReference] = useState<string>('');
  const [paymentErrorMessage, setPaymentErrorMessage] = useState<string>('');

  const unitPrice = useMemo(() => {
    if (selectedVariant?.price != null && Number(selectedVariant.price) > 0) {
      return Number(selectedVariant.price);
    }
    return Number(product.price || 0);
  }, [selectedVariant, product.price]);

  const maxStock = useMemo<number | null>(() => {
    const raw =
      selectedVariant && typeof selectedVariant.quantity_available === 'number'
        ? selectedVariant.quantity_available
        : typeof product.quantity_available === 'number'
          ? product.quantity_available
          : null;
    return raw !== null && Number.isFinite(raw) ? Math.max(0, Math.floor(raw)) : null;
  }, [selectedVariant, product.quantity_available]);

  const isOutOfStock = maxStock !== null && maxStock <= 0;

  const subtotal = unitPrice * quantity;
  const deliveryQuote = (() => {
    if (deliveryMethod !== 'DELIVERY') {
      return { amount: 0, label: 'Pickup', ready: true };
    }
    if (product.seller?.delivery_free) {
      return { amount: 0, label: 'Free delivery', ready: true };
    }
    const bands = Array.isArray(product.seller?.delivery_bands)
      ? product.seller.delivery_bands
      : [];
    if (bands.length === 0) {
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
  const baseAmount = subtotal + deliveryQuote.amount;
  const isOnlinePayment = isGuestMode || paymentMethod === 'PAYSTACK';
  const effectiveEscrow = isOnlinePayment && (!storeVerified || escrowEnabled);
  const escrowFee = calculateEscrowFee(baseAmount, effectiveEscrow);
  const totalAmount = baseAmount + escrowFee;

  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (maxStock !== null && maxStock > 0 && quantity > maxStock) {
      setQuantity(maxStock);
    }
  }, [maxStock, quantity]);
  useEffect(() => {
    if (user) {
      if (!customerName && user.full_name) setCustomerName(user.full_name);
      if (!customerPhone && user.phone_e164) setCustomerPhone(sanitizePhoneNumber(user.phone_e164));
    }
  }, [user, customerName, customerPhone]);

  useEffect(() => {
    if (!token) return;
    addressApi
      .getAddresses(token)
      .then((addresses) => {
        setSavedAddresses(addresses);
        if (addresses.length > 0) {
          const defaultAddr = addresses.find((a) => a.is_default) || addresses[0];
          const lat = defaultAddr.latitude != null ? Number(defaultAddr.latitude) : null;
          const lng = defaultAddr.longitude != null ? Number(defaultAddr.longitude) : null;
          const formatted = `${defaultAddr.street}, ${defaultAddr.city}${defaultAddr.region ? `, ${defaultAddr.region}` : ''}`;
          setSelectedAddressId(defaultAddr.id);
          setCustomerName(defaultAddr.name);
          setCustomerPhone(sanitizePhoneNumber(defaultAddr.phone));
          setDeliveryLocation(formatted);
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
        }
      })
      .catch(() => {});
  }, [token]);

  const handleSelectSavedAddress = (addrId: string) => {
    setSelectedAddressId(addrId);
    if (addrId === 'new') {
      setBuyerPoint(null);
      setDeliveryLocation('');
      setDeliveryMapLocation(EMPTY_SYNCED_LOCATION);
    } else {
      const addr = savedAddresses.find((a) => a.id === addrId);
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
        setCustomerName(addr.name);
        setCustomerPhone(sanitizePhoneNumber(addr.phone));
        setDeliveryLocation(formatted);
      }
    }
  };

  const handleMapLocationChange = (next: SyncedLocationValue) => {
    setDeliveryMapLocation(next);
    const hasPin = next.latitude != null && next.longitude != null;
    setBuyerPoint(hasPin ? { latitude: next.latitude!, longitude: next.longitude! } : null);
    setSelectedAddressId('new');
    setDeliveryLocation(next.address || [next.city, next.region].filter(Boolean).join(', '));
  };

  useEffect(() => {
    if (!isOpen) {
      setError(null);
      setIsSubmitting(false);
      setOrderSuccess(null);
    }
  }, [isOpen]);
  /* eslint-enable react-hooks/set-state-in-effect */

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen && !isSubmitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if ((!isAuthenticated || !token) && !guestCheckoutEnabled) {
      toast.error('Please sign in to complete fast purchase.');
      router.push(`/login?redirect=${encodeURIComponent(`/product/${product.id}?buyNow=1`)}`);
      return;
    }

    if (user && isOwnStore(user, product.seller)) {
      setError('You cannot purchase your own product.');
      return;
    }

    if (product.seller?.is_seller_verified === false) {
      setError('This store has not completed seller verification and cannot receive orders yet.');
      return;
    }
    if (product.seller?.is_shop_open === false || product.seller?.can_receive_orders === false) {
      setError(
        `${product.seller?.store_name || 'This shop'} is temporarily closed and not accepting new orders right now.`,
      );
      return;
    }

    if (maxStock !== null) {
      if (maxStock <= 0) {
        setError('This item is currently out of stock.');
        return;
      }
      if (quantity > maxStock) {
        setQuantity(maxStock);
        setError(`Only ${maxStock} available in stock.`);
        return;
      }
    }

    if (customerName.trim().length < 2) {
      setError('Please provide your full name.');
      return;
    }

    if (isGuestMode) {
      if (!contactCheck.ok) {
        setError(contactCheck.error.message);
        return;
      }
      if (!walletCheck.ok) {
        setError(walletCheck.error.message);
        return;
      }
      const emailTrimmed = guestEmail.trim();
      if (emailTrimmed && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrimmed)) {
        setError('Enter a valid email address or leave it blank.');
        return;
      }
    } else {
      const phoneErr = validatePhoneNumber(customerPhone);
      if (phoneErr) {
        setError(phoneErr);
        return;
      }
    }

    if (deliveryMethod === 'DELIVERY' && !deliveryLocation.trim()) {
      setError('Please enter your delivery location or address.');
      return;
    }
    const selectedAddress = savedAddresses.find((addr) => addr.id === selectedAddressId);
    if (
      deliveryMethod === 'DELIVERY' &&
      storeDeliversNearby(product.seller?.service_area) &&
      !buyerPoint &&
      !selectedAddress?.has_location
    ) {
      setError('Please pin your delivery location on the map or use your current location.');
      return;
    }
    if (deliveryMethod === 'DELIVERY' && reach && !reach.covers) {
      setError(reach.message);
      return;
    }
    if (deliveryMethod === 'DELIVERY' && !deliveryQuote.ready) {
      setError(deliveryQuote.label);
      return;
    }

    setIsSubmitting(true);

    if (isGuestMode && contactCheck.ok && walletCheck.ok) {
      const emailTrimmed = guestEmail.trim();
      const resolvedLocation =
        deliveryMethod === 'PICKUP' ? 'Store Pickup' : deliveryLocation.trim();
      const itemsSnapshot = [
        {
          productId: String(product.id),
          variantId: selectedVariant?.id ?? null,
          quantity,
          expectedUnitPrice: unitPrice,
        },
      ];

      try {
        const result = await guestCheckoutApi.createCheckout(
          {
            cartRef: product.seller.store_link,
            items: itemsSnapshot,
            contactPhone: contactCheck.e164,
            walletPhone: walletCheck.e164,
            network: momoNetwork,
            name: customerName.trim(),
            deliveryMethod,
            deliveryLocation: resolvedLocation,
            deliveryNotes: deliveryNotes.trim() || undefined,
            email: emailTrimmed || undefined,
            buyerLatitude: buyerPoint?.latitude,
            buyerLongitude: buyerPoint?.longitude,
            escrowEnabled: effectiveEscrow,
          },
          guestIdempotencyKey,
        );

        if (typeof window !== 'undefined' && result.paymentToken) {
          const session: StoredPaymentSession = {
            paymentId: result.paymentId,
            paymentToken: result.paymentToken,
            reference: result.reference,
            storeLink: product.seller.store_link,
            storeName: product.seller.store_name,
            orders: result.orders,
            cartItemKeys: [],
            itemsSnapshot,
            returnUrl: `/product/${product.id}?buyNow=1`,
            draftSnapshot: {
              contactPhone: contactCheck.e164,
              walletPhone: walletCheck.e164,
              network: momoNetwork,
              name: customerName.trim(),
              deliveryMethod,
              deliveryLocation: resolvedLocation,
              deliveryNotes: deliveryNotes.trim(),
              email: emailTrimmed,
              buyerLatitude: buyerPoint?.latitude,
              buyerLongitude: buyerPoint?.longitude,
              escrowEnabled: effectiveEscrow,
            },
          };
          sessionStorage.setItem(
            paymentSessionStorageKey(result.paymentId),
            JSON.stringify(session),
          );
        }

        guestCheckoutAnalytics.trackOnce(result.paymentId, 'payment_initiated', {
          network: result.network,
        });

        onClose();
        router.push(`/pay/${result.paymentId}`);
        return;
      } catch (err: unknown) {
        setError(resolveGuestErrorCopy(err).message);
        setGuestIdempotencyKey(makeQuickIdempotencyKey());
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (!token) {
      setIsSubmitting(false);
      return;
    }

    try {
      const orderPayload = {
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        deliveryMethod,
        deliveryLocation: deliveryMethod === 'PICKUP' ? 'Store Pickup' : deliveryLocation.trim(),
        deliveryNotes: deliveryNotes.trim() ? deliveryNotes.trim() : undefined,
        paymentMethod: paymentMethod === 'PAYSTACK' ? 'PAYSTACK' : 'CASH_ON_DELIVERY',
        addressId: selectedAddressId !== 'new' ? selectedAddressId : undefined,
        buyerLatitude: buyerPoint?.latitude,
        buyerLongitude: buyerPoint?.longitude,
        escrowEnabled: effectiveEscrow,
      };

      const itemsPayload = [
        {
          productId: String(product.id),
          variantId: selectedVariant?.id || null,
          quantity,
        },
      ];

      const result = await orderApi.createOrder(
        token,
        product.seller.store_link,
        itemsPayload,
        orderPayload,
      );

      const orderId = result.orderId || result.id;
      const orderTotal = Number(result.total ?? result.total_amount ?? totalAmount);
      const reference = result.reference;

      if (paymentMethod === 'PAYSTACK' && (result.authorization_url || result.access_code)) {
        setPaymentOrderId(orderId);
        setPaymentOrderNumber(orderId ? orderId.slice(-8).toUpperCase() : '');
        setPaymentOrderTotal(orderTotal);
        setPaymentReference(reference || '');

        const quickEmail =
          user?.email && user.email.includes('@') ? user.email : 'customer@verndly.com';

        await launchPaystackInline({
          email: quickEmail,
          amount: orderTotal,
          reference: reference,
          accessCode: result.access_code,
          authorizationUrl: result.authorization_url,
          onSuccess: async (payRes) => {
            setPaymentModalState('verifying');
            try {
              await orderApi.verifyOrderPayment(token, payRes.reference, orderId);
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

      toast.success('Order placed successfully!');
      setOrderSuccess({ id: orderId, reference });
      setTimeout(() => {
        router.push(`/orders/${orderId}`);
      }, 1200);
    } catch (err: any) {
      setError(err.message || 'Failed to place order. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const imageThumbnail =
    selectedVariant?.image_url || product.image_urls?.[0] || '/placeholder-product.png';

  const variantSummary = selectedVariantAttrs
    ? Object.entries(selectedVariantAttrs)
        .map(([k, v]) => `${k}: ${v}`)
        .join(' · ')
    : selectedVariant?.title;

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[100] flex items-stretch justify-end">
          <MotionDiv
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={() => !isSubmitting && onClose()}
            className="fixed inset-0 bg-black/50"
            aria-hidden="true"
          />

          <MotionDiv
            role="dialog"
            aria-modal="true"
            aria-label="Quick Checkout"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', damping: 32, stiffness: 340 }}
            className="bg-background text-foreground relative z-10 flex h-[100dvh] w-full max-w-[440px] flex-col overflow-hidden border-0 shadow-none sm:rounded-l-3xl"
          >
            <div className="flex shrink-0 items-center justify-between border-0 px-5 pb-3 pt-5 sm:px-6 sm:pt-6">
              <div className="flex items-center gap-2.5">
                <div className="bg-foreground/5 text-foreground flex h-8 w-8 items-center justify-center rounded-full">
                  <ShoppingBag className="h-3.5 w-3.5" />
                </div>
                <div>
                  <h2 className="text-foreground text-sm font-semibold tracking-tight">
                    Quick Checkout
                  </h2>
                  <p className="text-muted text-[11px]">
                    {isGuestMode
                      ? 'Fast Mobile Money · No account needed'
                      : 'Fast 1-step direct purchase'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                aria-label="Close"
                className="bg-surface hover:bg-surface/80 text-foreground rounded-full border-0 p-2 shadow-none transition-colors"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="no-scrollbar flex-1 space-y-4 overflow-y-auto px-5 py-2 sm:px-6">
              <div className="bg-surface flex items-center gap-3.5 rounded-2xl border-0 p-4 shadow-none">
                <img
                  src={imageThumbnail}
                  alt={product.title}
                  className="bg-background h-16 w-16 shrink-0 rounded-xl border-0 object-contain object-center p-1"
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <h3 className="text-foreground line-clamp-2 text-xs font-medium uppercase tracking-tight">
                    {product.title}
                  </h3>
                  {variantSummary && (
                    <p className="text-muted truncate text-[10px] font-normal uppercase tracking-wider">
                      {variantSummary}
                    </p>
                  )}
                  <div className="flex items-center justify-between pt-0.5">
                    <span className="text-primary text-xs font-semibold">
                      GH₵ {unitPrice.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </span>
                    <span className="text-muted text-[10px]">@{product.seller.store_link}</span>
                  </div>
                </div>
              </div>

              <div className="bg-surface flex items-center justify-between rounded-2xl border-0 p-3.5 shadow-none">
                <div className="flex flex-col">
                  <span className="text-foreground text-xs font-medium">Quantity</span>
                  {maxStock !== null && (
                    <span
                      className={`text-[10px] font-medium ${
                        isOutOfStock
                          ? 'text-red-500'
                          : maxStock <= 5
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-muted'
                      }`}
                    >
                      {isOutOfStock ? 'Out of stock' : `${maxStock} available in stock`}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    disabled={quantity <= 1 || isSubmitting || isOutOfStock}
                    className="bg-background hover:bg-background/80 text-foreground flex h-8 w-8 items-center justify-center rounded-xl border-0 shadow-none transition-colors disabled:opacity-40"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <span className="min-w-[20px] text-center text-xs font-semibold">{quantity}</span>
                  <button
                    type="button"
                    onClick={() => {
                      if (maxStock !== null && quantity >= maxStock) {
                        toast.error(`Only ${maxStock} available in stock.`);
                        return;
                      }
                      setQuantity((q) => (maxStock !== null ? Math.min(maxStock, q + 1) : q + 1));
                    }}
                    disabled={
                      isSubmitting || isOutOfStock || (maxStock !== null && quantity >= maxStock)
                    }
                    className="bg-background hover:bg-background/80 text-foreground flex h-8 w-8 items-center justify-center rounded-xl border-0 shadow-none transition-colors disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {error && <Alert variant="error" message={error} onDismiss={() => setError(null)} />}

              {!isAuthenticated && isGuestMode && (
                <div className="bg-surface flex items-center justify-between gap-3 rounded-2xl border-0 px-4 py-3 shadow-none">
                  <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400">
                    <ShieldCheck className="h-4 w-4 shrink-0" />
                    <span className="font-medium">No account needed · Paystack Escrow</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      router.push(
                        `/login?redirect=${encodeURIComponent(`/product/${product.id}?buyNow=1`)}`,
                      );
                    }}
                    className="text-muted hover:text-foreground shrink-0 text-[11px] font-semibold underline underline-offset-2"
                  >
                    Sign in
                  </button>
                </div>
              )}

              {!isAuthenticated && !isGuestMode && (
                <div className="bg-surface space-y-3 rounded-2xl border-0 p-4 shadow-none">
                  <div className="text-foreground flex items-center gap-2 text-xs font-medium">
                    <Lock className="text-primary h-3.5 w-3.5" />
                    <span>Sign in for 1-click checkout</span>
                  </div>
                  <p className="text-muted text-[11px] leading-relaxed">
                    Sign in to track real-time delivery status, view instant digital receipts, and
                    protect your purchase.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      router.push(
                        `/login?redirect=${encodeURIComponent(`/product/${product.id}?buyNow=1`)}`,
                      );
                    }}
                    className="bg-foreground text-background w-full rounded-xl border-0 py-2.5 text-xs font-semibold uppercase tracking-wider shadow-none transition-opacity hover:opacity-90"
                  >
                    Sign In to Continue
                  </button>
                </div>
              )}

              <div className="bg-surface space-y-3 rounded-2xl border-0 p-4 shadow-none">
                <h4 className="text-muted text-[11px] font-semibold uppercase tracking-wider">
                  Recipient Information
                </h4>
                <div className="space-y-2.5">
                  <div>
                    <label className="text-muted mb-1 block text-[10px] font-medium uppercase tracking-wider">
                      Full Name
                    </label>
                    <input
                      type="text"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="e.g. Ama Mensah"
                      disabled={isSubmitting}
                      className="bg-background text-foreground placeholder:text-muted/60 focus:ring-primary/30 h-10 w-full rounded-xl border-0 px-3 text-xs shadow-none focus:outline-none focus:ring-1"
                    />
                  </div>
                  {isGuestMode ? (
                    <>
                      <div>
                        <label className="text-muted mb-1 block text-[10px] font-medium uppercase tracking-wider">
                          Ghana Mobile Number
                        </label>
                        <input
                          type="tel"
                          inputMode="tel"
                          autoComplete="tel-national"
                          value={guestContactPhone}
                          onChange={(e) => setGuestContactPhone(e.target.value)}
                          placeholder="024 123 4567"
                          disabled={isSubmitting}
                          className="bg-background text-foreground placeholder:text-muted/60 focus:ring-primary/30 h-10 w-full rounded-xl border-0 px-3 text-xs shadow-none focus:outline-none focus:ring-1"
                        />
                        {guestContactPhone.trim().length > 0 && !contactCheck.ok && (
                          <p className="mt-1 text-[10px] font-medium text-red-500">
                            {contactCheck.error.message}
                          </p>
                        )}
                        {contactCheck.ok && (
                          <p className="mt-1 text-[10px] text-emerald-600 dark:text-emerald-400">
                            {contactCheck.e164} · SMS receipt &amp; tracking sent here
                          </p>
                        )}
                      </div>

                      {returningPrompt && (
                        <div className="bg-background space-y-2 rounded-xl p-3 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-foreground text-[11px] font-medium">
                              {returningPrompt}
                            </span>
                            {!showOtpLogin && (
                              <button
                                type="button"
                                disabled={otpBusy}
                                onClick={handleRequestLoginOtp}
                                className="text-primary shrink-0 text-[11px] font-semibold underline underline-offset-2 disabled:opacity-50"
                              >
                                {otpBusy ? 'Sending...' : 'Get code'}
                              </button>
                            )}
                          </div>
                          {showOtpLogin && (
                            <div className="space-y-2">
                              {otpSentMessage && (
                                <p className="text-muted text-[10px]">{otpSentMessage}</p>
                              )}
                              <div className="flex gap-2">
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  autoComplete="one-time-code"
                                  maxLength={6}
                                  placeholder="6-digit code"
                                  value={loginOtpCode}
                                  onChange={(e) =>
                                    setLoginOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                                  }
                                  className="bg-surface text-foreground h-9 flex-1 rounded-lg px-3 text-xs tracking-widest focus:outline-none"
                                />
                                <button
                                  type="button"
                                  disabled={otpBusy || loginOtpCode.length !== 6}
                                  onClick={handleVerifyLoginOtp}
                                  className="bg-foreground text-background rounded-lg px-3 text-[11px] font-semibold disabled:opacity-50"
                                >
                                  Sign in
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      <label className="text-muted flex cursor-pointer items-center gap-2 text-[11px]">
                        <input
                          type="checkbox"
                          checked={useDifferentWallet}
                          onChange={(e) => {
                            setUseDifferentWallet(e.target.checked);
                            setNetworkManuallyChosen(false);
                          }}
                          disabled={isSubmitting}
                          className="accent-primary h-3.5 w-3.5 rounded"
                        />
                        Pay with a different Mobile Money number
                      </label>

                      {useDifferentWallet && (
                        <div>
                          <label className="text-muted mb-1 block text-[10px] font-medium uppercase tracking-wider">
                            Mobile Money Wallet Number
                          </label>
                          <input
                            type="tel"
                            inputMode="tel"
                            value={guestWalletPhone}
                            onChange={(e) => setGuestWalletPhone(e.target.value)}
                            placeholder="050 123 4567"
                            disabled={isSubmitting}
                            className="bg-background text-foreground placeholder:text-muted/60 focus:ring-primary/30 h-10 w-full rounded-xl border-0 px-3 text-xs shadow-none focus:outline-none focus:ring-1"
                          />
                          {guestWalletPhone.trim().length > 0 && !walletCheck.ok && (
                            <p className="mt-1 text-[10px] font-medium text-red-500">
                              {walletCheck.error.message}
                            </p>
                          )}
                        </div>
                      )}

                      <div>
                        <label className="text-muted mb-1 block text-[10px] font-medium uppercase tracking-wider">
                          Email for Receipt (Optional)
                        </label>
                        <input
                          type="email"
                          autoComplete="email"
                          value={guestEmail}
                          onChange={(e) => setGuestEmail(e.target.value)}
                          placeholder="you@example.com"
                          disabled={isSubmitting}
                          className="bg-background text-foreground placeholder:text-muted/60 focus:ring-primary/30 h-10 w-full rounded-xl border-0 px-3 text-xs shadow-none focus:outline-none focus:ring-1"
                        />
                      </div>
                    </>
                  ) : (
                    <div>
                      <div className="mb-1 flex items-center justify-between">
                        <label className="text-muted block text-[10px] font-medium uppercase tracking-wider">
                          Phone Number (Mobile Money / SMS)
                        </label>
                        <span
                          className={`font-mono text-[10px] font-medium tracking-wide ${
                            customerPhone.length === 10
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-muted'
                          }`}
                        >
                          {customerPhone.length}/10 digits
                        </span>
                      </div>
                      <input
                        type="tel"
                        inputMode="numeric"
                        onKeyDown={(e) => guardPhoneKeyDown(e)}
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(sanitizePhoneNumber(e.target.value))}
                        placeholder="e.g. 0244123456"
                        disabled={isSubmitting}
                        className="bg-background text-foreground placeholder:text-muted/60 focus:ring-primary/30 h-10 w-full rounded-xl border-0 px-3 text-xs shadow-none focus:outline-none focus:ring-1"
                      />
                      <p className="text-muted/70 mt-1 text-[10px]">
                        Must be strictly 10 digits for rider contact &amp; MoMo SMS
                      </p>
                    </div>
                  )}
                </div>
              </div>

              <div className="bg-surface space-y-3 rounded-2xl border-0 p-4 shadow-none">
                <h4 className="text-muted text-[11px] font-semibold uppercase tracking-wider">
                  Delivery Method
                </h4>
                <div
                  className={`grid gap-2 ${
                    offersPickup(fulfillmentMode) && offersDelivery(fulfillmentMode)
                      ? 'grid-cols-2'
                      : 'grid-cols-1'
                  }`}
                >
                  {offersDelivery(fulfillmentMode) && (
                    <button
                      type="button"
                      onClick={() => setDeliveryMethod('DELIVERY')}
                      disabled={isSubmitting}
                      className={`rounded-xl border-0 p-3 text-left shadow-none transition-colors ${
                        deliveryMethod === 'DELIVERY'
                          ? 'bg-foreground text-background font-medium'
                          : 'bg-background text-muted hover:text-foreground'
                      }`}
                    >
                      <div className="mb-1 flex items-center gap-2">
                        <Truck className="h-3.5 w-3.5" />
                        <span className="text-xs">Doorstep</span>
                      </div>
                      <p className="text-[10px] opacity-75">Dispatch to address</p>
                    </button>
                  )}

                  {offersPickup(fulfillmentMode) && (
                    <button
                      type="button"
                      onClick={() => setDeliveryMethod('PICKUP')}
                      disabled={isSubmitting}
                      className={`rounded-xl border-0 p-3 text-left shadow-none transition-colors ${
                        deliveryMethod === 'PICKUP'
                          ? 'bg-foreground text-background font-medium'
                          : 'bg-background text-muted hover:text-foreground'
                      }`}
                    >
                      <div className="mb-1 flex items-center gap-2">
                        <Store className="h-3.5 w-3.5" />
                        <span className="text-xs">Pickup</span>
                      </div>
                      <p className="text-[10px] opacity-75">Collect at store</p>
                    </button>
                  )}
                </div>

                {deliveryMethod === 'DELIVERY' && (
                  <div className="space-y-2.5 pt-1">
                    {savedAddresses.length > 0 && (
                      <Select
                        label="Saved Address"
                        value={selectedAddressId}
                        onChange={(val) => handleSelectSavedAddress(val)}
                        options={[
                          ...savedAddresses.map((addr) => ({
                            value: addr.id,
                            label: `${addr.label ? `[${addr.label}] ` : ''}${addr.street}, ${addr.city}`,
                          })),
                          { value: 'new', label: '+ Use another address' },
                        ]}
                        size="sm"
                      />
                    )}

                    <OpenStreetMapLocationPicker
                      value={deliveryMapLocation}
                      onChange={handleMapLocationChange}
                      disabled={isSubmitting}
                      compact
                      showLandmarkOption={false}
                      label="Delivery Location"
                      helperText="Search places in Ghana or use your current location."
                    />
                    <DeliveryReachNote reach={reach} checking={checking} />

                    <div>
                      <label className="text-muted mb-1 block text-[10px] font-medium uppercase tracking-wider">
                        Delivery Instructions (Optional)
                      </label>
                      <input
                        type="text"
                        value={deliveryNotes}
                        onChange={(e) => setDeliveryNotes(e.target.value)}
                        placeholder="e.g. Call before arrival, leave with security"
                        disabled={isSubmitting}
                        className="bg-background text-foreground placeholder:text-muted/60 focus:ring-primary/30 h-10 w-full rounded-xl border-0 px-3 text-xs shadow-none focus:outline-none focus:ring-1"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="bg-surface space-y-3 rounded-2xl border-0 p-4 shadow-none">
                {isGuestMode ? (
                  <>
                    <div className="flex items-center justify-between">
                      <h4 className="text-muted text-[11px] font-semibold uppercase tracking-wider">
                        Mobile Money Network
                      </h4>
                      <span className="text-muted text-[10px]">Tap to change if ported</span>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {GUEST_NETWORK_OPTIONS.map((net) => {
                        const selected = momoNetwork === net.id;
                        return (
                          <button
                            key={net.id}
                            type="button"
                            disabled={isSubmitting}
                            onClick={() => {
                              setMomoNetwork(net.id);
                              setNetworkManuallyChosen(true);
                            }}
                            className={`flex flex-col items-center justify-center rounded-xl border-0 px-2 py-2.5 text-center shadow-none transition-colors ${
                              selected
                                ? 'bg-foreground text-background font-medium'
                                : 'bg-background text-muted hover:text-foreground'
                            }`}
                          >
                            <Smartphone className="mb-1 h-3.5 w-3.5" />
                            <span className="text-[11px] font-semibold leading-tight">
                              {net.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </>
                ) : (
                  <>
                    <h4 className="text-muted text-[11px] font-semibold uppercase tracking-wider">
                      Payment Method
                    </h4>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('PAYSTACK')}
                        disabled={isSubmitting}
                        className={`rounded-xl border-0 p-3 text-left shadow-none transition-colors ${
                          paymentMethod === 'PAYSTACK'
                            ? 'bg-foreground text-background font-medium'
                            : 'bg-background text-muted hover:text-foreground'
                        }`}
                      >
                        <div className="mb-1 flex items-center gap-2">
                          <CreditCard className="h-3.5 w-3.5" />
                          <span className="text-xs">Paystack</span>
                        </div>
                        <p className="text-[10px] opacity-75">MoMo &amp; Card</p>
                      </button>

                      <button
                        type="button"
                        onClick={() => setPaymentMethod('CASH')}
                        disabled={isSubmitting}
                        className={`rounded-xl border-0 p-3 text-left shadow-none transition-colors ${
                          paymentMethod === 'CASH'
                            ? 'bg-foreground text-background font-medium'
                            : 'bg-background text-muted hover:text-foreground'
                        }`}
                      >
                        <div className="mb-1 flex items-center gap-2">
                          <Banknote className="h-3.5 w-3.5" />
                          <span className="text-xs">Cash on Delivery</span>
                        </div>
                        <p className="text-[10px] opacity-75">Pay on receipt</p>
                      </button>
                    </div>
                  </>
                )}

                {isOnlinePayment && (
                  <EscrowProtectionToggle
                    enabled={escrowEnabled}
                    onChange={setEscrowEnabled}
                    baseAmount={baseAmount}
                    canOptOut={storeVerified}
                    disabled={isSubmitting}
                    compact
                  />
                )}
              </div>

              <div className="bg-surface space-y-2.5 rounded-2xl border-0 p-4 text-xs shadow-none">
                <div className="text-muted flex justify-between">
                  <span>Items Subtotal</span>
                  <span className="text-foreground font-medium">
                    GH₵ {subtotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                  </span>
                </div>
                <div className="text-muted flex justify-between gap-3">
                  <span>Delivery</span>
                  <span
                    className={`text-right font-medium ${
                      deliveryQuote.amount === 0 && deliveryQuote.ready
                        ? 'text-emerald-600'
                        : 'text-foreground'
                    }`}
                  >
                    {deliveryQuote.ready
                      ? `${deliveryQuote.label} · GH₵ ${deliveryQuote.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}`
                      : deliveryQuote.label}
                  </span>
                </div>
                {isOnlinePayment && (
                  <div className="text-muted flex justify-between gap-3">
                    <span>Escrow Protection ({ESCROW_FEE_PERCENT}%)</span>
                    <span
                      className={`font-medium ${
                        effectiveEscrow ? 'text-foreground' : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {effectiveEscrow
                        ? `GH₵ ${escrowFee.toLocaleString('en-US', { minimumFractionDigits: 2 })}`
                        : 'GH₵ 0.00 (Direct Pay)'}
                    </span>
                  </div>
                )}
                <div className="border-border/20 text-foreground flex items-center justify-between border-t pt-2 text-sm font-semibold">
                  <span>Total to Pay</span>
                  <span className="text-base font-bold">
                    GH₵ {totalAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                  </span>
                </div>
              </div>
            </div>

            <div className="bg-background shrink-0 border-0 px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 shadow-none sm:px-6 sm:pb-6 sm:pt-4">
              <button
                type="button"
                onClick={handleSubmit}
                disabled={isSubmitting}
                className="bg-foreground text-background flex h-14 w-full items-center justify-center gap-2 rounded-2xl border-0 text-xs font-semibold uppercase tracking-wider shadow-none transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {isSubmitting ? (
                  <>
                    <Spinner size="sm" className="text-background" />
                    <span>{isGuestMode ? 'Sending MoMo prompt...' : 'Processing Order...'}</span>
                  </>
                ) : isGuestMode ? (
                  <>
                    <span>
                      Pay GH₵ {totalAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })}{' '}
                      with Mobile Money
                    </span>
                    <ArrowRight className="h-4 w-4" />
                  </>
                ) : paymentMethod === 'PAYSTACK' ? (
                  <>
                    <span>
                      Pay GH₵ {totalAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })}{' '}
                      Now
                    </span>
                    <ArrowRight className="h-4 w-4" />
                  </>
                ) : (
                  <>
                    <span>
                      Confirm Order · GH₵{' '}
                      {totalAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </span>
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </div>
          </MotionDiv>
        </div>
      )}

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
    </AnimatePresence>
  );
}
