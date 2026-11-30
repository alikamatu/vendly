'use client';

import React, { useRef, useState } from 'react';
import { motion, HTMLMotionProps } from 'framer-motion';
import { ShoppingCart, ExternalLink, Check, Heart, Sparkles } from 'lucide-react';
import Link from 'next/link';
import Card from '@/components/ui/Card';
import { useCart } from '@/lib/contexts/cart-context';
import { useFavorites } from '@/lib/contexts/favorite-context';
import { useAuth } from '@/lib/contexts/auth-context';
import { isOwnStore } from '@/lib/utils/ownership';
import { getProductPath } from '@/lib/product-slug';
import { productApi } from '@/lib/api/product';
import { toast } from 'sonner';
import CardVariantChooser from '@/components/products/CardVariantChooser';
import type { VariantChoice } from '@/components/product-detail/VariantChoiceModal';
import {
  needsVariantChoice,
  normalizeChoiceVariants,
  type ProductVariant,
} from '@/components/product-detail/VariantPicker';

const MotionButton = motion.button as any;
const MotionSpan = motion.span as any;
const MotionDiv = motion.div as any;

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

export default function ProductCard({ product, index }: ProductCardProps) {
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
  const storeAcceptsOrders =
    product.seller?.can_receive_orders !== false && product.seller?.is_seller_verified !== false;
  const favorited = isFavorited(String(product.id));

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
    if (product.video_url && videoRef.current) {
      videoRef.current.currentTime = 0;
      const playPromise = videoRef.current.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise.catch(() => {
          // Autoplay might be blocked; fail silently
        });
      }
    }
  };

  const handleMouseLeave = () => {
    setIsHovered(false);
    if (product.video_url && videoRef.current) {
      videoRef.current.pause();
      videoRef.current.currentTime = 0;
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.4, delay: index * 0.05 }}
      className="break-inside-avoid"
    >
      <Card
        className="group relative overflow-hidden rounded-[2rem] border-0 bg-transparent p-0 shadow-none"
        hoverEffect={false}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
      >
        <div className="group/media relative">
          <Link href={getProductPath(product)} className="block">
            <div className="relative w-full overflow-hidden rounded-[1.5rem]">
              {product.video_url ? (
                <video
                  ref={videoRef}
                  src={product.video_url}
                  autoPlay
                  muted
                  loop
                  playsInline
                  preload="auto"
                  className="h-auto w-full object-cover"
                />
              ) : (
                <img
                  src={
                    previewImage
                      ? previewImage
                      : !imageError && product.image_urls?.[0]
                        ? product.image_urls[0]
                        : '/placeholder-product.png'
                  }
                  alt={product.title}
                  onError={() => setImageError(true)}
                  className={`h-auto w-full object-cover transition-transform duration-700 ${
                    choiceOpen ? '' : 'group-hover:scale-105'
                  }`}
                />
              )}
              {product.is_featured && (
                <div className="absolute left-4 top-4 z-20">
                  <motion.div
                    initial={{ opacity: 0, x: -10 }}
                    animate={{ opacity: 1, x: 0 }}
                    className="flex items-center gap-1.5 rounded-full border-0 bg-red-600 px-3 py-1.5 text-[9px] font-normal uppercase tracking-wider text-white shadow-none"
                  >
                    <Sparkles size={12} className="fill-current text-white" />
                    Hot Sale
                  </motion.div>
                </div>
              )}
              {(() => {
                const d = computeDiscount(product.price, product.original_price);
                if (d == null) return null;
                return (
                  <div
                    className={`absolute ${product.is_featured ? 'top-12' : 'top-4'} left-4 z-20`}
                  >
                    <motion.div
                      initial={{ opacity: 0, scale: 0.8 }}
                      animate={{ opacity: 1, scale: 1 }}
                      className="rounded-full border-0 bg-emerald-600 px-2.5 py-1.5 text-[10px] font-medium uppercase tracking-wider text-white shadow-none"
                    >
                      −{d}%
                    </motion.div>
                  </div>
                );
              })()}
              <div className="absolute inset-0 bg-black/10 opacity-0 transition-opacity duration-300 group-hover:opacity-100" />
            </div>
          </Link>

          <div
            className={`pointer-events-auto absolute bottom-3 left-3 z-30 flex items-center gap-1.5 transition-all duration-300 ease-out ${
              choiceOpen
                ? 'pointer-events-none opacity-0'
                : isHovered
                  ? 'translate-y-0 opacity-100'
                  : 'opacity-100 group-hover/media:translate-y-0 group-hover:translate-y-0 group-hover/media:opacity-100 group-hover:opacity-100 sm:translate-y-2 sm:opacity-0'
            }`}
          >
            {!isOwnProduct && storeAcceptsOrders && (
              <MotionButton
                type="button"
                aria-label="Add to cart"
                disabled={resolvingChoice}
                onClick={handleAddToCart}
                whileHover={{ scale: 1.08 }}
                whileTap={{ scale: 0.92 }}
                transition={{ type: 'spring', stiffness: 400, damping: 20 }}
                className={`flex items-center justify-center rounded-full border-0 p-2 shadow-none transition-all duration-200 sm:p-2.5 ${
                  added
                    ? 'bg-emerald-600 text-white'
                    : 'bg-surface hover:bg-surface/85 text-foreground'
                }`}
              >
                {added ? (
                  <MotionSpan
                    key="checked"
                    initial={{ scale: 0, rotate: -20 }}
                    animate={{ scale: 1, rotate: 0 }}
                    transition={{ type: 'spring', stiffness: 500, damping: 15 }}
                  >
                    <Check className="h-3.5 w-3.5 stroke-[2.5] text-white" />
                  </MotionSpan>
                ) : (
                  <MotionSpan key="cart" initial={{ scale: 0.8 }} animate={{ scale: 1 }}>
                    <ShoppingCart className="text-foreground h-3.5 w-3.5" />
                  </MotionSpan>
                )}
              </MotionButton>
            )}

            <MotionButton
              type="button"
              aria-label={favorited ? 'Remove from favorites' : 'Save to favorites'}
              onClick={handleToggleFavorite}
              whileHover={{ scale: 1.08 }}
              whileTap={{ scale: 0.92 }}
              transition={{ type: 'spring', stiffness: 400, damping: 20 }}
              className={`flex items-center justify-center rounded-full border-0 p-2 shadow-none transition-all duration-200 sm:p-2.5 ${
                favorited
                  ? 'bg-rose-500 text-white'
                  : 'bg-surface hover:bg-surface/85 text-foreground hover:text-rose-500'
              }`}
            >
              <MotionDiv
                animate={favorited ? { scale: [1, 1.25, 1] } : { scale: 1 }}
                transition={{ duration: 0.3 }}
              >
                <Heart
                  className={`h-3.5 w-3.5 transition-colors ${
                    favorited
                      ? 'fill-white text-white'
                      : 'text-foreground group-hover/fav:text-rose-500'
                  }`}
                />
              </MotionDiv>
            </MotionButton>
          </div>
        </div>

        <div className="space-y-1.5 px-2.5 pb-3 pt-2.5 sm:px-3">
          <div className="flex items-start justify-between gap-4">
            <h3 className="text-foreground line-clamp-1 flex-1 text-xs capitalize tracking-tight">
              {product.title}
            </h3>
            <div className="flex flex-col items-end leading-tight">
              <span className="text-primary text-xs text-red-500">
                GH₵{parseFloat(product.price).toLocaleString()}
              </span>
              {product.original_price != null &&
                computeDiscount(product.price, product.original_price) != null && (
                  <span className="text-muted-foreground text-[10px] line-through">
                    GH₵{Number(product.original_price).toLocaleString()}
                  </span>
                )}
            </div>
          </div>

          <div className="flex items-center gap-2 pt-1">
            <div className="border-border/50 h-5 w-5 overflow-hidden rounded-full border">
              {product.seller.logo_url && !logoError ? (
                <img
                  src={product.seller.logo_url}
                  alt={product.seller.store_name}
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
              <span className="bg-amber-500/12 ml-auto shrink-0 rounded-full px-2 py-0.5 text-[9px] font-semibold text-amber-600 dark:text-amber-400">
                Pending verification
              </span>
            )}
          </div>
        </div>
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
      </Card>
    </motion.div>
  );
}
