import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import React, { useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, SlideInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ColourSwatches } from '@/components/colour-swatches';
import { EASE_OUT_EXPO, IconCircleButton, SpringPressable } from '@/components/motion';
import { Button, useThemeColors } from '@/components/ui';
import type { Product, ProductVariant } from '@/lib/api';
import { formatPrice } from '@/lib/format';
import { hapticSuccess } from '@/lib/haptics';
import { matchVariant, offeredColours, variantAxes } from '@/lib/variants';

export interface VariantSelectionResult {
  variantId: string | null;
  label: string | null;
  price: string;
  imageUrl: string | null;
}

export function VariantSheet({
  visible,
  product,
  variants,
  attributes,
  onClose,
  onConfirm,
}: {
  visible: boolean;
  product: Product;
  variants: ProductVariant[];
  attributes?: Record<string, unknown> | null;
  onClose: () => void;
  onConfirm: (choice: VariantSelectionResult) => void;
}) {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [selectedColour, setSelectedColour] = useState<string | null>(null);

  const axes = useMemo(() => variantAxes(variants), [variants]);
  const colours = useMemo(() => offeredColours({ attributes, variants }), [attributes, variants]);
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
    if (!visible) return;
    const firstInStock = variants.find((v) => v.quantity_available > 0) ?? variants[0];
    if (firstInStock?.attributes) {
      setSelected({ ...firstInStock.attributes });
    } else {
      setSelected({});
    }
    const defaultColour =
      (colourAxisKey ? firstInStock?.attributes?.[colourAxisKey] : null) ?? colours[0] ?? null;
    setSelectedColour(defaultColour);
  }, [visible, variants, colourAxisKey, colours]);

  const activeVariant = useMemo(
    () => (variants.length > 0 ? matchVariant(variants, selected) : null),
    [variants, selected],
  );

  const displayPrice = activeVariant?.price ?? product.price;
  const displayImage = activeVariant?.image_url || product.image_urls?.[0] || null;
  const availableStock = activeVariant
    ? activeVariant.quantity_available
    : product.quantity_available;
  const canConfirm =
    variants.length > 0 ? Boolean(activeVariant && availableStock > 0) : availableStock > 0;

  function isAxisValueAvailable(axisKey: string, val: string) {
    return variants.some((v) => {
      if (!v.is_active || v.quantity_available <= 0) return false;
      if (v.attributes[axisKey] !== val) return false;
      for (const a of axes) {
        if (a.key === axisKey) continue;
        const cur = selected[a.key];
        if (cur && v.attributes[a.key] !== cur) return false;
      }
      return true;
    });
  }

  function handleSelectColour(col: string) {
    setSelectedColour(col);
    if (colourAxisKey) {
      setSelected((prev) => ({ ...prev, [colourAxisKey]: col }));
    }
  }

  function handleConfirm() {
    if (!canConfirm) return;
    const parts: string[] = [];
    for (const [k, v] of Object.entries(selected)) {
      if (v) parts.push(`${k}: ${v}`);
    }
    if (selectedColour && !colourAxisKey) {
      parts.push(`Colour: ${selectedColour}`);
    }
    hapticSuccess();
    onConfirm({
      variantId: activeVariant?.id ?? null,
      label: parts.length ? parts.join(' · ') : null,
      price: String(displayPrice),
      imageUrl: displayImage,
    });
  }

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose}>
      <View className="flex-1 justify-end">
        <Animated.View
          entering={FadeIn.duration(200)}
          style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.45)' }]}
        >
          <Pressable onPress={onClose} style={StyleSheet.absoluteFill} />
        </Animated.View>

        <Animated.View
          entering={SlideInDown.duration(300).easing(EASE_OUT_EXPO)}
          style={{
            backgroundColor: colors.background,
            borderTopLeftRadius: 28,
            borderTopRightRadius: 28,
            paddingHorizontal: 20,
            paddingTop: 12,
            paddingBottom: Math.max(insets.bottom, 16),
            maxHeight: '78%',
          }}
        >
          <View className="mb-4 items-center">
            <View
              style={{
                width: 36,
                height: 4,
                borderRadius: 2,
                backgroundColor: colors.border,
              }}
            />
          </View>

          <View className="flex-row items-center gap-3 pb-4">
            <View
              style={{
                width: 64,
                height: 64,
                borderRadius: 16,
                overflow: 'hidden',
                backgroundColor: colors.surface,
              }}
            >
              {displayImage ? (
                <Image
                  source={{ uri: displayImage }}
                  style={{ width: '100%', height: '100%' }}
                  contentFit="cover"
                />
              ) : (
                <View className="flex-1 items-center justify-center">
                  <Ionicons name="image-outline" size={22} color={colors.muted} />
                </View>
              )}
            </View>
            <View className="flex-1">
              <Text
                numberOfLines={2}
                className="text-sm font-medium text-neutral-900 dark:text-neutral-100"
              >
                {product.title}
              </Text>
              <Text className="text-accent mt-0.5 text-base font-semibold">
                {formatPrice(displayPrice, product.currency)}
              </Text>
              <Text className="text-muted dark:text-muted-dark text-[11px]">
                {availableStock > 0 ? `${availableStock} available` : 'Sold out'}
              </Text>
            </View>
            <IconCircleButton
              icon="close"
              size={34}
              iconSize={18}
              accessibilityLabel="Close"
              onPress={onClose}
            />
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ gap: 16, paddingVertical: 8 }}
          >
            {nonColourAxes.map((axis) => (
              <View key={axis.key} className="gap-2">
                <View className="flex-row items-center gap-2">
                  <Text className="text-muted dark:text-muted-dark text-[10px] font-medium uppercase tracking-wider">
                    {axis.key}
                  </Text>
                  {selected[axis.key] ? (
                    <Text className="text-xs font-medium text-neutral-900 dark:text-neutral-100">
                      {selected[axis.key]}
                    </Text>
                  ) : null}
                </View>
                <View className="flex-row flex-wrap gap-2">
                  {axis.values.map((val) => {
                    const isSelected = selected[axis.key] === val;
                    const available = isAxisValueAvailable(axis.key, val);
                    return (
                      <SpringPressable
                        key={val}
                        haptic="select"
                        scaleTo={0.94}
                        disabled={!available}
                        onPress={() => setSelected((prev) => ({ ...prev, [axis.key]: val }))}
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
          </ScrollView>

          <View className="pt-4">
            <Button
              title={canConfirm ? 'Add to Bag' : 'Unavailable'}
              disabled={!canConfirm}
              onPress={handleConfirm}
            />
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}
