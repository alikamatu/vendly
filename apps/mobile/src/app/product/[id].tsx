import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Dimensions,
  FlatList,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ColourSwatches } from '@/components/colour-swatches';
import { BackButton, fadeInUp, IconCircleButton, SpringPressable } from '@/components/motion';
import { ProductCard } from '@/components/product-card';
import { ProductDetailSkeleton } from '@/components/skeleton';
import { Badge, Button, EmptyState, ErrorState, useThemeColors } from '@/components/ui';
import { useFavorites } from '@/hooks/use-favorites';
import { useRecentlyViewed } from '@/hooks/use-recently-viewed';
import { productApi, reviewApi, type Review } from '@/lib/api';
import { discountPercent, formatDate, formatPrice } from '@/lib/format';
import { hapticSuccess, hapticTap } from '@/lib/haptics';
import { matchVariant, normalizeChoiceVariants, offeredColours, variantAxes } from '@/lib/variants';
import { useCart } from '@/providers/cart-provider';

const { width } = Dimensions.get('window');

const HIDDEN_SPEC_KEYS = new Set(['colour', 'color', 'brand', 'condition']);

function formatSpecLabel(key: string): string {
  return key.replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());
}

function formatSpecValue(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'string') return value.trim() || null;
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : null;
  if (Array.isArray(value)) {
    const clean = value.map((v) => String(v).trim()).filter(Boolean);
    return clean.length ? clean.join(', ') : null;
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if ('length' in obj || 'width' in obj || 'height' in obj) {
      const dims = [obj.length, obj.width, obj.height].filter((v) => v != null && v !== '');
      if (dims.length) return `${dims.join(' × ')}${obj.unit ? ` ${obj.unit}` : ''}`;
    }
    if ('value' in obj && obj.value != null && obj.value !== '') {
      return `${obj.value}${obj.unit ? ` ${obj.unit}` : ''}`;
    }
  }
  return null;
}

export default function ProductDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const { addItem } = useCart();
  const { isFavorite, toggle } = useFavorites();
  const { items: recentlyViewed, recordView } = useRecentlyViewed();

  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [selectedAttrs, setSelectedAttrs] = useState<Record<string, string>>({});
  const [selectedColour, setSelectedColour] = useState<string | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [addedToast, setAddedToast] = useState(false);

  const {
    data: product,
    isPending,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['product', id],
    queryFn: () => productApi.byId(id!),
    enabled: !!id,
  });

  const reviewSummaryQuery = useQuery({
    queryKey: ['product-review-summary', id],
    queryFn: () => reviewApi.summaryForProduct(id!),
    enabled: !!id,
  });

  const reviewsQuery = useQuery({
    queryKey: ['product-reviews', id],
    queryFn: () => reviewApi.listForProduct(id!, { limit: 5 }),
    enabled: !!id,
  });

  useEffect(() => {
    if (product) {
      recordView(product);
    }
  }, [product, recordView]);

  const variants = useMemo(() => normalizeChoiceVariants(product?.variants), [product?.variants]);
  const hasVariants = variants.length > 0;
  const axes = useMemo(() => variantAxes(variants), [variants]);
  const colours = useMemo(
    () => offeredColours({ attributes: product?.attributes, variants }),
    [product?.attributes, variants],
  );
  const colourAxisKey = useMemo(
    () =>
      axes.find((a) => a.key.toLowerCase() === 'colour' || a.key.toLowerCase() === 'color')?.key,
    [axes],
  );
  const nonColourAxes = useMemo(
    () => axes.filter((a) => a.key !== colourAxisKey),
    [axes, colourAxisKey],
  );

  useEffect(() => {
    if (hasVariants && axes.length && Object.keys(selectedAttrs).length === 0) {
      const firstInStock = variants.find((v) => v.quantity_available > 0) ?? variants[0];
      if (firstInStock?.attributes) {
        setSelectedAttrs({ ...firstInStock.attributes });
      }
    }
  }, [hasVariants, axes, variants, selectedAttrs]);

  useEffect(() => {
    if (colours.length > 0 && !selectedColour) {
      const fromAxis = colourAxisKey ? selectedAttrs[colourAxisKey] : null;
      setSelectedColour(fromAxis ?? colours[0] ?? null);
    }
  }, [colours, selectedColour, colourAxisKey, selectedAttrs]);

  const currentVariant = useMemo(
    () => (hasVariants ? matchVariant(variants, selectedAttrs) : null),
    [hasVariants, variants, selectedAttrs],
  );

  const specs = useMemo(() => {
    if (!product?.attributes || typeof product.attributes !== 'object') return [];
    const rows: { label: string; value: string }[] = [];
    for (const [key, raw] of Object.entries(product.attributes)) {
      if (HIDDEN_SPEC_KEYS.has(key.toLowerCase())) continue;
      const formatted = formatSpecValue(raw);
      if (formatted) rows.push({ label: formatSpecLabel(key), value: formatted });
    }
    return rows;
  }, [product?.attributes]);

  if (isPending) {
    return (
      <ScrollView style={{ flex: 1, backgroundColor: colors.background }} scrollEnabled={false}>
        <ProductDetailSkeleton width={width} />
      </ScrollView>
    );
  }
  if (isError) return <ErrorState message={error.message} onRetry={() => refetch()} />;
  if (!product) return <EmptyState icon="alert-circle-outline" title="Product not found" />;

  const fav = isFavorite(product.id);
  const images =
    Array.isArray(product.image_urls) && product.image_urls.length > 0 ? product.image_urls : [];

  const displayPrice = currentVariant?.price ? currentVariant.price : product.price;
  const discount = discountPercent(displayPrice, product.original_price);
  const availableStock = currentVariant
    ? currentVariant.quantity_available
    : product.quantity_available;
  const isOutOfStock = availableStock <= 0;
  const isShopClosed = product.seller?.is_shop_open === false;
  const isStoreBlocked =
    isShopClosed ||
    product.seller?.can_receive_orders === false ||
    product.seller?.is_seller_verified === false;

  function isAxisValueAvailable(axisKey: string, val: string) {
    return variants.some((v) => {
      if (!v.is_active || v.quantity_available <= 0) return false;
      if (v.attributes[axisKey] !== val) return false;
      for (const a of axes) {
        if (a.key === axisKey) continue;
        const cur = selectedAttrs[a.key];
        if (cur && v.attributes[a.key] !== cur) return false;
      }
      return true;
    });
  }

  function handleSelectColour(col: string) {
    setSelectedColour(col);
    if (colourAxisKey) {
      setSelectedAttrs((prev) => ({ ...prev, [colourAxisKey]: col }));
    }
  }

  function addCurrentItemToCart(): string | null {
    if (!product) return null;
    if (isStoreBlocked) {
      Alert.alert(
        isShopClosed ? 'Shop Temporarily Closed' : 'Orders Unavailable',
        isShopClosed
          ? product.seller?.shop_closed_message ||
              'This shop is temporarily closed and not accepting new orders right now.'
          : 'This store cannot receive orders right now.',
      );
      return null;
    }
    if (hasVariants && !currentVariant) {
      Alert.alert('Select Options', 'Please choose your preferred option before adding to bag.');
      return null;
    }
    if (isOutOfStock) {
      Alert.alert('Out of Stock', 'This item or selected option is currently sold out.');
      return null;
    }

    const parts: string[] = [];
    if (currentVariant) {
      for (const [k, v] of Object.entries(currentVariant.attributes)) {
        if (v) parts.push(`${k}: ${v}`);
      }
    }
    if (selectedColour && !colourAxisKey) {
      parts.push(`Colour: ${selectedColour}`);
    }
    const variantLabel = parts.length ? parts.join(' · ') : null;
    const storeLink = product.seller?.store_link || 'vendor';

    addItem(
      {
        productId: product.id,
        variantId: currentVariant?.id ?? null,
        variantLabel,
        title: product.title,
        price: String(displayPrice),
        imageUrl: currentVariant?.image_url || images[0] || '',
        storeLink,
        storeName: product.seller?.store_name || 'Store',
        logoUrl: product.seller?.logo_url ?? null,
      },
      quantity,
    );

    hapticSuccess();
    return storeLink;
  }

  function handleAddToCart() {
    const storeLink = addCurrentItemToCart();
    if (!storeLink) return;
    setAddedToast(true);
    setTimeout(() => setAddedToast(false), 2000);
  }

  function handleBuyNow() {
    const storeLink = addCurrentItemToCart();
    if (!storeLink) return;
    router.push({ pathname: '/checkout/[storeLink]', params: { storeLink } });
  }

  async function handleShare() {
    if (!product) return;
    try {
      await Share.share({
        message: `Check out ${product.title} on Verndly! https://verndly.com/product/${product.id}`,
      });
    } catch {
      // ignore
    }
  }

  const reviewSummary = reviewSummaryQuery.data;
  const reviews: Review[] = reviewsQuery.data?.items ?? [];
  const otherRecent = recentlyViewed.filter((p) => p.id !== product.id);
  const galleryHeight = Math.min(width * 1.08, 460);

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: 110 + insets.bottom }}
        showsVerticalScrollIndicator={false}
      >
        {/* Edge-to-Edge Cover Gallery */}
        <View style={{ backgroundColor: colors.surface, position: 'relative' }}>
          {images.length > 0 ? (
            <ScrollView
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              onMomentumScrollEnd={(e) => {
                const idx = Math.round(e.nativeEvent.contentOffset.x / width);
                setActiveImageIndex(idx);
              }}
            >
              {images.map((url, i) => (
                <View key={i} style={{ width, height: galleryHeight }}>
                  <Image
                    source={{ uri: url }}
                    style={{ width: '100%', height: '100%' }}
                    contentFit="cover"
                    transition={220}
                  />
                </View>
              ))}
            </ScrollView>
          ) : (
            <View style={{ width, height: galleryHeight }} className="items-center justify-center">
              <Ionicons name="image-outline" size={56} color={colors.muted} />
            </View>
          )}

          {/* Minimal Top Controls */}
          <View
            style={{
              position: 'absolute',
              top: insets.top + 10,
              left: 16,
              right: 16,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <BackButton />
            <View className="flex-row items-center gap-2">
              <IconCircleButton
                icon="share-outline"
                size={38}
                iconSize={18}
                accessibilityLabel="Share product"
                onPress={handleShare}
              />
              <IconCircleButton
                icon={fav ? 'heart' : 'heart-outline'}
                size={38}
                iconSize={19}
                active={fav}
                activeColor="#f43f5e"
                accessibilityLabel={fav ? 'Remove from favorites' : 'Save to favorites'}
                onPress={() => toggle(product.id)}
              />
            </View>
          </View>

          {/* Bottom-left Badges */}
          <View className="absolute bottom-3.5 left-4 flex-row items-center gap-1.5">
            {product.is_featured ? (
              <View className="flex-row items-center gap-1 rounded-full bg-red-600 px-3 py-1">
                <Ionicons name="sparkles" size={11} color="#fff" />
                <Text className="text-[10px] uppercase tracking-wider text-white">Hot Sale</Text>
              </View>
            ) : null}
            {discount > 0 ? (
              <View className="rounded-full bg-emerald-600 px-2.5 py-1">
                <Text className="text-[10px] font-medium text-white">−{discount}%</Text>
              </View>
            ) : null}
          </View>

          {images.length > 1 ? (
            <View className="absolute bottom-3.5 right-4 rounded-full bg-black/65 px-2.5 py-1">
              <Text className="text-[11px] font-medium text-white">
                {activeImageIndex + 1} / {images.length}
              </Text>
            </View>
          ) : null}
        </View>

        {/* Minimal Content Body */}
        <View className="gap-6 px-4 pt-5">
          <Animated.View entering={fadeInUp(0, 12)} className="gap-2">
            <View className="flex-row flex-wrap items-center gap-1.5">
              {product.category ? <Badge label={product.category} /> : null}
              {product.brand ? <Badge label={product.brand} tone="neutral" /> : null}
              {product.condition ? <Badge label={product.condition} tone="neutral" /> : null}
            </View>

            <Text className="text-2xl font-semibold leading-7 tracking-tight text-neutral-950 dark:text-neutral-50">
              {product.title}
            </Text>

            <View className="flex-row items-baseline gap-2.5 pt-1">
              <Text className="text-accent text-2xl font-semibold tracking-tight">
                {formatPrice(displayPrice, product.currency)}
              </Text>
              {discount > 0 ? (
                <Text className="text-muted dark:text-muted-dark text-sm line-through">
                  {formatPrice(product.original_price, product.currency)}
                </Text>
              ) : null}
            </View>

            <View className="flex-row flex-wrap items-center gap-3 pt-0.5">
              {isOutOfStock ? (
                <Badge label="Sold out" tone="accent" />
              ) : availableStock <= 5 ? (
                <Badge label={`Only ${availableStock} left`} tone="warning" />
              ) : (
                <Badge label="In stock" tone="success" />
              )}

              {reviewSummary && reviewSummary.count > 0 ? (
                <View className="flex-row items-center gap-1">
                  <Ionicons name="star" size={14} color="#f59e0b" />
                  <Text className="text-sm font-medium text-neutral-950 dark:text-neutral-50">
                    {reviewSummary.average.toFixed(1)}
                  </Text>
                  <Text className="text-muted dark:text-muted-dark text-xs">
                    ({reviewSummary.count})
                  </Text>
                </View>
              ) : null}
            </View>
          </Animated.View>

          {/* Variants & Colour Swatches */}
          {nonColourAxes.length > 0 || colours.length > 0 ? (
            <Animated.View entering={fadeInUp(60, 12)} className="gap-4">
              {nonColourAxes.map((axis) => (
                <View key={axis.key} className="gap-2">
                  <View className="flex-row items-center gap-2">
                    <Text className="text-muted dark:text-muted-dark text-[10px] font-medium uppercase tracking-wider">
                      {axis.key}
                    </Text>
                    {selectedAttrs[axis.key] ? (
                      <Text className="text-xs font-medium text-neutral-950 dark:text-neutral-50">
                        {selectedAttrs[axis.key]}
                      </Text>
                    ) : null}
                  </View>
                  <View className="flex-row flex-wrap gap-2">
                    {axis.values.map((val) => {
                      const isSelected = selectedAttrs[axis.key] === val;
                      const available = isAxisValueAvailable(axis.key, val);
                      return (
                        <SpringPressable
                          key={val}
                          haptic="select"
                          scaleTo={0.94}
                          disabled={!available}
                          onPress={() => setSelectedAttrs((prev) => ({ ...prev, [axis.key]: val }))}
                          style={{
                            paddingHorizontal: 16,
                            paddingVertical: 9,
                            borderRadius: 999,
                            backgroundColor: isSelected ? colors.foreground : colors.surface,
                            opacity: available ? 1 : 0.35,
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 13,
                              fontWeight: '500',
                              color: isSelected ? colors.background : colors.foreground,
                              textDecorationLine: available ? 'none' : 'line-through',
                            }}
                          >
                            {val}
                          </Text>
                        </SpringPressable>
                      );
                    })}
                  </View>
                </View>
              ))}

              {colours.length > 0 ? (
                <ColourSwatches
                  colours={colours}
                  selected={selectedColour}
                  onSelect={handleSelectColour}
                />
              ) : null}
            </Animated.View>
          ) : null}

          {/* Minimal Storefront Row */}
          {product.seller ? (
            <Animated.View entering={fadeInUp(100, 12)}>
              <SpringPressable
                haptic="select"
                onPress={() => {
                  if (product.seller?.store_link) {
                    router.push({
                      pathname: '/store/[slug]',
                      params: { slug: product.seller.store_link },
                    });
                  }
                }}
                style={{ backgroundColor: colors.surface }}
                className="flex-row items-center gap-3 rounded-3xl p-4"
              >
                {product.seller.logo_url ? (
                  <Image
                    source={{ uri: product.seller.logo_url }}
                    style={{ width: 44, height: 44, borderRadius: 22 }}
                    contentFit="cover"
                  />
                ) : (
                  <View className="h-11 w-11 items-center justify-center rounded-full bg-neutral-900">
                    <Text className="text-base font-semibold text-white">
                      {product.seller.store_name.charAt(0).toUpperCase()}
                    </Text>
                  </View>
                )}
                <View className="flex-1">
                  <View className="flex-row items-center gap-1.5">
                    <Text className="text-sm font-semibold text-neutral-950 dark:text-neutral-50">
                      {product.seller.store_name}
                    </Text>
                    {product.seller.is_verified ? (
                      <Ionicons name="checkmark-circle" size={15} color="#3b82f6" />
                    ) : null}
                  </View>
                  {product.seller.store_link ? (
                    <Text className="text-muted dark:text-muted-dark text-xs">
                      @{product.seller.store_link}
                    </Text>
                  ) : null}
                </View>
                <View
                  style={{ backgroundColor: colors.background }}
                  className="flex-row items-center gap-1 rounded-full px-3.5 py-1.5"
                >
                  <Text className="text-xs font-medium text-neutral-950 dark:text-neutral-50">
                    Store
                  </Text>
                  <Ionicons name="arrow-forward" size={12} color={colors.foreground} />
                </View>
              </SpringPressable>
            </Animated.View>
          ) : null}

          {/* 3-Day Escrow Note */}
          <View
            style={{ backgroundColor: colors.surface }}
            className="flex-row items-center gap-3 rounded-3xl p-4"
          >
            <Ionicons name="shield-checkmark-outline" size={20} color="#10b981" />
            <View className="flex-1">
              <Text className="text-xs font-semibold text-neutral-950 dark:text-neutral-50">
                3-Day Paystack Escrow
              </Text>
              <Text className="text-muted dark:text-muted-dark mt-0.5 text-[11px] leading-4">
                Payment is held safely until delivery and inspection.
              </Text>
            </View>
          </View>

          {/* Specifications */}
          {specs.length > 0 ? (
            <View style={{ backgroundColor: colors.surface }} className="gap-2.5 rounded-3xl p-4">
              <Text className="text-muted text-[10px] font-medium uppercase tracking-widest">
                Specifications
              </Text>
              {specs.map((row, idx) => (
                <View
                  key={row.label}
                  className="flex-row items-start justify-between gap-4 py-1.5"
                  style={
                    idx < specs.length - 1
                      ? {
                          borderBottomWidth: StyleSheet.hairlineWidth,
                          borderBottomColor: colors.border,
                        }
                      : undefined
                  }
                >
                  <Text className="text-muted dark:text-muted-dark text-xs">{row.label}</Text>
                  <Text className="flex-1 text-right text-xs font-medium text-neutral-950 dark:text-neutral-50">
                    {row.value}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}

          {/* Description */}
          {product.description?.trim() ? (
            <View className="gap-2">
              <Text className="text-muted text-[10px] font-medium uppercase tracking-widest">
                Description
              </Text>
              <Text className="text-sm leading-6 text-neutral-800 dark:text-neutral-200">
                {product.description.trim()}
              </Text>
            </View>
          ) : null}

          {/* Customer Reviews */}
          <View className="gap-3">
            <View className="flex-row items-center justify-between">
              <Text className="text-muted text-[10px] font-medium uppercase tracking-widest">
                Reviews ({reviewSummary?.count ?? 0})
              </Text>
              {reviewSummary && reviewSummary.count > 0 ? (
                <View className="flex-row items-center gap-1">
                  <Ionicons name="star" size={13} color="#f59e0b" />
                  <Text className="text-xs font-semibold text-neutral-950 dark:text-neutral-50">
                    {reviewSummary.average.toFixed(1)}
                  </Text>
                </View>
              ) : null}
            </View>

            {reviews.length === 0 ? (
              <View style={{ backgroundColor: colors.surface }} className="rounded-2xl p-4">
                <Text className="text-muted dark:text-muted-dark text-xs">
                  No verified customer reviews yet.
                </Text>
              </View>
            ) : (
              <View className="gap-2.5">
                {reviews.map((rev: Review) => (
                  <View
                    key={rev.id}
                    style={{ backgroundColor: colors.surface }}
                    className="gap-1.5 rounded-2xl p-4"
                  >
                    <View className="flex-row items-center justify-between">
                      <Text className="text-xs font-semibold text-neutral-950 dark:text-neutral-50">
                        {rev.buyer?.full_name || 'Verified Buyer'}
                      </Text>
                      <Text className="text-muted dark:text-muted-dark text-[11px]">
                        {formatDate(rev.created_at)}
                      </Text>
                    </View>
                    <View className="flex-row items-center gap-0.5">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <Ionicons
                          key={star}
                          name={star <= rev.rating ? 'star' : 'star-outline'}
                          size={12}
                          color="#f59e0b"
                        />
                      ))}
                    </View>
                    {rev.body ? (
                      <Text className="text-xs leading-5 text-neutral-700 dark:text-neutral-300">
                        {rev.body}
                      </Text>
                    ) : null}
                  </View>
                ))}
              </View>
            )}
          </View>

          {otherRecent.length > 0 ? (
            <View className="gap-3 pt-1">
              <Text className="text-muted text-[10px] font-medium uppercase tracking-widest">
                Recently Viewed
              </Text>
              <FlatList
                horizontal
                data={otherRecent.slice(0, 8)}
                keyExtractor={(item) => item.id}
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 12 }}
                renderItem={({ item, index }) => (
                  <View style={{ width: 165 }}>
                    <ProductCard product={item} index={index} />
                  </View>
                )}
              />
            </View>
          ) : null}
        </View>
      </ScrollView>

      {/* Clean Minimal Bottom Bar */}
      <View
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: colors.background,
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: colors.border,
          paddingHorizontal: 16,
          paddingTop: 10,
          paddingBottom: Math.max(insets.bottom, 12),
        }}
      >
        {isStoreBlocked ? (
          <View className="gap-1.5">
            <View className="bg-amber-500/12 rounded-2xl px-3.5 py-2.5">
              <Text className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                {isShopClosed ? 'This shop is temporarily closed' : 'Orders currently unavailable'}
              </Text>
              <Text className="mt-0.5 text-[11px] text-amber-900/80 dark:text-amber-200/80">
                {isShopClosed
                  ? product.seller?.shop_closed_message ||
                    'You can save this item to favorites and order once the shop reopens.'
                  : 'Checkout will unlock once seller verification is complete.'}
              </Text>
            </View>
            <Button
              title={isShopClosed ? 'Shop Closed' : 'Orders Unavailable'}
              disabled
              variant="outline"
              onPress={() => undefined}
            />
          </View>
        ) : (
          <View className="flex-row items-center gap-2.5">
            <View
              style={{ backgroundColor: colors.surface }}
              className="flex-row items-center rounded-full"
            >
              <Pressable
                disabled={quantity <= 1}
                onPress={() => {
                  hapticTap();
                  setQuantity((q) => Math.max(1, q - 1));
                }}
                className="h-12 w-9 items-center justify-center"
              >
                <Ionicons
                  name="remove"
                  size={16}
                  color={quantity <= 1 ? colors.muted : colors.foreground}
                />
              </Pressable>
              <Text className="min-w-5 text-center text-sm font-semibold text-neutral-950 dark:text-neutral-50">
                {quantity}
              </Text>
              <Pressable
                disabled={quantity >= availableStock}
                onPress={() => {
                  hapticTap();
                  setQuantity((q) => q + 1);
                }}
                className="h-12 w-9 items-center justify-center"
              >
                <Ionicons name="add" size={16} color={colors.foreground} />
              </Pressable>
            </View>

            <Button
              title={addedToast ? 'Added' : isOutOfStock ? 'Sold out' : 'Add to Bag'}
              disabled={isOutOfStock}
              variant="outline"
              onPress={handleAddToCart}
              className="flex-1"
              icon={addedToast ? 'checkmark' : 'bag-add-outline'}
            />

            {!isOutOfStock ? (
              <Button title="Buy Now" variant="primary" onPress={handleBuyNow} className="flex-1" />
            ) : null}
          </View>
        )}
      </View>
    </View>
  );
}
