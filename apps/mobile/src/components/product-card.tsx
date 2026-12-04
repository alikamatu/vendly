import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { fadeInUp, IconCircleButton, SpringPressable } from '@/components/motion';
import { useThemeColors } from '@/components/ui';
import { VariantSheet, type VariantSelectionResult } from '@/components/variant-sheet';
import { useFavorites } from '@/hooks/use-favorites';
import { productApi, type Product, type ProductVariant } from '@/lib/api';
import { discountPercent, formatPrice } from '@/lib/format';
import { hapticSelect, hapticSuccess } from '@/lib/haptics';
import { ratioFor, rememberRatio } from '@/lib/image-ratio';
import { needsVariantChoice, normalizeChoiceVariants } from '@/lib/variants';
import { useCart } from '@/providers/cart-provider';

/**
 * Minimal web-matching ProductCard:
 * - Edge-to-edge `contentFit="cover"` keeping natural Pinterest aspect ratio
 * - Zero borders, zero card boxes, smooth staggered entrance + spring press
 * - Minimal footer: title + red price row, `@store_link` below
 */
export function ProductCard({ product, index = 0 }: { product: Product; index?: number }) {
  const router = useRouter();
  const { isFavorite, toggle } = useFavorites();
  const { addItem } = useCart();
  const colors = useThemeColors();
  const [justAdded, setJustAdded] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [choiceOpen, setChoiceOpen] = useState(false);
  const [choiceVariants, setChoiceVariants] = useState<ProductVariant[]>([]);
  const [choiceAttrs, setChoiceAttrs] = useState<Record<string, unknown> | null>(null);

  const imageUrl = product.image_urls?.[0];
  const [heightRatio, setHeightRatio] = useState(() => ratioFor(imageUrl, product.id));

  const fav = isFavorite(product.id);
  const discount = discountPercent(product.price, product.original_price);
  const soldOut = product.quantity_available <= 0;
  const shopClosed = product.seller?.is_shop_open === false;
  const canOrder =
    !soldOut &&
    !shopClosed &&
    product.seller?.can_receive_orders !== false &&
    product.seller?.is_seller_verified !== false;
  const storeLink = product.seller?.store_link;
  const storeName = product.seller?.store_name || storeLink || 'Verndly Seller';

  function placeInCart(choice?: VariantSelectionResult) {
    addItem(
      {
        productId: product.id,
        variantId: choice?.variantId ?? null,
        variantLabel: choice?.label ?? null,
        title: product.title,
        price: choice?.price ?? String(product.price),
        imageUrl: choice?.imageUrl || imageUrl || '',
        storeLink: storeLink || 'vendor',
        storeName,
        logoUrl: product.seller?.logo_url ?? null,
      },
      1,
    );
    hapticSuccess();
    setJustAdded(true);
    setTimeout(() => setJustAdded(false), 1500);
  }

  async function handleQuickAdd(e: any) {
    e?.stopPropagation?.();
    e?.preventDefault?.();
    if (!canOrder || resolving) return;

    let variants = normalizeChoiceVariants(product.variants);
    let attrs = product.attributes ?? null;

    if (product.variants == null || attrs == null) {
      setResolving(true);
      try {
        const full = await productApi.byId(product.id);
        if (product.variants == null) variants = normalizeChoiceVariants(full?.variants);
        attrs = full?.attributes && typeof full.attributes === 'object' ? full.attributes : attrs;
      } catch {
        // fallback to direct add
      } finally {
        setResolving(false);
      }
    }

    if (needsVariantChoice(variants, attrs)) {
      hapticSelect();
      setChoiceVariants(variants);
      setChoiceAttrs(attrs);
      setChoiceOpen(true);
      return;
    }

    const only = variants.length === 1 ? variants[0] : undefined;
    placeInCart(
      only
        ? {
            variantId: only.id,
            label: null,
            price: only.price ?? String(product.price),
            imageUrl: only.image_url ?? imageUrl ?? null,
          }
        : undefined,
    );
  }

  function handleToggleFav(e: any) {
    e?.stopPropagation?.();
    e?.preventDefault?.();
    toggle(product.id);
  }

  function handleOpenStore(e: any) {
    e?.stopPropagation?.();
    e?.preventDefault?.();
    if (storeLink) {
      hapticSelect();
      router.push({ pathname: '/store/[slug]', params: { slug: storeLink } });
    }
  }

  return (
    <Animated.View entering={fadeInUp(Math.min(index, 8) * 40, 12)}>
      <SpringPressable
        scaleTo={0.975}
        onPress={() => {
          hapticSelect();
          router.push({ pathname: '/product/[id]', params: { id: product.id } });
        }}
      >
        {/* Edge-to-edge natural aspect ratio cover image */}
        <View
          style={{
            aspectRatio: 1 / heightRatio,
            borderRadius: 24,
            overflow: 'hidden',
            backgroundColor: colors.surface,
            position: 'relative',
          }}
        >
          {imageUrl ? (
            <Image
              source={{ uri: imageUrl }}
              style={{ width: '100%', height: '100%' }}
              contentFit="cover"
              transition={240}
              recyclingKey={product.id}
              onLoad={(e) => {
                const { width, height } = e.source;
                rememberRatio(imageUrl, width, height);
                const next = ratioFor(imageUrl, product.id);
                if (Math.abs(next - heightRatio) > 0.02) setHeightRatio(next);
              }}
            />
          ) : (
            <View className="flex-1 items-center justify-center">
              <Ionicons name="image-outline" size={26} color={colors.muted} />
            </View>
          )}

          {/* Minimal web-matching badges */}
          <View className="absolute left-3 top-3 flex-col items-start gap-1">
            {product.is_featured ? (
              <View className="flex-row items-center gap-1 rounded-full bg-red-600 px-2.5 py-1">
                <Ionicons name="sparkles" size={10} color="#fff" />
                <Text className="text-[9px] uppercase tracking-wider text-white">Hot Sale</Text>
              </View>
            ) : null}
            {discount > 0 ? (
              <View className="rounded-full bg-emerald-600 px-2.5 py-1">
                <Text className="text-[10px] font-medium text-white">−{discount}%</Text>
              </View>
            ) : null}
          </View>

          {soldOut ? (
            <View className="absolute right-3 top-3 rounded-full bg-black/75 px-2.5 py-1">
              <Text className="text-[10px] font-medium text-white">Sold out</Text>
            </View>
          ) : shopClosed ? (
            <View className="absolute right-3 top-3 rounded-full bg-amber-600/90 px-2.5 py-1">
              <Text className="text-[10px] font-medium text-white">Shop closed</Text>
            </View>
          ) : null}

          {/* Clean surface quick-action circles */}
          <View className="absolute bottom-2.5 left-2.5 flex-row items-center gap-1.5">
            {canOrder ? (
              resolving ? (
                <View
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: 16,
                    backgroundColor: colors.surface,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <ActivityIndicator size="small" color={colors.foreground} />
                </View>
              ) : (
                <IconCircleButton
                  size={32}
                  iconSize={14}
                  icon={justAdded ? 'checkmark' : 'cart-outline'}
                  active={justAdded}
                  activeColor="#16a34a"
                  accessibilityLabel="Add to cart"
                  onPress={handleQuickAdd}
                />
              )
            ) : null}
            <IconCircleButton
              size={32}
              iconSize={14}
              icon={fav ? 'heart' : 'heart-outline'}
              active={fav}
              activeColor="#f43f5e"
              accessibilityLabel={fav ? 'Remove from favorites' : 'Save to favorites'}
              onPress={handleToggleFav}
            />
          </View>
        </View>

        {/* Minimal web-matching footer: title left, red price right, @store below */}
        <View className="gap-1.5 px-1.5 pb-1 pt-2.5">
          <View className="flex-row items-start justify-between gap-2.5">
            <Text
              numberOfLines={1}
              className="flex-1 text-xs capitalize tracking-tight text-neutral-900 dark:text-neutral-100"
            >
              {product.title}
            </Text>
            <View className="items-end">
              <Text className="text-accent text-xs font-medium">
                {formatPrice(product.price, product.currency)}
              </Text>
              {discount > 0 ? (
                <Text className="text-muted dark:text-muted-dark text-[10px] line-through">
                  {formatPrice(product.original_price, product.currency)}
                </Text>
              ) : null}
            </View>
          </View>

          {product.seller ? (
            <Pressable
              onPress={handleOpenStore}
              className="flex-row items-center gap-1.5 active:opacity-70"
            >
              <View
                style={{
                  width: 18,
                  height: 18,
                  borderRadius: 9,
                  overflow: 'hidden',
                  backgroundColor: colors.surface,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {product.seller.logo_url ? (
                  <Image
                    source={{ uri: product.seller.logo_url }}
                    style={{ width: '100%', height: '100%' }}
                    contentFit="cover"
                  />
                ) : (
                  <Text className="text-[8px] uppercase text-neutral-600 dark:text-neutral-300">
                    {storeName.charAt(0)}
                  </Text>
                )}
              </View>
              <Text
                numberOfLines={1}
                className="text-muted dark:text-muted-dark flex-1 text-[10px]"
              >
                {storeLink ? `@${storeLink}` : storeName}
              </Text>
            </Pressable>
          ) : null}
        </View>
      </SpringPressable>

      <VariantSheet
        visible={choiceOpen}
        product={product}
        variants={choiceVariants}
        attributes={choiceAttrs}
        onClose={() => setChoiceOpen(false)}
        onConfirm={(choice) => {
          setChoiceOpen(false);
          placeInCart(choice);
        }}
      />
    </Animated.View>
  );
}
