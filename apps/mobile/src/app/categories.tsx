import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import {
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

import { fadeInUp, IconCircleButton, SegmentedPill, SpringPressable } from '@/components/motion';
import { CategoriesSkeleton } from '@/components/skeleton';
import { EmptyState, ErrorState, SectionHeader, useThemeColors } from '@/components/ui';
import { catalogApi, productApi, type Brand, type CatalogChild } from '@/lib/api';
import { resolveCategoryImage } from '@/lib/format';

type ViewTab = 'all' | 'categories' | 'brands';

interface MergedCategory {
  id: string;
  name: string;
  count: number;
  image_url?: string | null;
  children: CatalogChild[];
}

export default function CategoriesScreen() {
  const router = useRouter();
  const colors = useThemeColors();

  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState<ViewTab>('all');

  const categoriesQuery = useQuery({
    queryKey: ['categories-gallery'],
    queryFn: productApi.categories,
    staleTime: 5 * 60_000,
  });

  const catalogTreeQuery = useQuery({
    queryKey: ['catalog-tree'],
    queryFn: catalogApi.tree,
    staleTime: 5 * 60_000,
  });

  const brandsQuery = useQuery({
    queryKey: ['brands-gallery'],
    queryFn: () => productApi.brands(50),
    staleTime: 5 * 60_000,
  });

  const categories = useMemo<MergedCategory[]>(() => {
    const countMap = new Map<string, { count: number; image_url?: string | null }>();
    for (const c of categoriesQuery.data ?? []) {
      countMap.set(c.category.toLowerCase(), { count: c.count, image_url: c.image_url });
    }
    const tree = catalogTreeQuery.data ?? [];
    if (tree.length > 0) {
      return tree.map((node) => {
        const meta = countMap.get(node.name.toLowerCase());
        return {
          id: node.id,
          name: node.name,
          count: meta?.count ?? 0,
          image_url: meta?.image_url ?? null,
          children: node.children ?? [],
        };
      });
    }
    return (categoriesQuery.data ?? [])
      .filter((c) => c.count > 0 || c.name)
      .map((c) => ({
        id: c.id || c.name,
        name: c.category || c.name,
        count: c.count,
        image_url: c.image_url ?? null,
        children: [],
      }));
  }, [categoriesQuery.data, catalogTreeQuery.data]);

  const brands = useMemo(() => brandsQuery.data ?? [], [brandsQuery.data]);
  const query = searchQuery.trim().toLowerCase();

  const filteredCategories = useMemo(() => {
    if (!query) return categories;
    return categories.filter(
      (c) =>
        c.name.toLowerCase().includes(query) ||
        c.children.some((sub) => sub.name.toLowerCase().includes(query)),
    );
  }, [categories, query]);

  const filteredBrands = useMemo(() => {
    if (!query) return brands;
    return brands.filter(
      (b) => b.name.toLowerCase().includes(query) || b.brand.toLowerCase().includes(query),
    );
  }, [brands, query]);

  const isLoading =
    (categoriesQuery.isPending && catalogTreeQuery.isPending) || brandsQuery.isPending;
  const isError = categoriesQuery.isError && catalogTreeQuery.isError;
  const errorMessage = categoriesQuery.error?.message || 'Failed to load categories';

  const onRefresh = async () => {
    await Promise.all([
      categoriesQuery.refetch(),
      catalogTreeQuery.refetch(),
      brandsQuery.refetch(),
    ]);
  };

  const openCategory = (categoryName: string, subcategoryName?: string) => {
    router.push({
      pathname: '/explore',
      params: {
        category: categoryName,
        ...(subcategoryName ? { subcategory: subcategoryName } : {}),
      },
    });
  };

  const handleBrandPress = (brand: Brand) => {
    router.push({
      pathname: '/explore',
      params: { brand: brand.brand || brand.name },
    });
  };

  const hasResults =
    (activeTab === 'all' && (filteredCategories.length > 0 || filteredBrands.length > 0)) ||
    (activeTab === 'categories' && filteredCategories.length > 0) ||
    (activeTab === 'brands' && filteredBrands.length > 0);

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.background }}>
      <View
        style={{
          paddingHorizontal: 16,
          paddingTop: 8,
          paddingBottom: 14,
          gap: 12,
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: colors.border,
          backgroundColor: colors.background,
        }}
      >
        <View className="flex-row items-center gap-3">
          <IconCircleButton
            icon="arrow-back"
            size={36}
            iconSize={18}
            accessibilityLabel="Go back"
            onPress={() => router.back()}
          />
          <View>
            <Text className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-neutral-50">
              Departments & Brands
            </Text>
            <Text className="text-muted dark:text-muted-dark text-[11px]">
              {categories.length} departments · {brands.length} brands
            </Text>
          </View>
        </View>

        <View
          style={{ backgroundColor: colors.surface }}
          className="h-11 flex-row items-center gap-2.5 rounded-full px-4"
        >
          <Ionicons name="search" size={16} color={colors.muted} />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search shirts, sneakers, electronics, brands…"
            placeholderTextColor={colors.muted}
            returnKeyType="search"
            className="h-full flex-1 text-sm text-neutral-950 dark:text-neutral-50"
          />
          {searchQuery.length > 0 ? (
            <Pressable onPress={() => setSearchQuery('')} hitSlop={8}>
              <Ionicons name="close-circle" size={18} color={colors.muted} />
            </Pressable>
          ) : null}
        </View>

        <SegmentedPill
          options={[
            { key: 'all', label: 'All' },
            { key: 'categories', label: `Departments (${filteredCategories.length})` },
            { key: 'brands', label: `Brands (${filteredBrands.length})` },
          ]}
          value={activeTab}
          onChange={setActiveTab}
        />
      </View>

      {isLoading ? (
        <ScrollView style={{ flex: 1 }} scrollEnabled={false}>
          <CategoriesSkeleton />
        </ScrollView>
      ) : isError ? (
        <ErrorState message={errorMessage} onRetry={onRefresh} />
      ) : !hasResults ? (
        <EmptyState
          icon="search-outline"
          title="No results found"
          message={`Nothing matched "${searchQuery}".`}
          action={{ title: 'Clear search', onPress: () => setSearchQuery('') }}
        />
      ) : (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: 16, gap: 24, paddingBottom: 48 }}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={categoriesQuery.isRefetching || catalogTreeQuery.isRefetching}
              onRefresh={onRefresh}
              tintColor={colors.accent}
            />
          }
        >
          {activeTab !== 'brands' && filteredCategories.length > 0 ? (
            <View className="gap-3.5">
              <SectionHeader
                eyebrow="Catalog"
                title="Departments"
                subtitle="Tap any department or subcategory to shop"
              />

              <View className="gap-3.5">
                {filteredCategories.map((cat, idx) => {
                  const bgUrl = resolveCategoryImage(cat.name, cat.image_url);
                  return (
                    <Animated.View
                      key={cat.id}
                      entering={fadeInUp(Math.min(idx, 8) * 35, 12)}
                      style={{
                        borderRadius: 24,
                        overflow: 'hidden',
                        backgroundColor: colors.surface,
                      }}
                    >
                      <SpringPressable
                        haptic="select"
                        onPress={() => openCategory(cat.name)}
                        style={{ height: 112, position: 'relative' }}
                      >
                        <Image
                          source={{ uri: bgUrl }}
                          style={StyleSheet.absoluteFill}
                          contentFit="cover"
                          transition={200}
                        />
                        <View
                          style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.42)' }]}
                        />
                        <View className="flex-1 justify-between p-4">
                          <View className="flex-row items-center justify-between">
                            <View className="rounded-full bg-black/40 px-2.5 py-0.5">
                              <Text className="text-[10px] font-medium text-white">
                                {cat.count > 0
                                  ? `${cat.count} ${cat.count === 1 ? 'item' : 'items'}`
                                  : `${cat.children.length} subcategories`}
                              </Text>
                            </View>
                            <Ionicons name="arrow-forward" size={15} color="#fff" />
                          </View>
                          <Text className="text-lg font-semibold tracking-tight text-white">
                            {cat.name}
                          </Text>
                        </View>
                      </SpringPressable>

                      {cat.children.length > 0 ? (
                        <View className="flex-row flex-wrap gap-1.5 p-3">
                          {cat.children.map((sub) => (
                            <SpringPressable
                              key={sub.id}
                              haptic="select"
                              scaleTo={0.95}
                              onPress={() => openCategory(cat.name, sub.name)}
                              style={{ backgroundColor: colors.background }}
                              className="rounded-full px-3 py-1.5"
                            >
                              <Text className="text-xs font-medium text-neutral-800 dark:text-neutral-200">
                                {sub.name}
                              </Text>
                            </SpringPressable>
                          ))}
                        </View>
                      ) : null}
                    </Animated.View>
                  );
                })}
              </View>
            </View>
          ) : null}

          {activeTab !== 'categories' && filteredBrands.length > 0 ? (
            <View className="gap-3.5">
              <SectionHeader eyebrow="Labels" title="Top brands" />

              <View className="flex-row flex-wrap gap-2">
                {filteredBrands.map((b) => (
                  <SpringPressable
                    key={b.id || b.name}
                    haptic="select"
                    onPress={() => handleBrandPress(b)}
                    style={{ backgroundColor: colors.surface }}
                    className="flex-row items-center gap-2 rounded-full px-4 py-2.5"
                  >
                    <Text className="text-xs font-medium text-neutral-900 dark:text-neutral-100">
                      {b.brand || b.name}
                    </Text>
                    <Text className="text-muted dark:text-muted-dark text-[11px]">{b.count}</Text>
                  </SpringPressable>
                ))}
              </View>
            </View>
          ) : null}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}
