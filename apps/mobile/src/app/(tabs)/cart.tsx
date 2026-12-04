import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { fadeInUp, LAYOUT_SPRING } from '@/components/motion';
import { Button, EmptyState, useThemeColors } from '@/components/ui';
import { formatPrice } from '@/lib/format';
import { hapticTap } from '@/lib/haptics';
import { cartKey, useCart, type CartItem } from '@/providers/cart-provider';

function QuantityStepper({ item }: { item: CartItem }) {
  const { updateQuantity } = useCart();
  const colors = useThemeColors();
  const key = cartKey(item.productId, item.variantId);
  return (
    <View
      style={{ backgroundColor: colors.background }}
      className="flex-row items-center rounded-full"
    >
      <Pressable
        hitSlop={6}
        accessibilityLabel="Decrease quantity"
        onPress={() => {
          hapticTap();
          updateQuantity(key, item.quantity - 1);
        }}
        className="h-8 w-8 items-center justify-center"
      >
        <Ionicons
          name={item.quantity === 1 ? 'trash-outline' : 'remove'}
          size={14}
          color={item.quantity === 1 ? colors.accent : colors.foreground}
        />
      </Pressable>
      <Text className="min-w-6 text-center text-xs font-semibold text-neutral-950 dark:text-neutral-50">
        {item.quantity}
      </Text>
      <Pressable
        hitSlop={6}
        accessibilityLabel="Increase quantity"
        onPress={() => {
          hapticTap();
          updateQuantity(key, item.quantity + 1);
        }}
        className="h-8 w-8 items-center justify-center"
      >
        <Ionicons name="add" size={14} color={colors.foreground} />
      </Pressable>
    </View>
  );
}

export default function CartScreen() {
  const { groups, itemCount } = useCart();
  const colors = useThemeColors();

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.background }}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'baseline',
          justifyContent: 'space-between',
          paddingHorizontal: 16,
          paddingTop: 8,
          paddingBottom: 12,
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: colors.border,
          backgroundColor: colors.background,
        }}
      >
        <Text className="text-2xl font-semibold tracking-tight text-neutral-950 dark:text-neutral-50">
          Bag
        </Text>
        {itemCount > 0 ? (
          <Text className="text-muted dark:text-muted-dark text-xs">
            {itemCount} {itemCount === 1 ? 'item' : 'items'}
          </Text>
        ) : null}
      </View>

      {itemCount === 0 ? (
        <EmptyState
          icon="bag-outline"
          title="Your bag is empty"
          message="Items you add will show up here, grouped by store."
          action={{ title: 'Start shopping', onPress: () => router.navigate('/') }}
        />
      ) : (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ gap: 14, padding: 16, paddingBottom: 116 }}
          showsVerticalScrollIndicator={false}
        >
          <View
            style={{ backgroundColor: colors.surface }}
            className="flex-row items-center gap-2.5 rounded-2xl px-4 py-3"
          >
            <Ionicons name="shield-checkmark-outline" size={16} color="#10b981" />
            <Text className="text-muted dark:text-muted-dark flex-1 text-xs">
              Each store checks out separately under 3-day Paystack escrow.
            </Text>
          </View>

          {groups.map((group, idx) => (
            <Animated.View
              key={group.storeLink}
              entering={fadeInUp(idx * 50, 12)}
              layout={LAYOUT_SPRING}
              style={{ backgroundColor: colors.surface }}
              className="gap-4 rounded-3xl p-4"
            >
              <View className="flex-row items-center gap-2.5">
                {group.logoUrl ? (
                  <Image
                    source={{ uri: group.logoUrl }}
                    style={{ width: 24, height: 24, borderRadius: 12 }}
                    contentFit="cover"
                  />
                ) : (
                  <Ionicons name="storefront-outline" size={18} color={colors.muted} />
                )}
                <Text className="flex-1 text-sm font-semibold text-neutral-950 dark:text-neutral-50">
                  {group.storeName}
                </Text>
              </View>

              {group.items.map((item) => (
                <View key={cartKey(item.productId, item.variantId)} className="flex-row gap-3">
                  <Pressable
                    onPress={() =>
                      router.push({ pathname: '/product/[id]', params: { id: item.productId } })
                    }
                    style={{
                      width: 72,
                      height: 72,
                      borderRadius: 16,
                      overflow: 'hidden',
                      backgroundColor: colors.background,
                    }}
                  >
                    <Image
                      source={{ uri: item.imageUrl }}
                      style={{ width: '100%', height: '100%' }}
                      contentFit="cover"
                    />
                  </Pressable>
                  <View className="flex-1 justify-between py-0.5">
                    <View>
                      <Text
                        numberOfLines={1}
                        className="text-sm font-medium text-neutral-950 dark:text-neutral-50"
                      >
                        {item.title}
                      </Text>
                      {item.variantLabel ? (
                        <Text className="text-muted dark:text-muted-dark mt-0.5 text-xs">
                          {item.variantLabel}
                        </Text>
                      ) : null}
                    </View>
                    <View className="flex-row items-center justify-between pt-1">
                      <Text className="text-accent text-sm font-semibold">
                        {formatPrice(Number(item.price) * item.quantity)}
                      </Text>
                      <QuantityStepper item={item} />
                    </View>
                  </View>
                </View>
              ))}

              <View
                className="flex-row items-center justify-between pt-3"
                style={{
                  borderTopWidth: StyleSheet.hairlineWidth,
                  borderTopColor: colors.border,
                }}
              >
                <Text className="text-muted dark:text-muted-dark text-xs">
                  Subtotal ({group.totalItems} {group.totalItems === 1 ? 'item' : 'items'})
                </Text>
                <Text className="text-base font-semibold text-neutral-950 dark:text-neutral-50">
                  {formatPrice(group.totalPrice)}
                </Text>
              </View>
              <Button
                title="Checkout"
                onPress={() =>
                  router.push({
                    pathname: '/checkout/[storeLink]',
                    params: { storeLink: group.storeLink },
                  })
                }
              />
            </Animated.View>
          ))}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}
