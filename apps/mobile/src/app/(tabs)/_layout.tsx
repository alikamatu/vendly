import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { Tabs } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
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

const DOCK_HEIGHT = 64;
const PILL_SIZE = 48;
const DOCK_PADDING_X = 8;

const TAB_ICONS: Record<string, { icon: IconName; label: string }> = {
  index: { icon: 'home-outline', label: 'Home' },
  explore: { icon: 'search-outline', label: 'Shop' },
  stores: { icon: 'storefront-outline', label: 'Stores' },
  cart: { icon: 'bag-outline', label: 'Bag' },
  account: { icon: 'person-outline', label: 'Account' },
};

function FloatingTabItem({
  isFocused,
  config,
  badgeCount,
  isDark,
  onPress,
  onLongPress,
}: {
  isFocused: boolean;
  config: { icon: IconName; label: string };
  badgeCount: number;
  isDark: boolean;
  onPress: () => void;
  onLongPress: () => void;
}) {
  const scale = useSharedValue(1);

  useEffect(() => {
    if (isFocused) {
      scale.value = withSequence(
        withSpring(1.16, { stiffness: 520, damping: 15 }),
        withSpring(1, SPRING_SNAPPY),
      );
    }
  }, [isFocused, scale]);

  const iconAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const iconColor = isFocused
    ? '#ef4444'
    : isDark
      ? 'rgba(245, 245, 245, 0.88)'
      : 'rgba(20, 20, 22, 0.88)';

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
        height: DOCK_HEIGHT,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Animated.View style={[{ position: 'relative' }, iconAnimStyle]}>
        <Ionicons name={config.icon} size={23} color={iconColor} />
        {badgeCount > 0 ? (
          <View
            style={{
              position: 'absolute',
              bottom: -4,
              right: -7,
              minWidth: 17,
              height: 17,
              borderRadius: 9,
              backgroundColor: '#ef4444',
              alignItems: 'center',
              justifyContent: 'center',
              paddingHorizontal: 4,
              borderWidth: 1.5,
              borderColor: isFocused
                ? isDark
                  ? '#ffffff'
                  : '#141416'
                : isDark
                  ? '#1c1c1e'
                  : '#f2f2f4',
            }}
          >
            <Text style={{ color: '#ffffff', fontSize: 9.5, fontWeight: '700' }}>
              {badgeCount > 9 ? '9+' : badgeCount}
            </Text>
          </View>
        ) : null}
      </Animated.View>
    </Pressable>
  );
}

function FloatingCapsuleTabBar({
  state,
  descriptors,
  emitter,
  navigateToTab,
  insets,
}: TabBarProps) {
  const colors = useThemeColors();
  const { itemCount } = useCart();
  const [trackWidth, setTrackWidth] = useState(0);

  const count = Math.max(state.routes.length, 1);
  const slotWidth = trackWidth > 0 ? trackWidth / count : 0;

  const pillX = useSharedValue(0);
  const pillStretch = useSharedValue(1);
  const initialized = useSharedValue(false);

  useEffect(() => {
    if (slotWidth <= 0) return;
    const targetX = slotWidth * state.index + (slotWidth - PILL_SIZE) / 2;
    if (!initialized.value) {
      pillX.value = targetX;
      initialized.value = true;
      return;
    }
    pillX.value = withSpring(targetX, {
      damping: 22,
      stiffness: 320,
      mass: 0.65,
    });
    pillStretch.value = withSequence(
      withSpring(1.12, { stiffness: 480, damping: 16 }),
      withSpring(1, SPRING_SNAPPY),
    );
  }, [state.index, slotWidth, pillX, pillStretch, initialized]);

  const activePillStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: pillX.value }, { scaleX: pillStretch.value }],
    opacity: slotWidth > 0 ? 1 : 0,
  }));

  function handleTrackLayout(e: LayoutChangeEvent) {
    setTrackWidth(e.nativeEvent.layout.width);
  }

  return (
    <View
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        left: 20,
        right: 20,
        bottom: Math.max(insets.bottom, 12) + 4,
        alignItems: 'center',
      }}
    >
      <View
        style={[
          styles.dockShadow,
          {
            width: '100%',
            maxWidth: 420,
            height: DOCK_HEIGHT,
            borderRadius: DOCK_HEIGHT / 2,
            shadowOpacity: colors.dark ? 0.45 : 0.14,
          },
        ]}
      >
        <View
          style={{
            flex: 1,
            borderRadius: DOCK_HEIGHT / 2,
            overflow: 'hidden',
            borderWidth: 1,
            borderColor: colors.dark ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.75)',
            backgroundColor: colors.dark ? 'rgba(22, 22, 24, 0.72)' : 'rgba(246, 246, 248, 0.68)',
          }}
        >
          <BlurView
            intensity={Platform.OS === 'ios' ? 75 : 55}
            tint={colors.dark ? 'systemChromeMaterialDark' : 'systemChromeMaterialLight'}
            experimentalBlurMethod="dimezisBlurView"
            style={StyleSheet.absoluteFill}
          />

          <View
            onLayout={handleTrackLayout}
            style={{
              flex: 1,
              flexDirection: 'row',
              alignItems: 'center',
              marginHorizontal: DOCK_PADDING_X,
              position: 'relative',
            }}
          >
            {/* Gliding active dark/light circular pill */}
            <Animated.View
              pointerEvents="none"
              style={[
                {
                  position: 'absolute',
                  left: 0,
                  top: (DOCK_HEIGHT - PILL_SIZE) / 2,
                  width: PILL_SIZE,
                  height: PILL_SIZE,
                  borderRadius: PILL_SIZE / 2,
                  backgroundColor: colors.dark ? '#ffffff' : '#141416',
                },
                activePillStyle,
              ]}
            />

            {state.routes.map((route, index) => {
              const isFocused = state.index === index;
              const config = TAB_ICONS[route.name] ?? {
                icon: 'ellipse-outline' as IconName,
                label: descriptors[route.key]?.options?.title ?? route.name,
              };
              const badgeCount = route.name === 'cart' ? itemCount : 0;

              return (
                <FloatingTabItem
                  key={route.key}
                  isFocused={isFocused}
                  config={config}
                  badgeCount={badgeCount}
                  isDark={colors.dark}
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
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  dockShadow: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 10 },
    shadowRadius: 24,
    elevation: 14,
  },
});

export default function TabsLayout() {
  const colors = useThemeColors();

  return (
    <Tabs
      tabBar={(props) => <FloatingCapsuleTabBar {...props} />}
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
