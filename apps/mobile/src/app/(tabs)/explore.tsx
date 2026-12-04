import { Ionicons } from '@expo/vector-icons';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Modal,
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

import { VerndlyAiIcon } from '@/components/ai-orb';
import { MasonryGrid } from '@/components/masonry-grid';
import { fadeInUp, IconCircleButton, MinimalPill, SpringPressable } from '@/components/motion';
import { MasonrySkeleton } from '@/components/skeleton';
import { Button, EmptyState, ErrorState, useThemeColors } from '@/components/ui';
import { catalogApi, productApi, type ProductCondition, type ProductSort } from '@/lib/api';
import { hapticSelect, hapticTap } from '@/lib/haptics';
import { useVerndlyAi } from '@/providers/ai-provider';

const PAGE_SIZE = 20;

const SORTS: { key: ProductSort; label: string }[] = [
  { key: 'newest', label: 'Newest' },
  { key: 'popular', label: 'Popular' },
  { key: 'price_asc', label: 'Low → High' },
  { key: 'price_desc', label: 'High → Low' },
  { key: 'discount_desc', label: 'Best Deals' },
];

const CONDITIONS: { key: ProductCondition; label: string }[] = [
  { key: 'new', label: 'Brand New' },
  { key: 'used', label: 'Pre-owned' },
  { key: 'refurbished', label: 'Refurbished' },
];

export default function ExploreScreen() {
  const params = useLocalSearchParams<{
    category?: string;
    subcategory?: string;
    brand?: string;
    sort?: ProductSort;
    q?: string;
  }>();
  const colors = useThemeColors();
  const router = useRouter();
  const verndlyAi = useVerndlyAi();

  const [searchInput, setSearchInput] = useState(params.q ?? '');
  const [debouncedSearch, setDebouncedSearch] = useState(params.q ?? '');
  const [category, setCategory] = useState<string | null>(params.category ?? null);
  const [subcategory, setSubcategory] = useState<string | null>(params.subcategory ?? null);
  const [brand, setBrand] = useState<string | null>(params.brand ?? null);
  const [sort, setSort] = useState<ProductSort>(params.sort ?? 'newest');
  const [condition, setCondition] = useState<ProductCondition | null>(null);
  const [inStockOnly, setInStockOnly] = useState(false);
  const [dealsOnly, setDealsOnly] = useState(false);
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);

  useEffect(() => {
    if (params.category !== undefined) {
      setCategory(params.category || null);
      if (params.subcategory === undefined) setSubcategory(null);
    }
  }, [params.category, params.subcategory]);

  useEffect(() => {
    if (params.subcategory !== undefined) setSubcategory(params.subcategory || null);
  }, [params.subcategory]);

  useEffect(() => {
    if (params.brand !== undefined) setBrand(params.brand || null);
  }, [params.brand]);

  useEffect(() => {
    if (params.sort) setSort(params.sort);
  }, [params.sort]);

  useEffect(() => {
    if (params.q !== undefined) setSearchInput(params.q);
  }, [params.q]);

  useEffect(() => {
    const id = setTimeout(() => setDebouncedSearch(searchInput.trim()), 280);
    return () => clearTimeout(id);
  }, [searchInput]);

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

  const brandsQuery = useQuery({
    queryKey: ['brands'],
    queryFn: () => productApi.brands(40),
    staleTime: 5 * 60_000,
  });

  const catalogTree = useMemo(() => catalogTreeQuery.data ?? [], [catalogTreeQuery.data]);
  const activeParentNode = useMemo(
    () =>
      category
        ? (catalogTree.find((n) => n.name.toLowerCase() === category.toLowerCase()) ?? null)
        : null,
    [catalogTree, category],
  );
  const availableSubcategories = useMemo(
    () => activeParentNode?.children ?? [],
    [activeParentNode],
  );

  const categoryList = useMemo(() => {
    const countMap = new Map<string, number>();
    for (const c of categoriesQuery.data ?? []) {
      countMap.set(c.category.toLowerCase(), c.count);
    }
    if (catalogTree.length > 0) {
      return catalogTree.map((node) => ({
        name: node.name,
        count: countMap.get(node.name.toLowerCase()) ?? 0,
      }));
    }
    return (categoriesQuery.data ?? [])
      .filter((c) => c.count > 0)
      .map((c) => ({ name: c.category, count: c.count }));
  }, [catalogTree, categoriesQuery.data]);

  const parsedMin = minPrice.trim() ? Number(minPrice) : undefined;
  const parsedMax = maxPrice.trim() ? Number(maxPrice) : undefined;

  const productsQuery = useInfiniteQuery({
    queryKey: [
      'explore-products',
      {
        search: debouncedSearch,
        category,
        subcategory,
        brand,
        sort,
        condition,
        inStockOnly,
        dealsOnly,
        minPrice: parsedMin,
        maxPrice: parsedMax,
      },
    ],
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      productApi.list({
        page: pageParam,
        limit: PAGE_SIZE,
        search: debouncedSearch || undefined,
        category: category ?? undefined,
        subcategory: subcategory ?? undefined,
        brand: brand ?? undefined,
        sort,
        condition: condition ?? undefined,
        inStock: inStockOnly || undefined,
        hasDiscount: dealsOnly || undefined,
        minPrice: Number.isFinite(parsedMin) ? parsedMin : undefined,
        maxPrice: Number.isFinite(parsedMax) ? parsedMax : undefined,
      }),
    getNextPageParam: (last) => (last.meta.page < last.meta.totalPages ? last.meta.page + 1 : null),
  });

  const products = useMemo(
    () => productsQuery.data?.pages.flatMap((p) => p.data) ?? [],
    [productsQuery.data],
  );
  const totalCount = productsQuery.data?.pages[0]?.meta.total ?? products.length;

  const activeFilterCount =
    (condition ? 1 : 0) +
    (inStockOnly ? 1 : 0) +
    (dealsOnly ? 1 : 0) +
    (brand ? 1 : 0) +
    (parsedMin !== undefined ? 1 : 0) +
    (parsedMax !== undefined ? 1 : 0);

  function resetAllFilters() {
    hapticTap();
    setCategory(null);
    setSubcategory(null);
    setBrand(null);
    setCondition(null);
    setInStockOnly(false);
    setDealsOnly(false);
    setMinPrice('');
    setMaxPrice('');
    setSort('newest');
    setSearchInput('');
  }

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.background }}>
      {/* Clean Minimal Header */}
      <View
        style={{
          paddingHorizontal: 16,
          paddingTop: 8,
          paddingBottom: 12,
          gap: 10,
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: colors.border,
          backgroundColor: colors.background,
        }}
      >
        <View className="flex-row items-center justify-between">
          <View className="flex-row items-baseline gap-2">
            <Text className="text-2xl font-semibold tracking-tight text-neutral-950 dark:text-neutral-50">
              Shop
            </Text>
            <Text className="text-muted dark:text-muted-dark text-xs">
              {totalCount} {totalCount === 1 ? 'item' : 'items'}
            </Text>
          </View>

          <SpringPressable
            haptic="tap"
            onPress={() => setFilterOpen(true)}
            style={{ backgroundColor: colors.surface }}
            className="flex-row items-center gap-1.5 rounded-full px-3.5 py-2"
          >
            <Ionicons name="options-outline" size={15} color={colors.foreground} />
            <Text className="text-xs font-medium text-neutral-900 dark:text-neutral-100">
              Filters
            </Text>
            {activeFilterCount > 0 ? (
              <View className="bg-accent h-4 min-w-[16px] items-center justify-center rounded-full px-1">
                <Text className="text-[10px] font-semibold text-white">{activeFilterCount}</Text>
              </View>
            ) : null}
          </SpringPressable>
        </View>

        {/* Flat borderless bg-surface Search + Ask AI Pill */}
        <View
          style={{ backgroundColor: colors.surface }}
          className="flex-row items-center gap-2 rounded-full py-1.5 pl-4 pr-1.5"
        >
          <Ionicons name="search" size={16} color={colors.muted} />
          <TextInput
            value={searchInput}
            onChangeText={setSearchInput}
            placeholder="Search products, brands, or stores…"
            placeholderTextColor={colors.muted}
            returnKeyType="search"
            className="flex-1 py-1.5 text-sm text-neutral-950 dark:text-neutral-50"
          />
          {searchInput.length > 0 ? (
            <Pressable onPress={() => setSearchInput('')} hitSlop={8}>
              <Ionicons name="close-circle" size={17} color={colors.muted} />
            </Pressable>
          ) : null}
          <SpringPressable
            haptic="tap"
            scaleTo={0.94}
            onPress={() => verndlyAi.open(searchInput.trim() || undefined)}
            style={{ backgroundColor: colors.background }}
            className="flex-row items-center gap-1.5 rounded-full px-3 py-1.5"
          >
            <VerndlyAiIcon size={16} isTypingPrompt={searchInput.trim().length > 0} />
            <Text className="text-xs font-medium text-neutral-900 dark:text-neutral-100">AI</Text>
          </SpringPressable>
        </View>

        {/* Category Pills */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 8 }}
        >
          <MinimalPill
            label="All"
            active={category === null}
            onPress={() => {
              setCategory(null);
              setSubcategory(null);
            }}
          />
          {categoryList.map((c) => (
            <MinimalPill
              key={c.name}
              label={c.count > 0 ? `${c.name} (${c.count})` : c.name}
              active={category === c.name}
              onPress={() => {
                const next = category === c.name ? null : c.name;
                setCategory(next);
                setSubcategory(null);
              }}
            />
          ))}
          <MinimalPill
            label="Departments"
            icon="apps-outline"
            onPress={() => router.push('/categories')}
          />
        </ScrollView>

        {/* Animated Subcategory Strip */}
        {availableSubcategories.length > 0 ? (
          <Animated.View entering={fadeInUp(0, 6)}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 6 }}
            >
              <SpringPressable
                haptic="select"
                onPress={() => setSubcategory(null)}
                style={{
                  backgroundColor: subcategory === null ? colors.accent : colors.surface,
                }}
                className="rounded-full px-3 py-1"
              >
                <Text
                  className="text-[11px] font-medium"
                  style={{ color: subcategory === null ? '#ffffff' : colors.muted }}
                >
                  All {category}
                </Text>
              </SpringPressable>
              {availableSubcategories.map((sub) => {
                const active = subcategory === sub.name;
                return (
                  <SpringPressable
                    key={sub.id}
                    haptic="select"
                    onPress={() => setSubcategory(active ? null : sub.name)}
                    style={{
                      backgroundColor: active ? colors.accent : colors.surface,
                    }}
                    className="rounded-full px-3 py-1"
                  >
                    <Text
                      className="text-[11px] font-medium"
                      style={{ color: active ? '#ffffff' : colors.foreground }}
                    >
                      {sub.name}
                    </Text>
                  </SpringPressable>
                );
              })}
            </ScrollView>
          </Animated.View>
        ) : null}

        {/* Minimal Sort Row */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 6 }}
        >
          {SORTS.map((s) => {
            const active = sort === s.key;
            return (
              <Pressable
                key={s.key}
                onPress={() => {
                  hapticSelect();
                  setSort(s.key);
                }}
                style={{
                  backgroundColor: active ? colors.foreground : 'transparent',
                }}
                className="rounded-full px-3 py-1"
              >
                <Text
                  className="text-[11px] font-medium"
                  style={{ color: active ? colors.background : colors.muted }}
                >
                  {s.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {/* Active filter tags */}
      {subcategory || brand || condition || inStockOnly || dealsOnly ? (
        <View
          className="flex-row flex-wrap items-center gap-1.5 px-4 py-2"
          style={{
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: colors.border,
          }}
        >
          {subcategory ? (
            <Pressable
              onPress={() => setSubcategory(null)}
              className="flex-row items-center gap-1 rounded-full bg-neutral-900 px-2.5 py-1 dark:bg-white"
            >
              <Text className="text-[11px] font-medium text-white dark:text-neutral-950">
                {subcategory}
              </Text>
              <Ionicons name="close" size={12} color={colors.dark ? '#0a0a0a' : '#fff'} />
            </Pressable>
          ) : null}
          {brand ? (
            <Pressable
              onPress={() => setBrand(null)}
              className="flex-row items-center gap-1 rounded-full bg-neutral-900 px-2.5 py-1 dark:bg-white"
            >
              <Text className="text-[11px] font-medium text-white dark:text-neutral-950">
                {brand}
              </Text>
              <Ionicons name="close" size={12} color={colors.dark ? '#0a0a0a' : '#fff'} />
            </Pressable>
          ) : null}
          {condition ? (
            <Pressable
              onPress={() => setCondition(null)}
              className="flex-row items-center gap-1 rounded-full bg-neutral-900 px-2.5 py-1 dark:bg-white"
            >
              <Text className="text-[11px] font-medium capitalize text-white dark:text-neutral-950">
                {condition}
              </Text>
              <Ionicons name="close" size={12} color={colors.dark ? '#0a0a0a' : '#fff'} />
            </Pressable>
          ) : null}
          {inStockOnly ? (
            <Pressable
              onPress={() => setInStockOnly(false)}
              className="flex-row items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-1"
            >
              <Text className="text-[11px] font-medium text-white">In stock</Text>
              <Ionicons name="close" size={12} color="#fff" />
            </Pressable>
          ) : null}
          {dealsOnly ? (
            <Pressable
              onPress={() => setDealsOnly(false)}
              className="bg-accent flex-row items-center gap-1 rounded-full px-2.5 py-1"
            >
              <Text className="text-[11px] font-medium text-white">On sale</Text>
              <Ionicons name="close" size={12} color="#fff" />
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {/* Product Grid */}
      {productsQuery.isPending ? (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: 16 }}
          scrollEnabled={false}
        >
          <MasonrySkeleton count={8} />
        </ScrollView>
      ) : productsQuery.isError ? (
        <ErrorState message={productsQuery.error.message} onRetry={() => productsQuery.refetch()} />
      ) : products.length === 0 ? (
        <EmptyState
          icon="search-outline"
          title="No matching products"
          message="Try clearing filters or ask Verndly AI to search in plain English."
          action={{ title: 'Reset filters', onPress: resetAllFilters }}
        />
      ) : (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: 16, paddingBottom: 116 }}
          showsVerticalScrollIndicator={false}
          scrollEventThrottle={200}
          onScroll={({ nativeEvent }) => {
            const { layoutMeasurement, contentOffset, contentSize } = nativeEvent;
            const nearEnd = layoutMeasurement.height + contentOffset.y >= contentSize.height - 600;
            if (nearEnd && productsQuery.hasNextPage && !productsQuery.isFetchingNextPage) {
              void productsQuery.fetchNextPage();
            }
          }}
          refreshControl={
            <RefreshControl
              refreshing={productsQuery.isRefetching && !productsQuery.isFetchingNextPage}
              onRefresh={() => {
                void productsQuery.refetch();
              }}
              tintColor={colors.accent}
            />
          }
        >
          <MasonryGrid products={products} />
          {productsQuery.isFetchingNextPage ? (
            <View className="pt-5">
              <MasonrySkeleton count={2} />
            </View>
          ) : null}
        </ScrollView>
      )}

      {/* Minimal Filter Modal */}
      <Modal
        visible={filterOpen}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setFilterOpen(false)}
      >
        <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
          <View
            className="flex-row items-center justify-between px-4 py-3.5"
            style={{
              borderBottomWidth: StyleSheet.hairlineWidth,
              borderBottomColor: colors.border,
            }}
          >
            <Text className="text-base font-semibold text-neutral-950 dark:text-neutral-50">
              Filters
            </Text>
            <IconCircleButton
              icon="close"
              size={34}
              iconSize={18}
              accessibilityLabel="Close filters"
              onPress={() => setFilterOpen(false)}
            />
          </View>

          <ScrollView className="flex-1" contentContainerStyle={{ gap: 24, padding: 16 }}>
            <View className="gap-2.5">
              <Text className="text-muted text-[11px] font-medium uppercase tracking-wider">
                Availability & Deals
              </Text>
              <View className="flex-row gap-2.5">
                <MinimalPill
                  label="In Stock Only"
                  icon="checkmark-circle-outline"
                  active={inStockOnly}
                  onPress={() => setInStockOnly((v) => !v)}
                />
                <MinimalPill
                  label="Discounts Only"
                  icon="pricetag-outline"
                  active={dealsOnly}
                  tone="accent"
                  onPress={() => setDealsOnly((v) => !v)}
                />
              </View>
            </View>

            <View className="gap-2.5">
              <Text className="text-muted text-[11px] font-medium uppercase tracking-wider">
                Condition
              </Text>
              <View className="flex-row flex-wrap gap-2">
                {CONDITIONS.map((c) => (
                  <MinimalPill
                    key={c.key}
                    label={c.label}
                    active={condition === c.key}
                    onPress={() => setCondition(condition === c.key ? null : c.key)}
                  />
                ))}
              </View>
            </View>

            <View className="gap-2.5">
              <Text className="text-muted text-[11px] font-medium uppercase tracking-wider">
                Price Range (GH₵)
              </Text>
              <View className="flex-row items-center gap-3">
                <TextInput
                  value={minPrice}
                  onChangeText={setMinPrice}
                  placeholder="Min"
                  placeholderTextColor={colors.muted}
                  keyboardType="numeric"
                  style={{ backgroundColor: colors.surface }}
                  className="h-11 flex-1 rounded-2xl px-4 text-sm text-neutral-950 dark:text-neutral-50"
                />
                <Text className="text-muted text-xs">to</Text>
                <TextInput
                  value={maxPrice}
                  onChangeText={setMaxPrice}
                  placeholder="Max"
                  placeholderTextColor={colors.muted}
                  keyboardType="numeric"
                  style={{ backgroundColor: colors.surface }}
                  className="h-11 flex-1 rounded-2xl px-4 text-sm text-neutral-950 dark:text-neutral-50"
                />
              </View>
            </View>

            {(brandsQuery.data ?? []).length > 0 ? (
              <View className="gap-2.5">
                <Text className="text-muted text-[11px] font-medium uppercase tracking-wider">
                  Brand
                </Text>
                <View className="flex-row flex-wrap gap-2">
                  {(brandsQuery.data ?? []).map((b) => (
                    <MinimalPill
                      key={b.brand}
                      label={`${b.brand} (${b.count})`}
                      active={brand === b.brand}
                      onPress={() => setBrand(brand === b.brand ? null : b.brand)}
                    />
                  ))}
                </View>
              </View>
            ) : null}
          </ScrollView>

          <View
            className="flex-row gap-3 p-4"
            style={{
              borderTopWidth: StyleSheet.hairlineWidth,
              borderTopColor: colors.border,
            }}
          >
            <Button title="Reset" variant="outline" onPress={resetAllFilters} className="flex-1" />
            <Button
              title={`Show ${totalCount}`}
              onPress={() => setFilterOpen(false)}
              className="flex-1"
            />
          </View>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}
