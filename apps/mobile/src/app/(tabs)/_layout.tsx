import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import React, { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
} from 'react-native-reanimated';

import { SPRING_SNAPPY } from '@/components/motion';
import { useThemeColors } from '@/components/ui';
import { hapticSelect } from '@/lib/haptics';
import { useCart } from '@/providers/cart-provider';

type TabBarProps = Parameters<NonNullable<React.ComponentProps<typeof Tabs>['tabBar']>>[0];
type IconName = React.ComponentProps<typeof Ionicons>['name'];

const TAB_ICONS: Record<string, { active: IconName; inactive: IconName; label: string }> = {
  index: { active: 'home', inactive: 'home-outline', label: 'Home' },
  explore: { active: 'search', inactive: 'search-outline', label: 'Shop' },
  stores: { active: 'storefront', inactive: 'storefront-outline', label: 'Stores' },
  cart: { active: 'bag', inactive: 'bag-outline', label: 'Bag' },
  account: { active: 'person', inactive: 'person-outline', label: 'Account' },
};

function TabItem({
  isFocused,
  config,
  badgeCount,
  onPress,
  onLongPress,
}: {
  isFocused: boolean;
  config: { active: IconName; inactive: IconName; label: string };
  badgeCount: number;
  onPress: () => void;
  onLongPress: () => void;
}) {
  const colors = useThemeColors();
  const scale = useSharedValue(1);
  const dotScale = useSharedValue(isFocused ? 1 : 0);

  useEffect(() => {
    if (isFocused) {
      scale.value = withSequence(
        withSpring(1.16, { stiffness: 520, damping: 16 }),
        withSpring(1, SPRING_SNAPPY),
      );
      dotScale.value = withSpring(1, SPRING_SNAPPY);
    } else {
      dotScale.value = withSpring(0, SPRING_SNAPPY);
    }
  }, [isFocused, scale, dotScale]);

  const iconStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const dotStyle = useAnimatedStyle(() => ({
    transform: [{ scale: dotScale.value }],
    opacity: dotScale.value,
  }));

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={isFocused ? { selected: true } : {}}
      accessibilityLabel={config.label}
      onPress={() => {
        if (!isFocused) hapticSelect();
        onPress();
      }}
      onLongPress={onLongPress}
      style={{
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingTop: 8,
        paddingBottom: 4,
      }}
    >
      <Animated.View style={[{ position: 'relative' }, iconStyle]}>
        <Ionicons
          name={isFocused ? config.active : config.inactive}
          size={21}
          color={isFocused ? colors.foreground : colors.muted}
        />
        {badgeCount > 0 ? (
          <View
            style={{
              position: 'absolute',
              top: -4,
              right: -10,
              minWidth: 15,
              height: 15,
              borderRadius: 8,
              backgroundColor: colors.accent,
              alignItems: 'center',
              justifyContent: 'center',
              paddingHorizontal: 3.5,
            }}
          >
            <Text style={{ color: '#ffffff', fontSize: 9, fontWeight: '700' }}>
              {badgeCount > 9 ? '9+' : badgeCount}
            </Text>
          </View>
        ) : null}
      </Animated.View>
      <Text
        numberOfLines={1}
        style={{
          marginTop: 3,
          fontSize: 10,
          fontWeight: isFocused ? '600' : '400',
          color: isFocused ? colors.foreground : colors.muted,
        }}
      >
        {config.label}
      </Text>
      <Animated.View
        style={[
          {
            marginTop: 3,
            width: 4,
            height: 4,
            borderRadius: 2,
            backgroundColor: colors.accent,
          },
          dotStyle,
        ]}
      />
    </Pressable>
  );
}

function MinimalTabBar({ state, descriptors, emitter, navigateToTab, insets }: TabBarProps) {
  const colors = useThemeColors();
  const { itemCount } = useCart();

  return (
    <View
      style={{
        flexDirection: 'row',
        backgroundColor: colors.background,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: colors.border,
        paddingBottom: Math.max(insets.bottom, 6),
        paddingHorizontal: 8,
      }}
    >
      {state.routes.map((route, index) => {
        const isFocused = state.index === index;
        const config = TAB_ICONS[route.name] ?? {
          active: 'ellipse',
          inactive: 'ellipse-outline',
          label: descriptors[route.key]?.options?.title ?? route.name,
        };
        const badgeCount = route.name === 'cart' ? itemCount : 0;

        return (
          <TabItem
            key={route.key}
            isFocused={isFocused}
            config={config}
            badgeCount={badgeCount}
            onPress={() => {
              const event = emitter.emit({
                type: 'tabPress',
                target: route.key,
                canPreventDefault: true,
              });
              if (!isFocused && !event.defaultPrevented) {
                navigateToTab(route.key);
              }
            }}
            onLongPress={() => {
              emitter.emit({
                type: 'tabLongPress',
                target: route.key,
              });
            }}
          />
        );
      })}
    </View>
  );
}

export default function TabsLayout() {
  const colors = useThemeColors();

  return (
    <Tabs
      tabBar={(props) => <MinimalTabBar {...props} />}
      screenOptions={{
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.foreground,
        headerTitleStyle: { fontWeight: '600' },
        headerShadowVisible: false,
        sceneStyle: { backgroundColor: colors.background },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home', headerShown: false }} />
      <Tabs.Screen name="explore" options={{ title: 'Shop', headerShown: false }} />
      <Tabs.Screen name="stores" options={{ title: 'Stores', headerShown: false }} />
      <Tabs.Screen name="cart" options={{ title: 'Bag', headerShown: false }} />
      <Tabs.Screen name="account" options={{ title: 'Account', headerShown: false }} />
    </Tabs>
  );
}
