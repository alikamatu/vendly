'use client';

import React, { useRef, useState } from 'react';
import { ShoppingCart, Check, Heart, Sparkles } from 'lucide-react';
import Link from 'next/link';
import Card from '@/components/ui/Card';
import { useCart } from '@/lib/contexts/cart-context';
import { useFavorites } from '@/lib/contexts/favorite-context';
import { useAuth } from '@/lib/contexts/auth-context';
import { isOwnStore } from '@/lib/utils/ownership';
import { getProductPath } from '@/lib/product-slug';
import { productApi } from '@/lib/api/product';
import { cloudinaryImage, cloudinaryVideoPoster } from '@/lib/cloudinary-url';
import { toast } from 'sonner';
import CardVariantChooser from '@/components/products/CardVariantChooser';
import type { VariantChoice } from '@/components/product-detail/VariantChoiceModal';
import {
  needsVariantChoice,
  normalizeChoiceVariants,
  type ProductVariant,
} from '@/components/product-detail/VariantPicker';

interface ProductCardProps {
  product: {
    id: string;
    title: string;
    price: string;
    original_price?: string | number | null;
    quantity_available?: number | null;
    image_urls: string[];
    video_url?: string | null;
    is_featured?: boolean;
    seller: {
      store_name: string;
      logo_url?: string;
      store_link: string;
      is_verified?: boolean;
      is_seller_verified?: boolean;
      is_shop_open?: boolean;
      shop_closed_message?: string | null;
      shop_reopens_at?: string | null;
      can_receive_orders?: boolean;
    };
    variants?: ProductVariant[];
    attributes?: Record<string, unknown> | null;
  };
  index: number;
}

function computeDiscount(price: string | number, original?: string | number | null) {
  if (original == null) return null;
  const o = Number(original);
  const p = Number(price);
  if (!Number.isFinite(o) || !Number.isFinite(p) || o <= p || o <= 0) return null;
  return Math.round(((o - p) / o) * 100);
}

const EMPTY_CAPTIONS_TRACK = 'data:text/vtt;charset=utf-8,WEBVTT%0A%0A';

export default function ProductCard({ product }: ProductCardProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const { addItem } = useCart();
  const { user } = useAuth();
  const { toggleFavorite, isFavorited } = useFavorites();
  const [added, setAdded] = useState(false);
  const [resolvingChoice, setResolvingChoice] = useState(false);
  const [choiceOpen, setChoiceOpen] = useState(false);
  const [choiceVariants, setChoiceVariants] = useState<ProductVariant[]>([]);
  const [choiceAttributes, setChoiceAttributes] = useState<Record<string, unknown> | null>(null);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [isHovered, setIsHovered] = useState(false);
  const [imageError, setImageError] = useState(false);
  const [logoError, setLogoError] = useState(false);

  const isOwnProduct = isOwnStore(user, product.seller);
  const isShopClosed = product.seller?.is_shop_open === false;
  const storeAcceptsOrders =
    product.seller?.can_receive_orders !== false &&
    product.seller?.is_seller_verified !== false &&
    !isShopClosed;
  const favorited = isFavorited(String(product.id));
  const discount = computeDiscount(product.price, product.original_price);

  const rawImage = previewImage
    ? previewImage
    : !imageError && product.image_urls?.[0]
      ? product.image_urls[0]
      : product.video_url
        ? cloudinaryVideoPoster(product.video_url, 480)
        : '/placeholder-product.png';

  const optimizedSrc =
    rawImage === '/placeholder-product.png' ? rawImage : cloudinaryImage(rawImage, 480);

  const optimizedLogo = product.seller.logo_url
    ? cloudinaryImage(product.seller.logo_url, 48, 48)
    : null;

  const handleToggleFavorite = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    toggleFavorite(String(product.id));
    toast.success(favorited ? 'Removed from favorites' : 'Saved to favorites');
  };

  const placeInCart = (choice?: {
    variantId?: string | null;
    label?: string | null;
    price?: string | null;
    maxStock?: number | null;
    imageUrl?: string | null;
  }) => {
    const price = choice?.price
      ? String(choice.price)
      : typeof product.price === 'number'
        ? String(product.price)
        : (product.price ?? '0');
    const addedOk = addItem({
      productId: String(product.id),
      variantId: choice?.variantId ?? null,
      variantLabel: choice?.label ?? null,
      title: product.title,
      price,
      imageUrl: choice?.imageUrl || product.image_urls?.[0] || '/placeholder-product.png',
      videoUrl: product.video_url,
      maxStock:
        typeof choice?.maxStock === 'number'
          ? choice.maxStock
          : typeof product.quantity_available === 'number'
            ? product.quantity_available
            : null,
      storeLink: product.seller.store_link ?? '',
      storeName: product.seller.store_name ?? 'Store',
      logoUrl: product.seller.logo_url ?? null,
    });
    if (addedOk) {
      setAdded(true);
      toast.success('Added to cart');
      setTimeout(() => setAdded(false), 1800);
    }
  };

  const handleAddToCart = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (isOwnProduct) {
      toast.error('You cannot purchase your own product.');
      return;
    }
    if (!storeAcceptsOrders) {
      toast.error('This store is pending seller verification and cannot receive orders yet.');
      return;
    }
    let variants = normalizeChoiceVariants(product.variants);
    let attributes = product.attributes ?? null;
    if (product.variants == null || attributes == null) {
      setResolvingChoice(true);
      try {
        const full = await productApi.getProductById(String(product.id));
        if (product.variants == null) variants = normalizeChoiceVariants(full?.variants);
        attributes =
          full?.attributes && typeof full.attributes === 'object' ? full.attributes : attributes;
      } catch {
        if (product.variants == null) variants = [];
      } finally {
        setResolvingChoice(false);
      }
    }
    if (needsVariantChoice(variants, attributes)) {
      setChoiceVariants(variants);
      setChoiceAttributes(attributes);
      setChoiceOpen(true);
      return;
    }
    const only = variants.length === 1 ? variants[0] : undefined;
    placeInCart(
      only
        ? {
            variantId: only.id,
            price: only.price,
            maxStock: only.quantity_available,
            imageUrl: only.image_url,
          }
        : undefined,
    );
  };

  const handleChoiceConfirm = (choice: VariantChoice) => {
    setChoiceOpen(false);
    setPreviewImage(null);
    placeInCart({
      variantId: choice.variant.id || null,
      label: choice.label,
      price: choice.price,
      maxStock: choice.variant.quantity_available,
      imageUrl: choice.variant.image_url,
    });
  };

  const handleMouseEnter = () => {
    setIsHovered(true);
  };

  const handleMouseLeave = () => {
    setIsHovered(false);
    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.currentTime = 0;
    }
  };

  return (
    <div className="break-inside-avoid">
      <Card
        className="group relative overflow-hidden rounded-[2rem] border-0 bg-transparent p-0 shadow-none"
        hoverEffect={false}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
      >
        <div className="group/media relative">
          <Link href={getProductPath(product)} aria-label={product.title} className="block">
            <div className="bg-surface relative w-full overflow-hidden rounded-[1.5rem]">
              {/* Lazy poster image loads immediately at ~15–40 KiB; MP4 video only streams on hover */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={optimizedSrc || '/placeholder-product.png'}
                alt={product.title}
                width={480}
                height={600}
                loading="lazy"
                decoding="async"
                onError={() => setImageError(true)}
                className={`h-auto w-full object-contain object-center transition-transform duration-500 ${
                  choiceOpen ? '' : 'group-hover:scale-[1.04]'
                }`}
              />
              {product.video_url && isHovered && !choiceOpen && (
                <video
                  ref={videoRef}
                  src={product.video_url}
                  autoPlay
                  muted
                  loop
                  playsInline
                  preload="none"
                  aria-hidden="true"
                  className="absolute inset-0 h-full w-full object-cover"
                >
                  <track kind="captions" src={EMPTY_CAPTIONS_TRACK} label="No dialogue" default />
                </video>
              )}

              {product.is_featured && (
                <div className="absolute left-3 top-3 z-20">
                  <div className="flex items-center gap-1.5 rounded-full border-0 bg-red-700 px-3 py-1 text-[10px] font-medium uppercase tracking-wider text-white">
                    <Sparkles size={11} className="fill-current text-white" aria-hidden="true" />
                    Hot Sale
                  </div>
                </div>
              )}

              {discount != null && (
                <div className={`absolute ${product.is_featured ? 'top-11' : 'top-3'} left-3 z-20`}>
                  <div className="rounded-full border-0 bg-emerald-700 px-2.5 py-1 text-[10px] font-medium uppercase tracking-wider text-white">
                    −{discount}%
                  </div>
                </div>
              )}

              <div className="pointer-events-none absolute inset-0 bg-black/10 opacity-0 transition-opacity duration-300 group-hover:opacity-100" />
            </div>
          </Link>

          <div
            className={`pointer-events-auto absolute bottom-3 left-3 z-30 flex items-center gap-1.5 transition-all duration-200 ease-out ${
              choiceOpen
                ? 'pointer-events-none opacity-0'
                : isHovered
                  ? 'translate-y-0 opacity-100'
                  : 'opacity-100 group-hover/media:translate-y-0 group-hover:translate-y-0 group-hover/media:opacity-100 group-hover:opacity-100 sm:translate-y-2 sm:opacity-0'
            }`}
          >
            {!isOwnProduct && storeAcceptsOrders && (
              <button
                type="button"
                aria-label={`Add ${product.title} to cart`}
                disabled={resolvingChoice}
                onClick={handleAddToCart}
                className={`flex items-center justify-center rounded-full border-0 p-2 shadow-none transition-transform duration-150 hover:scale-105 active:scale-95 sm:p-2.5 ${
                  added
                    ? 'bg-emerald-700 text-white'
                    : 'bg-surface hover:bg-surface/85 text-foreground'
                }`}
              >
                {added ? (
                  <Check className="h-3.5 w-3.5 stroke-[2.5] text-white" aria-hidden="true" />
                ) : (
                  <ShoppingCart className="text-foreground h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
            )}

            <button
              type="button"
              aria-label={
                favorited
                  ? `Remove ${product.title} from favorites`
                  : `Save ${product.title} to favorites`
              }
              onClick={handleToggleFavorite}
              className={`flex items-center justify-center rounded-full border-0 p-2 shadow-none transition-transform duration-150 hover:scale-105 active:scale-95 sm:p-2.5 ${
                favorited
                  ? 'bg-rose-600 text-white'
                  : 'bg-surface hover:bg-surface/85 text-foreground hover:text-rose-600'
              }`}
            >
              <Heart
                aria-hidden="true"
                className={`h-3.5 w-3.5 transition-colors ${
                  favorited ? 'fill-white text-white' : 'text-foreground'
                }`}
              />
            </button>
          </div>
        </div>

        <div className="space-y-1.5 px-2.5 pb-3 pt-2.5 sm:px-3">
          <div className="flex items-start justify-between gap-4">
            <h3 className="text-foreground line-clamp-1 flex-1 text-xs capitalize tracking-tight">
              {product.title}
            </h3>
            <div className="flex flex-col items-end leading-tight">
              <span className="text-xs font-medium text-red-600 dark:text-red-400">
                GH₵{parseFloat(product.price).toLocaleString()}
              </span>
              {product.original_price != null && discount != null && (
                <span className="text-muted text-[10px] line-through">
                  GH₵{Number(product.original_price).toLocaleString()}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 pt-1">
            <div className="border-border/50 h-5 w-5 shrink-0 overflow-hidden rounded-full border">
              {optimizedLogo && !logoError ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={optimizedLogo}
                  alt=""
                  width={20}
                  height={20}
                  loading="lazy"
                  decoding="async"
                  onError={() => setLogoError(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-[8px] font-normal uppercase">
                  {product.seller.store_name?.[0] || '?'}
                </div>
              )}
            </div>
            <p className="text-muted truncate text-[10px]">@{product.seller.store_link}</p>
            {!storeAcceptsOrders && (
              <span className="bg-amber-500/12 ml-auto shrink-0 rounded-full px-2 py-0.5 text-[9px] font-semibold text-amber-700 dark:text-amber-400">
                {isShopClosed ? 'Shop closed' : 'Pending verification'}
              </span>
            )}
          </div>
        </div>

        {choiceOpen && (
          <CardVariantChooser
            open={choiceOpen}
            onClose={() => {
              setChoiceOpen(false);
              setPreviewImage(null);
            }}
            price={product.price}
            variants={choiceVariants}
            attributes={choiceAttributes}
            onPreview={setPreviewImage}
            onConfirm={handleChoiceConfirm}
          />
        )}
      </Card>
    </div>
  );
}
