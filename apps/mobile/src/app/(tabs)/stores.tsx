import { Ionicons } from '@expo/vector-icons';
import { useInfiniteQuery } from '@tanstack/react-query';
import React, { useEffect, useMemo, useState } from 'react';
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

import { fadeInUp, MinimalPill } from '@/components/motion';
import { StoreCardSkeleton, StoreListSkeleton } from '@/components/skeleton';
import { StoreCard } from '@/components/store-card';
import { EmptyState, ErrorState, useThemeColors } from '@/components/ui';
import { storeApi, type BrowseStoresParams } from '@/lib/api';

const PAGE_SIZE = 12;

type StoreSort = NonNullable<BrowseStoresParams['sort']>;

const SORTS: { key: StoreSort; label: string }[] = [
  { key: 'default', label: 'Featured' },
  { key: 'newest', label: 'Newest' },
  { key: 'products', label: 'Most Products' },
  { key: 'alphabetical', label: 'A → Z' },
];

export default function StoresScreen() {
  const colors = useThemeColors();
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [sort, setSort] = useState<StoreSort>('default');
  const [proOnly, setProOnly] = useState(false);

  useEffect(() => {
    const id = setTimeout(() => setDebouncedSearch(searchInput.trim()), 280);
    return () => clearTimeout(id);
  }, [searchInput]);

  const storesQuery = useInfiniteQuery({
    queryKey: ['stores-directory', { search: debouncedSearch, sort, proOnly }],
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      storeApi.browse({
        page: pageParam,
        limit: PAGE_SIZE,
        search: debouncedSearch || undefined,
        sort,
        is_pro: proOnly || undefined,
      }),
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : null),
  });

  const stores = useMemo(
    () => storesQuery.data?.pages.flatMap((p) => p.stores ?? []) ?? [],
    [storesQuery.data],
  );
  const totalStores = storesQuery.data?.pages[0]?.total ?? stores.length;

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.background }}>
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
        <View className="flex-row items-baseline justify-between">
          <Text className="text-2xl font-semibold tracking-tight text-neutral-950 dark:text-neutral-50">
            Stores
          </Text>
          <Text className="text-muted dark:text-muted-dark text-xs">{totalStores} verified</Text>
        </View>

        <View
          style={{ backgroundColor: colors.surface }}
          className="flex-row items-center gap-2 rounded-full px-4"
        >
          <Ionicons name="search" size={16} color={colors.muted} />
          <TextInput
            value={searchInput}
            onChangeText={setSearchInput}
            placeholder="Search stores by name, handle, or city…"
            placeholderTextColor={colors.muted}
            returnKeyType="search"
            className="h-11 flex-1 text-sm text-neutral-950 dark:text-neutral-50"
          />
          {searchInput.length > 0 ? (
            <Pressable onPress={() => setSearchInput('')} hitSlop={8}>
              <Ionicons name="close-circle" size={17} color={colors.muted} />
            </Pressable>
          ) : null}
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ alignItems: 'center', gap: 8 }}
        >
          {SORTS.map((s) => (
            <MinimalPill
              key={s.key}
              label={s.label}
              active={sort === s.key}
              onPress={() => setSort(s.key)}
            />
          ))}
          <MinimalPill
            label="PRO"
            icon="sparkles"
            active={proOnly}
            tone="accent"
            onPress={() => setProOnly((v) => !v)}
          />
        </ScrollView>
      </View>

      {storesQuery.isPending ? (
        <ScrollView style={{ flex: 1 }} scrollEnabled={false}>
          <StoreListSkeleton count={3} />
        </ScrollView>
      ) : storesQuery.isError ? (
        <ErrorState message={storesQuery.error.message} onRetry={() => storesQuery.refetch()} />
      ) : (
        <FlatList
          style={{ flex: 1 }}
          data={stores}
          keyExtractor={(s) => s.id}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ gap: 16, padding: 16, paddingBottom: 116 }}
          renderItem={({ item, index }) => (
            <Animated.View entering={fadeInUp(Math.min(index, 6) * 45, 14)}>
              <StoreCard store={item} />
            </Animated.View>
          )}
          refreshControl={
            <RefreshControl
              refreshing={storesQuery.isRefetching && !storesQuery.isFetchingNextPage}
              onRefresh={() => {
                void storesQuery.refetch();
              }}
              tintColor={colors.accent}
            />
          }
          onEndReachedThreshold={0.4}
          onEndReached={() => {
            if (storesQuery.hasNextPage && !storesQuery.isFetchingNextPage) {
              void storesQuery.fetchNextPage();
            }
          }}
          ListEmptyComponent={
            <EmptyState
              icon="storefront-outline"
              title="No stores found"
              message="Try clearing your search or turning off the PRO filter."
              action={{
                title: 'Show all stores',
                onPress: () => {
                  setSearchInput('');
                  setProOnly(false);
                  setSort('default');
                },
              }}
            />
          }
          ListFooterComponent={
            storesQuery.isFetchingNextPage ? (
              <View className="py-4">
                <StoreCardSkeleton />
              </View>
            ) : undefined
          }
        />
      )}
    </SafeAreaView>
  );
}
