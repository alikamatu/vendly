import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import React, { useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { VerndlyAiIcon, VerndlyAiOrb } from '@/components/ai-orb';
import { MasonryGrid } from '@/components/masonry-grid';
import {
  fadeInUp,
  IconCircleButton,
  LAYOUT_SPRING,
  LiveThoughtPill,
  MinimalPill,
  SegmentedPill,
  SpringPressable,
} from '@/components/motion';
import { ProductCard } from '@/components/product-card';
import { HomeSkeleton, Skeleton } from '@/components/skeleton';
import { StoreCard } from '@/components/store-card';
import { ErrorState, SectionHeader, useThemeColors } from '@/components/ui';
import { useFavorites } from '@/hooks/use-favorites';
import { useRecentlyViewed } from '@/hooks/use-recently-viewed';
import {
  aiApi,
  catalogApi,
  notificationApi,
  orderApi,
  productApi,
  storeApi,
  type AiBuyerSearchResponse,
} from '@/lib/api';
import { WEB_URL } from '@/lib/config';
import { discountPercent, formatPrice, groupByBrand, resolveCategoryImage } from '@/lib/format';
import { hapticTap } from '@/lib/haptics';
import { useVerndlyAi } from '@/providers/ai-provider';
import { useAuth } from '@/providers/auth-provider';
import { useThemeMode } from '@/providers/theme-provider';

const verndlyLogo = require('../../../assets/verndly-logo.png');

const LIVE_THOUGHTS = [
  'Finding verified sneakers under GH₵ 350 in Accra…',
  'Turning 12 raw product photos into a live store…',
  'Importing your website & WhatsApp catalog automatically…',
  'Protecting Mobile Money orders in 3-day escrow…',
];

const SHOP_PROMPTS = [
  { label: 'Gifts under GH₵ 250', query: 'thoughtful gift ideas under 250 cedis' },
  { label: 'Laptops & audio', query: 'verified laptops headphones and electronics in stock' },
  { label: 'Handmade fashion', query: 'authentic fashion clothing sandals and bags in stock' },
  { label: 'Skincare & parfum', query: 'perfume skincare and shea butter under 300 cedis' },
  { label: 'Best deals today', query: 'best discounted products on sale right now' },
];

const SELL_CARDS: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  title: string;
  desc: string;
  path: string;
}[] = [
  {
    icon: 'camera-outline',
    title: 'Photos → Live Listing',
    desc: 'Drop up to 20 photos; AI writes titles, tags & GH₵ prices.',
    path: '/dashboard/products/add?source=upload',
  },
  {
    icon: 'globe-outline',
    title: 'Import Website URL',
    desc: 'Pull Shopify, WooCommerce, Jumia, or custom store links.',
    path: '/dashboard/products/add?source=website',
  },
  {
    icon: 'chatbubble-ellipses-outline',
    title: 'WhatsApp Screenshots',
    desc: 'Auto-crops each product photo & reads your catalog prices.',
    path: '/dashboard/products/add?source=whatsapp',
  },
];

const MARKETPLACE_PILLARS: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  title: string;
  desc: string;
}[] = [
  {
    icon: 'shield-checkmark-outline',
    title: '3-Day Paystack Escrow',
    desc: 'Every Mobile Money and card payment stays safely in escrow until delivery and inspection.',
  },
  {
    icon: 'pricetag-outline',
    title: 'Zero Monthly Rent',
    desc: 'Open your verified storefront with zero setup fees and no monthly subscriptions.',
  },
  {
    icon: 'storefront-outline',
    title: 'Verified Ghanaian Stores',
    desc: 'Every merchant is identity-checked before listing on Verndly.',
  },
];

type HeroSearchStatus = 'idle' | 'loading' | 'done' | 'error';

export default function HomeScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const { isDark, toggle: toggleTheme } = useThemeMode();
  const { isAuthenticated, user } = useAuth();
  const { ids: favIds } = useFavorites();
  const { items: recentlyViewed } = useRecentlyViewed();
  const verndlyAi = useVerndlyAi();

  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [heroMode, setHeroMode] = useState<'shop' | 'sell'>('shop');
  const [promptInput, setPromptInput] = useState('');
  const [deliveryBannerDismissed, setDeliveryBannerDismissed] = useState(false);

  const deliveredOrdersQuery = useQuery({
    queryKey: ['orders', 'delivered-prompt'],
    queryFn: () => orderApi.mine(),
    enabled: isAuthenticated && !deliveryBannerDismissed,
    staleTime: 60_000,
  });

  const pendingConfirmOrder = useMemo(() => {
    const list = deliveredOrdersQuery.data ?? [];
    return (
      list.find((o) => {
        if (o.escrow_info?.awaiting_buyer_confirmation !== undefined) {
          return o.escrow_info.awaiting_buyer_confirmation;
        }
        const openReturn =
          o.return_request && o.return_request.status?.toUpperCase() !== 'REJECTED';
        return o.status?.toUpperCase() === 'DELIVERED' && !openReturn;
      }) ?? null
    );
  }, [deliveredOrdersQuery.data]);
  const [searchStatus, setSearchStatus] = useState<HeroSearchStatus>('idle');
  const [searchResult, setSearchResult] = useState<AiBuyerSearchResponse | null>(null);
  const [searchError, setSearchError] = useState('');
  const searchSeq = useRef(0);

  const productsQuery = useQuery({
    queryKey: ['home-products', selectedCategory],
    queryFn: () =>
      productApi.list({
        page: 1,
        limit: 40,
        category: selectedCategory ?? undefined,
      }),
  });

  const categoriesQuery = useQuery({
    queryKey: ['categories'],
    queryFn: productApi.categories,
    staleTime: 5 * 60_000,
  });

  const catalogTreeQuery = useQuery({
    queryKey: ['catalog-tree'],
    queryFn: catalogApi.tree,
    staleTime: 5 * 60_000,
  });

  const storesQuery = useQuery({
    queryKey: ['home-stores'],
    queryFn: async () => {
      const [pro, all] = await Promise.all([
        storeApi.topPro().catch(() => []),
        storeApi.browse({ page: 1, limit: 8 }).catch(() => ({
          stores: [],
          total: 0,
          page: 1,
          limit: 8,
          totalPages: 0,
        })),
      ]);
      if (pro && pro.length > 0) return pro;
      return all.stores ?? [];
    },
    staleTime: 2 * 60_000,
  });

  const unreadQuery = useQuery({
    queryKey: ['notifications-unread'],
    queryFn: notificationApi.unreadCount,
    enabled: isAuthenticated,
  });

  const allProducts = useMemo(() => productsQuery.data?.data ?? [], [productsQuery.data]);
  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of categoriesQuery.data ?? []) {
      counts.set(c.category.toLowerCase(), c.count);
    }
    const tree = catalogTreeQuery.data ?? [];
    if (tree.length > 0) {
      return tree.map((node) => ({
        id: node.id,
        category: node.name,
        count: counts.get(node.name.toLowerCase()) ?? 0,
      }));
    }
    return (categoriesQuery.data ?? [])
      .filter((c) => c.count > 0)
      .map((c) => ({
        id: c.id,
        category: c.category,
        count: c.count,
      }));
  }, [categoriesQuery.data, catalogTreeQuery.data]);

  const topCategories = useMemo(() => categories.slice(0, 6), [categories]);
  const featuredStores = useMemo(() => storesQuery.data ?? [], [storesQuery.data]);
  const featuredProducts = useMemo(() => allProducts.slice(0, 8), [allProducts]);
  const brandSections = useMemo(() => groupByBrand(allProducts, 2, 4), [allProducts]);
  const topDeals = useMemo(
    () =>
      allProducts
        .filter((p) => discountPercent(p.price, p.original_price) > 0 || p.is_featured)
        .slice(0, 6),
    [allProducts],
  );
  const recentlyAdded = useMemo(
    () =>
      [...allProducts]
        .sort(
          (a, b) => new Date(b.created_at ?? 0).getTime() - new Date(a.created_at ?? 0).getTime(),
        )
        .slice(0, 6),
    [allProducts],
  );

  const unreadCount = unreadQuery.data?.count ?? 0;

  async function onRefresh() {
    await Promise.all([
      productsQuery.refetch(),
      categoriesQuery.refetch(),
      catalogTreeQuery.refetch(),
      storesQuery.refetch(),
      isAuthenticated ? unreadQuery.refetch() : Promise.resolve(),
    ]);
  }

  async function runHeroSearch(raw: string) {
    const query = raw.trim();
    if (query.length < 2) return;
    hapticTap();
    const seq = ++searchSeq.current;
    setPromptInput(query);
    setSearchError('');
    setSearchStatus('loading');
    try {
      const res = await aiApi.buyerSearch(query, 6);
      if (seq !== searchSeq.current) return;
      setSearchResult(res);
      setSearchStatus('done');
    } catch (err: unknown) {
      if (seq !== searchSeq.current) return;
      setSearchResult(null);
      setSearchError(
        err instanceof Error ? err.message : 'Verndly could not search right now. Try again.',
      );
      setSearchStatus('error');
    }
  }

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.background }}>
      {/* Clean Minimal Web-Style Top Bar */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingHorizontal: 16,
          paddingVertical: 10,
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: colors.border,
          backgroundColor: colors.background,
        }}
      >
        <View className="flex-row items-center gap-2">
          <Image
            source={verndlyLogo}
            style={{ width: 26, height: 26, borderRadius: 6 }}
            contentFit="contain"
          />
          <Text className="text-lg font-semibold tracking-tight text-neutral-950 dark:text-neutral-50">
            Verndly
          </Text>
        </View>

        <View className="flex-row items-center gap-2">
          <SpringPressable
            haptic="tap"
            scaleTo={0.94}
            onPress={() => verndlyAi.open()}
            style={{ backgroundColor: colors.surface }}
            className="flex-row items-center gap-1.5 rounded-full px-3 py-1.5"
          >
            <VerndlyAiIcon size={17} />
            <Text className="text-xs font-medium text-neutral-900 dark:text-neutral-100">
              Verndly AI
            </Text>
          </SpringPressable>

          <IconCircleButton
            icon="heart-outline"
            size={36}
            iconSize={17}
            badgeCount={favIds.size}
            accessibilityLabel="Saved items"
            onPress={() => router.push('/favorites')}
          />

          <IconCircleButton
            icon="notifications-outline"
            size={36}
            iconSize={17}
            badgeCount={unreadCount}
            accessibilityLabel="Notifications"
            onPress={() => router.push('/notifications')}
          />

          <IconCircleButton
            icon={isDark ? 'sunny-outline' : 'moon-outline'}
            size={36}
            iconSize={16}
            accessibilityLabel="Toggle theme"
            onPress={toggleTheme}
          />
        </View>
      </View>

      {productsQuery.isPending && !productsQuery.data ? (
        <ScrollView style={{ flex: 1 }} scrollEnabled={false}>
          <HomeSkeleton />
        </ScrollView>
      ) : productsQuery.isError ? (
        <ErrorState message={productsQuery.error.message} onRetry={() => productsQuery.refetch()} />
      ) : (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingBottom: 116 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={productsQuery.isRefetching}
              onRefresh={onRefresh}
              tintColor={colors.accent}
            />
          }
        >
          {/* Proactive Delivery Confirmation Prompt for logged-in buyers */}
          {isAuthenticated && !deliveryBannerDismissed && pendingConfirmOrder ? (
            <View className="mx-4 mt-3 gap-2.5 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3.5">
              <View className="flex-row items-start justify-between gap-2">
                <View className="flex-1 flex-row items-start gap-2.5">
                  <Ionicons name="checkmark-circle" size={18} color="#10b981" />
                  <View className="flex-1">
                    <Text className="text-xs font-bold text-neutral-900 dark:text-neutral-100">
                      Order #{pendingConfirmOrder.id.slice(-6).toUpperCase()} was marked delivered
                    </Text>
                    <Text className="mt-0.5 text-[11px] leading-4 text-neutral-700 dark:text-neutral-300">
                      Confirm you received it to fasten seller payment, or report an issue before
                      3-day auto-release.
                    </Text>
                  </View>
                </View>
                <Pressable
                  onPress={() => setDeliveryBannerDismissed(true)}
                  hitSlop={8}
                  accessibilityLabel="Dismiss"
                >
                  <Ionicons name="close" size={16} color={colors.muted} />
                </Pressable>
              </View>
              <Pressable
                onPress={() => {
                  hapticTap();
                  router.push(`/orders/${pendingConfirmOrder.id}`);
                }}
                className="items-center rounded-xl bg-emerald-600 py-2"
              >
                <Text className="text-xs font-semibold text-white">
                  Confirm Receipt / Report Issue
                </Text>
              </Pressable>
            </View>
          ) : null}

          {/* 1. Open-Air Minimal AI-Native Hero — exact match for web `AiNativeHero.tsx` */}
          <View className="items-center px-4 pb-6 pt-7">
            <Animated.View entering={fadeInUp(0, 14)} className="items-center gap-3.5">
              <SpringPressable
                haptic="tap"
                scaleTo={0.94}
                onPress={() => verndlyAi.open()}
                accessibilityLabel="Talk to Verndly AI"
              >
                <VerndlyAiOrb
                  size="hero"
                  active={searchStatus === 'loading'}
                  isTypingPrompt={promptInput.trim().length > 0 && searchStatus !== 'loading'}
                />
              </SpringPressable>

              <LiveThoughtPill thoughts={LIVE_THOUGHTS} />
            </Animated.View>

            <Animated.View entering={fadeInUp(70, 16)} className="mt-5 items-center">
              <Text className="text-center text-[36px] font-semibold leading-[38px] tracking-tight text-neutral-950 dark:text-neutral-50">
                Commerce,{'\n'}
                <Text className="text-muted dark:text-muted-dark font-normal">
                  native to intelligence.
                </Text>
              </Text>

              <Text className="text-muted dark:text-muted-dark mt-3 max-w-sm text-center text-[13px] leading-5">
                Ask in plain English to shop verified independent stores across Ghana — or drop
                product photos to launch your storefront in seconds.
              </Text>
            </Animated.View>

            {/* Sliding Mode Switcher + Omnibar */}
            <Animated.View
              entering={fadeInUp(140, 16)}
              layout={LAYOUT_SPRING}
              className="mt-6 w-full gap-3.5"
            >
              <View className="mx-auto w-[280px]">
                <SegmentedPill
                  options={[
                    { key: 'shop', label: 'Shop with AI' },
                    { key: 'sell', label: 'Sell with AI' },
                  ]}
                  value={heroMode}
                  onChange={setHeroMode}
                />
              </View>

              {heroMode === 'shop' ? (
                <Animated.View entering={fadeInUp(0, 8)} layout={LAYOUT_SPRING} className="gap-3">
                  {/* Flat borderless bg-surface omnibar */}
                  <View
                    style={{ backgroundColor: colors.surface }}
                    className="flex-row items-center gap-2.5 rounded-full py-2 pl-4 pr-2"
                  >
                    <VerndlyAiIcon size={22} animated={false} />
                    <TextInput
                      value={promptInput}
                      onChangeText={setPromptInput}
                      placeholder="Ask Verndly AI — e.g. sneakers under GH₵ 350…"
                      placeholderTextColor={colors.muted}
                      returnKeyType="search"
                      onSubmitEditing={() => void runHeroSearch(promptInput)}
                      className="flex-1 py-1.5 text-sm text-neutral-950 dark:text-neutral-50"
                    />
                    {promptInput.length > 0 ? (
                      <Pressable
                        hitSlop={8}
                        onPress={() => {
                          setPromptInput('');
                          setSearchStatus('idle');
                          setSearchResult(null);
                        }}
                      >
                        <Ionicons name="close-circle" size={17} color={colors.muted} />
                      </Pressable>
                    ) : null}
                    <SpringPressable
                      haptic="tap"
                      scaleTo={0.92}
                      disabled={searchStatus === 'loading' || promptInput.trim().length < 2}
                      onPress={() => void runHeroSearch(promptInput)}
                      style={{
                        height: 38,
                        width: 38,
                        borderRadius: 19,
                        backgroundColor: colors.foreground,
                        opacity:
                          searchStatus === 'loading' || promptInput.trim().length < 2 ? 0.35 : 1,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Ionicons name="arrow-up" size={17} color={colors.background} />
                    </SpringPressable>
                  </View>

                  {/* Inline AI Search Answer (mirrors web `HeroSearchAnswer`) */}
                  {searchStatus !== 'idle' ? (
                    <Animated.View
                      entering={fadeInUp(0, 10)}
                      layout={LAYOUT_SPRING}
                      style={{ backgroundColor: colors.surface }}
                      className="gap-3 rounded-3xl p-4"
                    >
                      {searchStatus === 'loading' ? (
                        <View className="gap-2.5">
                          <View className="flex-row items-center gap-2">
                            <VerndlyAiIcon size={18} mood="working" />
                            <Text className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                              Searching verified stores…
                            </Text>
                          </View>
                          <Skeleton width="90%" height={10} radius={5} />
                          <Skeleton width="65%" height={10} radius={5} />
                        </View>
                      ) : searchStatus === 'error' ? (
                        <Text className="text-muted text-xs">{searchError}</Text>
                      ) : searchResult ? (
                        <View className="gap-3">
                          <View className="flex-row items-center justify-between">
                            <View className="flex-row items-center gap-1.5">
                              <VerndlyAiIcon size={16} animated={false} />
                              <Text className="text-muted text-[11px] font-medium">Verndly AI</Text>
                            </View>
                            <Pressable
                              hitSlop={8}
                              onPress={() => verndlyAi.open(searchResult.query)}
                            >
                              <Text className="text-xs font-medium text-neutral-900 dark:text-neutral-100">
                                Continue chat →
                              </Text>
                            </Pressable>
                          </View>

                          <Text className="text-sm leading-5 text-neutral-900 dark:text-neutral-100">
                            {searchResult.summary}
                          </Text>

                          {searchResult.products.length > 0 ? (
                            <ScrollView
                              horizontal
                              showsHorizontalScrollIndicator={false}
                              contentContainerStyle={{ gap: 10 }}
                            >
                              {searchResult.products.map((p) => (
                                <SpringPressable
                                  key={p.id}
                                  haptic="select"
                                  onPress={() =>
                                    router.push({
                                      pathname: '/product/[id]',
                                      params: { id: p.id },
                                    })
                                  }
                                  style={{ width: 138 }}
                                >
                                  <View
                                    style={{
                                      height: 148,
                                      borderRadius: 18,
                                      overflow: 'hidden',
                                      backgroundColor: colors.background,
                                    }}
                                  >
                                    {p.image_urls?.[0] ? (
                                      <Image
                                        source={{ uri: p.image_urls[0] }}
                                        style={{ width: '100%', height: '100%' }}
                                        contentFit="cover"
                                        transition={200}
                                      />
                                    ) : null}
                                  </View>
                                  <Text
                                    numberOfLines={1}
                                    className="mt-1.5 text-xs text-neutral-900 dark:text-neutral-100"
                                  >
                                    {p.title}
                                  </Text>
                                  <Text className="text-accent text-xs font-medium">
                                    {formatPrice(p.price, p.currency)}
                                  </Text>
                                </SpringPressable>
                              ))}
                            </ScrollView>
                          ) : null}
                        </View>
                      ) : null}
                    </Animated.View>
                  ) : null}

                  {/* Browse Shop + 1-Tap Prompt Chips */}
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ gap: 8, paddingVertical: 2 }}
                  >
                    <SpringPressable
                      haptic="tap"
                      onPress={() => router.push('/explore')}
                      style={{ backgroundColor: colors.foreground }}
                      className="flex-row items-center gap-1.5 rounded-full px-4 py-2"
                    >
                      <Text style={{ color: colors.background }} className="text-xs font-semibold">
                        Browse Shop
                      </Text>
                      <Ionicons name="arrow-forward" size={12} color={colors.background} />
                    </SpringPressable>

                    {SHOP_PROMPTS.map((item) => (
                      <SpringPressable
                        key={item.label}
                        haptic="select"
                        onPress={() => void runHeroSearch(item.query)}
                        style={{ backgroundColor: colors.surface }}
                        className="rounded-full px-4 py-2"
                      >
                        <Text className="text-xs font-medium text-neutral-800 dark:text-neutral-200">
                          {item.label}
                        </Text>
                      </SpringPressable>
                    ))}
                  </ScrollView>
                </Animated.View>
              ) : (
                <Animated.View
                  entering={fadeInUp(0, 8)}
                  style={{ backgroundColor: colors.surface }}
                  className="gap-2 rounded-3xl p-2.5"
                >
                  {SELL_CARDS.map((card) => (
                    <SpringPressable
                      key={card.title}
                      haptic="tap"
                      onPress={() =>
                        void WebBrowser.openBrowserAsync(
                          `${WEB_URL}${user?.role === 'SELLER' ? card.path : '/onboarding'}`,
                        )
                      }
                      style={{ backgroundColor: colors.background }}
                      className="flex-row items-center gap-3.5 rounded-2xl p-4"
                    >
                      <Ionicons name={card.icon} size={20} color={colors.accent} />
                      <View className="flex-1">
                        <Text className="text-sm font-semibold text-neutral-950 dark:text-neutral-50">
                          {card.title}
                        </Text>
                        <Text className="text-muted dark:text-muted-dark mt-0.5 text-xs">
                          {card.desc}
                        </Text>
                      </View>
                      <Ionicons name="arrow-forward" size={15} color={colors.muted} />
                    </SpringPressable>
                  ))}
                </Animated.View>
              )}
            </Animated.View>
          </View>

          {/* 2. Shop by Category */}
          {topCategories.length > 0 ? (
            <Animated.View entering={fadeInUp(180, 14)} className="mt-4 px-4">
              <SectionHeader
                eyebrow="Browse the catalog"
                title="Shop by category"
                subtitle="Curated collections across 14 marketplace departments"
                actionLabel="View all"
                onAction={() => router.push('/categories')}
              />

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 10 }}
              >
                {topCategories.map((cat) => {
                  const active = selectedCategory === cat.category;
                  return (
                    <SpringPressable
                      key={cat.id}
                      haptic="select"
                      onPress={() => setSelectedCategory(active ? null : cat.category)}
                      style={{
                        width: 148,
                        height: 184,
                        borderRadius: 24,
                        overflow: 'hidden',
                        backgroundColor: colors.surface,
                      }}
                    >
                      <Image
                        source={{ uri: resolveCategoryImage(cat.category) }}
                        style={StyleSheet.absoluteFill}
                        contentFit="cover"
                        transition={240}
                      />
                      <View
                        style={[
                          StyleSheet.absoluteFill,
                          { backgroundColor: active ? 'rgba(239,68,68,0.45)' : 'rgba(0,0,0,0.34)' },
                        ]}
                      />
                      <View className="flex-1 justify-end p-3.5">
                        <Text numberOfLines={1} className="text-sm font-semibold text-white">
                          {cat.category}
                        </Text>
                        {cat.count > 0 ? (
                          <Text className="mt-0.5 text-[11px] text-white/80">
                            {cat.count} {cat.count === 1 ? 'item' : 'items'}
                          </Text>
                        ) : null}
                      </View>
                    </SpringPressable>
                  );
                })}
              </ScrollView>

              {/* Minimal borderless category filter pills */}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 8, paddingTop: 12 }}
              >
                <MinimalPill
                  label="All"
                  active={selectedCategory === null}
                  onPress={() => setSelectedCategory(null)}
                />
                {categories.map((c) => (
                  <MinimalPill
                    key={c.id}
                    label={c.count > 0 ? `${c.category} (${c.count})` : c.category}
                    active={selectedCategory === c.category}
                    onPress={() =>
                      setSelectedCategory(selectedCategory === c.category ? null : c.category)
                    }
                  />
                ))}
              </ScrollView>
            </Animated.View>
          ) : null}

          {/* 3. Featured Verified Stores */}
          {featuredStores.length > 0 ? (
            <View className="mt-10">
              <View className="px-4">
                <SectionHeader
                  eyebrow="Verified Stores"
                  title="Top storefronts"
                  subtitle="Shop directly from verified independent entrepreneurs"
                  actionLabel="All stores"
                  onAction={() => router.push('/stores')}
                />
              </View>
              <FlatList
                horizontal
                data={featuredStores}
                keyExtractor={(s) => s.id}
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 12, paddingHorizontal: 16 }}
                renderItem={({ item }) => <StoreCard store={item} compact />}
              />
            </View>
          ) : null}

          {/* 4. Featured Marketplace Masonry Grid */}
          <View className="mt-10 px-4">
            <SectionHeader
              eyebrow="Marketplace"
              title={selectedCategory ? selectedCategory : 'Featured picks'}
              subtitle="Authentic items from verified stores across Ghana"
              actionLabel="Browse all"
              onAction={() =>
                router.push({
                  pathname: '/explore',
                  params: selectedCategory ? { category: selectedCategory } : {},
                })
              }
            />
            {featuredProducts.length > 0 ? (
              <MasonryGrid products={featuredProducts} />
            ) : (
              <View
                style={{ backgroundColor: colors.surface }}
                className="items-center rounded-3xl p-8"
              >
                <Text className="text-muted dark:text-muted-dark text-xs">
                  No products found in {selectedCategory} yet.
                </Text>
              </View>
            )}
          </View>

          {/* 5. Top Brands */}
          {brandSections.length > 0 && !selectedCategory ? (
            <View className="mt-10 px-4">
              <SectionHeader
                eyebrow="Popular Labels"
                title="Shop by brand"
                actionLabel="Explore"
                onAction={() => router.push('/explore')}
              />

              <View className="gap-6">
                {brandSections.slice(0, 3).map((b) => (
                  <View
                    key={b.brand}
                    style={{ backgroundColor: colors.surface }}
                    className="rounded-3xl p-4"
                  >
                    <View className="mb-3.5 flex-row items-center justify-between">
                      <View>
                        <Text className="text-base font-semibold text-neutral-950 dark:text-neutral-50">
                          {b.brand}
                        </Text>
                        <Text className="text-muted dark:text-muted-dark text-xs">
                          {b.totalCount} listings
                        </Text>
                      </View>
                      <SpringPressable
                        haptic="select"
                        onPress={() =>
                          router.push({ pathname: '/explore', params: { brand: b.brand } })
                        }
                        style={{ backgroundColor: colors.background }}
                        className="flex-row items-center gap-1 rounded-full px-3.5 py-1.5"
                      >
                        <Text className="text-xs font-medium text-neutral-900 dark:text-neutral-100">
                          See all
                        </Text>
                        <Ionicons name="arrow-forward" size={12} color={colors.foreground} />
                      </SpringPressable>
                    </View>
                    <MasonryGrid products={b.products.slice(0, 2)} />
                  </View>
                ))}
              </View>
            </View>
          ) : null}

          {/* 6. Top Deals */}
          {topDeals.length > 0 && !selectedCategory ? (
            <View className="mt-10 px-4">
              <SectionHeader
                eyebrow="Limited Offers"
                title="Top deals"
                actionLabel="All deals"
                onAction={() =>
                  router.push({ pathname: '/explore', params: { sort: 'discount_desc' } })
                }
              />
              <MasonryGrid products={topDeals.slice(0, 4)} />
            </View>
          ) : null}

          {/* 7. Recently Added */}
          {recentlyAdded.length > 0 && !selectedCategory ? (
            <View className="mt-10 px-4">
              <SectionHeader
                eyebrow="Fresh Arrivals"
                title="Recently added"
                actionLabel="Newest"
                onAction={() => router.push({ pathname: '/explore', params: { sort: 'newest' } })}
              />
              <MasonryGrid products={recentlyAdded.slice(0, 4)} />
            </View>
          ) : null}

          {/* 8. Recently Viewed */}
          {recentlyViewed.length > 0 ? (
            <View className="mt-10">
              <View className="px-4">
                <SectionHeader eyebrow="Your History" title="Recently viewed" />
              </View>
              <FlatList
                horizontal
                data={recentlyViewed}
                keyExtractor={(item) => item.id}
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 12, paddingHorizontal: 16 }}
                renderItem={({ item, index }) => (
                  <View style={{ width: 172 }}>
                    <ProductCard product={item} index={index} />
                  </View>
                )}
              />
            </View>
          ) : null}

          {/* 9. Minimal Marketplace Trust Pillars (matching bottom of web `HomeView`) */}
          <View className="mt-12 gap-2.5 px-4">
            <Text className="text-muted dark:text-muted-dark mb-1 text-[10px] font-medium uppercase tracking-widest">
              Why Ghana shops & sells on Verndly
            </Text>
            {MARKETPLACE_PILLARS.map((p) => (
              <View
                key={p.title}
                style={{ backgroundColor: colors.surface }}
                className="flex-row items-start gap-3.5 rounded-3xl p-4"
              >
                <View
                  style={{ backgroundColor: colors.background }}
                  className="h-9 w-9 items-center justify-center rounded-full"
                >
                  <Ionicons name={p.icon} size={17} color={colors.foreground} />
                </View>
                <View className="flex-1">
                  <Text className="text-sm font-medium text-neutral-950 dark:text-neutral-50">
                    {p.title}
                  </Text>
                  <Text className="text-muted dark:text-muted-dark mt-0.5 text-xs leading-4">
                    {p.desc}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}
