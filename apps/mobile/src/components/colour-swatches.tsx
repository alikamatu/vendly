import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { SpringPressable } from '@/components/motion';
import { useThemeColors } from '@/components/ui';
import { isMulticolour, swatchHex } from '@/lib/variants';

export function ColourSwatches({
  colours,
  selected,
  onSelect,
}: {
  colours: string[];
  selected?: string | null;
  onSelect: (colour: string) => void;
}) {
  const colors = useThemeColors();
  if (!colours.length) return null;

  return (
    <View className="gap-2">
      <View className="flex-row items-center gap-2">
        <Text className="text-muted dark:text-muted-dark text-[10px] font-medium uppercase tracking-wider">
          Colour
        </Text>
        {selected ? (
          <Text className="text-xs font-medium text-neutral-900 dark:text-neutral-100">
            {selected}
          </Text>
        ) : null}
      </View>
      <View className="flex-row flex-wrap gap-1.5">
        {colours.map((colour) => {
          const active = selected === colour;
          const hex = swatchHex(colour);
          const multi = isMulticolour(colour);
          return (
            <SpringPressable
              key={colour}
              haptic="select"
              scaleTo={0.94}
              onPress={() => onSelect(colour)}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                paddingVertical: 6,
                paddingLeft: 7,
                paddingRight: 12,
                borderRadius: 999,
                backgroundColor: active ? colors.foreground : colors.surface,
              }}
            >
              <View
                style={{
                  width: 15,
                  height: 15,
                  borderRadius: 8,
                  backgroundColor: multi ? '#ef4444' : (hex ?? '#d4d4d8'),
                  borderWidth: StyleSheet.hairlineWidth * 2,
                  borderColor: 'rgba(0,0,0,0.12)',
                }}
              />
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: '500',
                  color: active ? colors.background : colors.foreground,
                }}
              >
                {colour}
              </Text>
            </SpringPressable>
          );
        })}
      </View>
    </View>
  );
}
