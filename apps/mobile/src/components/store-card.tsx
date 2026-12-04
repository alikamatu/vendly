import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { SpringPressable } from '@/components/motion';
import { useThemeColors } from '@/components/ui';
import type { BrowseStore, ShowcaseProduct, TopProVendor } from '@/lib/api';
import { formatPrice } from '@/lib/format';
import { hapticSelect } from '@/lib/haptics';

export type StoreCardItem =
  | BrowseStore
  | (TopProVendor & { is_verified?: boolean; products?: ShowcaseProduct[] });

export function StoreCard({ store, compact = false }: { store: StoreCardItem; compact?: boolean }) {
  const router = useRouter();
  const colors = useThemeColors();
  const previewProducts: ShowcaseProduct[] = (
    'products' in store && Array.isArray(store.products) ? store.products : []
  ).slice(0, 3);

  function openStore() {
    hapticSelect();
    router.push({ pathname: '/store/[slug]', params: { slug: store.store_link } });
  }

  return (
    <SpringPressable
      onPress={openStore}
      scaleTo={0.975}
      style={[
        {
          borderRadius: 28,
          overflow: 'hidden',
          backgroundColor: colors.surface,
        },
        compact ? { width: 288 } : null,
      ]}
    >
      {/* Header strip */}
      <View className="relative h-20 bg-neutral-900">
        {store.banner_url ? (
          <Image
            source={{ uri: store.banner_url }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
          />
        ) : null}
        <View className="absolute inset-0 bg-black/25" />

        {store.is_pro ? (
          <View className="bg-accent absolute right-3 top-3 flex-row items-center gap-1 rounded-full px-2.5 py-1">
            <Ionicons name="sparkles" size={10} color="#fff" />
            <Text className="text-[9px] font-semibold uppercase tracking-wider text-white">
              PRO
            </Text>
          </View>
        ) : null}
      </View>

      <View className="px-4 pb-4">
        <View className="-mt-8 mb-2.5 flex-row items-end justify-between">
          <View
            className="h-16 w-16 overflow-hidden rounded-2xl bg-neutral-900"
            style={{ borderWidth: 3, borderColor: colors.surface }}
          >
            {store.logo_url ? (
              <Image
                source={{ uri: store.logo_url }}
                style={{ width: '100%', height: '100%' }}
                contentFit="cover"
              />
            ) : (
              <View className="flex-1 items-center justify-center bg-neutral-900">
                <Text className="text-xl font-semibold text-white">
                  {store.store_name.charAt(0).toUpperCase()}
                </Text>
              </View>
            )}
          </View>

          {store.location ? (
            <View
              style={{ backgroundColor: colors.background }}
              className="flex-row items-center gap-1 rounded-full px-2.5 py-1"
            >
              <Ionicons name="location-outline" size={11} color={colors.muted} />
              <Text
                numberOfLines={1}
                className="text-muted dark:text-muted-dark max-w-[140px] text-[11px]"
              >
                {store.location}
              </Text>
            </View>
          ) : null}
        </View>

        <View className="flex-row items-center gap-1.5">
          <Text
            numberOfLines={1}
            className="flex-shrink text-base font-semibold tracking-tight text-neutral-950 dark:text-neutral-50"
          >
            {store.store_name}
          </Text>
          {'is_verified' in store && store.is_verified ? (
            <Ionicons name="checkmark-circle" size={15} color="#3b82f6" />
          ) : null}
          {store.is_shop_open === false ? (
            <View className="rounded-full bg-amber-500/15 px-2 py-0.5">
              <Text className="text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                Closed
              </Text>
            </View>
          ) : null}
        </View>
        <Text className="text-muted dark:text-muted-dark text-xs">@{store.store_link}</Text>

        {store.bio ? (
          <Text
            numberOfLines={2}
            className="text-muted dark:text-muted-dark mt-1.5 text-xs leading-4"
          >
            {store.bio}
          </Text>
        ) : null}

        {/* 3-column cover showcase */}
        <View className="mt-3 flex-row gap-2">
          {[0, 1, 2].map((idx) => {
            const item = previewProducts[idx];
            if (!item) {
              return (
                <View
                  key={idx}
                  style={{ backgroundColor: colors.background }}
                  className="aspect-square flex-1 items-center justify-center rounded-2xl"
                >
                  <Ionicons name="cube-outline" size={15} color={colors.muted} />
                </View>
              );
            }
            return (
              <Pressable
                key={item.id}
                onPress={(e) => {
                  e.stopPropagation();
                  hapticSelect();
                  router.push({ pathname: '/product/[id]', params: { id: item.id } });
                }}
                style={{ backgroundColor: colors.background }}
                className="relative aspect-square flex-1 overflow-hidden rounded-2xl"
              >
                {item.image_url ? (
                  <Image
                    source={{ uri: item.image_url }}
                    style={{ width: '100%', height: '100%' }}
                    contentFit="cover"
                  />
                ) : null}
                <View className="absolute bottom-1 left-1 right-1 rounded-full bg-black/70 px-1.5 py-0.5">
                  <Text numberOfLines={1} className="text-center text-[9px] font-medium text-white">
                    {formatPrice(item.price)}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>

        <View className="mt-3.5 flex-row items-center justify-center gap-1.5 rounded-full bg-neutral-950 py-2.5 dark:bg-white">
          <Text className="text-xs font-semibold text-white dark:text-neutral-950">
            Visit Store
          </Text>
          <Ionicons name="arrow-forward" size={13} color={colors.dark ? '#0a0a0a' : '#fff'} />
        </View>
      </View>
    </SpringPressable>
  );
}
