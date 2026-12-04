import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useLocalSearchParams } from 'expo-router';
import React, { useMemo, useState } from 'react';
import {
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MasonryGrid } from '@/components/masonry-grid';
import { BackButton, IconCircleButton, MinimalPill, SpringPressable } from '@/components/motion';
import { MasonrySkeleton, StorefrontSkeleton } from '@/components/skeleton';
import { EmptyState, ErrorState, useThemeColors } from '@/components/ui';
import { productApi, reviewApi, storeApi, type Product } from '@/lib/api';
import { formatDate, formatWhatsappUrl, humanizeStatus } from '@/lib/format';

export default function StorefrontScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);

  const storeQuery = useQuery({
    queryKey: ['store', slug],
    queryFn: () => storeApi.bySlug(slug!),
    enabled: Boolean(slug),
  });

  const storeProductsQuery = useQuery({
    queryKey: ['store-products', slug],
    queryFn: () => productApi.byStoreSlug(slug!),
    enabled: Boolean(slug),
  });

  const store = storeQuery.data;

  const reviewSummaryQuery = useQuery({
    queryKey: ['store-reviews-summary', slug],
    queryFn: () => reviewApi.summaryForStore(slug!),
    enabled: Boolean(slug),
  });

  const allProducts = useMemo(() => storeProductsQuery.data ?? [], [storeProductsQuery.data]);

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of allProducts) {
      const cat = p.category?.trim();
      if (cat) counts.set(cat, (counts.get(cat) ?? 0) + 1);
    }
    return Array.from(counts.entries()).map(([name, count]) => ({ name, count }));
  }, [allProducts]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allProducts.filter((p: Product) => {
      if (selectedCategory && p.category !== selectedCategory) return false;
      if (q) {
        const hay = `${p.title} ${p.brand ?? ''} ${p.category ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allProducts, search, selectedCategory]);

  const enrichedProducts = useMemo(() => {
    if (!store) return filteredProducts;
    return filteredProducts.map((p) => ({
      ...p,
      seller: p.seller ?? {
        store_name: store.store_name,
        store_link: store.store_link,
        logo_url: store.logo_url,
        is_verified: store.is_verified,
        is_seller_verified: store.is_seller_verified,
        is_shop_open: store.is_shop_open,
        shop_closed_message: store.shop_closed_message,
        shop_reopens_at: store.shop_reopens_at,
        can_receive_orders: store.can_receive_orders,
        is_pro: store.is_pro,
      },
    }));
  }, [filteredProducts, store]);

  if (storeQuery.isPending) return <StorefrontSkeleton />;
  if (storeQuery.isError || !store) {
    return (
      <ErrorState
        message={storeQuery.error?.message ?? 'Storefront not found'}
        onRetry={() => storeQuery.refetch()}
      />
    );
  }

  const whatsappUrl = formatWhatsappUrl(
    store.whatsapp_number,
    `Hi ${store.store_name}, I saw your storefront on Verndly (@${store.store_link})!`,
  );
  const reviewSummary = reviewSummaryQuery.data;

  async function handleShareStore() {
    if (!store) return;
    await Share.share({
      message: `Check out ${store.store_name} (@${store.store_link}) on Verndly: https://verndly.com/s/${store.store_link}`,
    });
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: 48 }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={storeQuery.isRefetching || storeProductsQuery.isRefetching}
            onRefresh={() => {
              void storeQuery.refetch();
              void storeProductsQuery.refetch();
            }}
            tintColor={colors.accent}
          />
        }
      >
        {/* Banner with floating custom Back & Share controls matching Product Details */}
        <View className="relative bg-neutral-900" style={{ height: 152 + insets.top }}>
          {store.banner_url ? (
            <Image
              source={{ uri: store.banner_url }}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
            />
          ) : null}
          <View className="absolute inset-0 bg-black/25" />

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
            <IconCircleButton
              icon="share-social-outline"
              size={38}
              iconSize={18}
              accessibilityLabel="Share store"
              onPress={handleShareStore}
            />
          </View>
        </View>

        <View className="px-4">
          <View className="-mt-12 mb-3 flex-row items-end justify-between">
            <View
              className="h-24 w-24 overflow-hidden rounded-3xl bg-neutral-900"
              style={{ borderWidth: 4, borderColor: colors.background }}
            >
              {store.logo_url ? (
                <Image
                  source={{ uri: store.logo_url }}
                  style={{ width: '100%', height: '100%' }}
                  contentFit="cover"
                />
              ) : (
                <View className="flex-1 items-center justify-center bg-neutral-900">
                  <Text className="text-3xl font-semibold text-white">
                    {store.store_name.charAt(0).toUpperCase()}
                  </Text>
                </View>
              )}
            </View>

            <View className="flex-row items-center gap-2">
              {whatsappUrl ? (
                <SpringPressable
                  haptic="tap"
                  onPress={() => void Linking.openURL(whatsappUrl)}
                  className="flex-row items-center gap-1.5 rounded-full bg-emerald-600 px-4 py-2.5"
                >
                  <Ionicons name="logo-whatsapp" size={16} color="#fff" />
                  <Text className="text-xs font-semibold text-white">WhatsApp</Text>
                </SpringPressable>
              ) : null}
            </View>
          </View>

          <View className="flex-row flex-wrap items-center gap-2">
            <Text className="text-2xl font-semibold tracking-tight text-neutral-950 dark:text-neutral-50">
              {store.store_name}
            </Text>
            {store.is_verified ? (
              <Ionicons name="checkmark-circle" size={19} color="#3b82f6" />
            ) : null}
            {store.is_pro ? (
              <View className="bg-accent flex-row items-center gap-1 rounded-full px-2.5 py-0.5">
                <Ionicons name="sparkles" size={10} color="#fff" />
                <Text className="text-[10px] font-semibold uppercase text-white">PRO</Text>
              </View>
            ) : null}
            {store.is_shop_open === false ? (
              <View className="flex-row items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5">
                <Ionicons name="time-outline" size={11} color="#b45309" />
                <Text className="text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                  Shop Closed
                </Text>
              </View>
            ) : null}
          </View>
          <Text className="text-muted dark:text-muted-dark text-sm">@{store.store_link}</Text>

          {store.is_shop_open === false ? (
            <View className="bg-amber-500/12 mt-3 rounded-2xl px-4 py-3">
              <Text className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                This shop is temporarily closed
              </Text>
              <Text className="mt-0.5 text-xs leading-4 text-amber-900/80 dark:text-amber-200/80">
                {store.shop_closed_message ||
                  'You can browse their products, while new orders are paused.'}
                {store.shop_reopens_at ? ` Reopens ${formatDate(store.shop_reopens_at)}.` : ''}
              </Text>
            </View>
          ) : null}

          {store.bio ? (
            <Text className="mt-2.5 text-sm leading-5 text-neutral-700 dark:text-neutral-300">
              {store.bio}
            </Text>
          ) : null}

          <View className="mt-3.5 flex-row flex-wrap gap-2">
            {store.location ? (
              <View
                style={{ backgroundColor: colors.surface }}
                className="flex-row items-center gap-1.5 rounded-full px-3 py-1"
              >
                <Ionicons name="location-outline" size={13} color={colors.muted} />
                <Text className="text-xs text-neutral-800 dark:text-neutral-200">
                  {store.location}
                </Text>
              </View>
            ) : null}
            {store.avg_delivery_time ? (
              <View
                style={{ backgroundColor: colors.surface }}
                className="flex-row items-center gap-1.5 rounded-full px-3 py-1"
              >
                <Ionicons name="flash-outline" size={13} color={colors.accent} />
                <Text className="text-xs text-neutral-800 dark:text-neutral-200">
                  {humanizeStatus(store.avg_delivery_time)}
                </Text>
              </View>
            ) : null}
            {reviewSummary && reviewSummary.count > 0 ? (
              <View
                style={{ backgroundColor: colors.surface }}
                className="flex-row items-center gap-1 rounded-full px-3 py-1"
              >
                <Ionicons name="star" size={13} color="#f59e0b" />
                <Text className="text-xs font-semibold text-neutral-950 dark:text-neutral-50">
                  {reviewSummary.average.toFixed(1)}
                </Text>
                <Text className="text-muted dark:text-muted-dark text-xs">
                  ({reviewSummary.count})
                </Text>
              </View>
            ) : null}
            {store.member_since ? (
              <View
                style={{ backgroundColor: colors.surface }}
                className="flex-row items-center gap-1.5 rounded-full px-3 py-1"
              >
                <Ionicons name="calendar-outline" size={13} color={colors.muted} />
                <Text className="text-muted dark:text-muted-dark text-xs">
                  Joined {formatDate(store.member_since)}
                </Text>
              </View>
            ) : null}
          </View>

          {store.business_hours || store.delivery_policies ? (
            <View
              style={{ backgroundColor: colors.surface }}
              className="mt-4 gap-2.5 rounded-3xl p-4"
            >
              {store.business_hours ? (
                <View className="flex-row items-start gap-2.5">
                  <Ionicons name="time-outline" size={16} color={colors.muted} />
                  <View className="flex-1">
                    <Text className="text-xs font-medium text-neutral-950 dark:text-neutral-50">
                      Business Hours
                    </Text>
                    <Text className="text-muted dark:text-muted-dark text-xs">
                      {store.business_hours}
                    </Text>
                  </View>
                </View>
              ) : null}
              {store.delivery_policies ? (
                <View className="flex-row items-start gap-2.5">
                  <Ionicons name="car-outline" size={16} color={colors.muted} />
                  <View className="flex-1">
                    <Text className="text-xs font-medium text-neutral-950 dark:text-neutral-50">
                      Delivery Info
                    </Text>
                    <Text className="text-muted dark:text-muted-dark text-xs">
                      {store.delivery_policies}
                    </Text>
                  </View>
                </View>
              ) : null}
            </View>
          ) : null}

          <View className="mt-6 gap-3">
            <Text className="text-base font-semibold tracking-tight text-neutral-950 dark:text-neutral-50">
              Catalog ({filteredProducts.length})
            </Text>

            <View
              style={{ backgroundColor: colors.surface }}
              className="flex-row items-center gap-2 rounded-full px-4"
            >
              <Ionicons name="search" size={16} color={colors.muted} />
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder={`Search in ${store.store_name}…`}
                placeholderTextColor={colors.muted}
                className="h-11 flex-1 text-sm text-neutral-950 dark:text-neutral-50"
              />
              {search.length > 0 ? (
                <Pressable onPress={() => setSearch('')} hitSlop={8}>
                  <Ionicons name="close-circle" size={17} color={colors.muted} />
                </Pressable>
              ) : null}
            </View>

            {categories.length > 1 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 8 }}
              >
                <MinimalPill
                  label={`All (${allProducts.length})`}
                  active={selectedCategory === null}
                  onPress={() => setSelectedCategory(null)}
                />
                {categories.map((c) => (
                  <MinimalPill
                    key={c.name}
                    label={`${c.name} (${c.count})`}
                    active={selectedCategory === c.name}
                    onPress={() => setSelectedCategory(selectedCategory === c.name ? null : c.name)}
                  />
                ))}
              </ScrollView>
            ) : null}

            {storeProductsQuery.isPending ? (
              <View className="mt-2">
                <MasonrySkeleton count={4} />
              </View>
            ) : enrichedProducts.length > 0 ? (
              <View className="mt-2">
                <MasonryGrid products={enrichedProducts} />
              </View>
            ) : (
              <EmptyState
                icon="cube-outline"
                title="No matching items"
                message="This store has no products matching your current filter."
              />
            )}
          </View>
        </View>
      </ScrollView>
    </View>
  );
}
