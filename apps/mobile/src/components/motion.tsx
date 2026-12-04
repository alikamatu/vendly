import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeOut,
  FadeOutUp,
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { hapticSelect, hapticTap } from '@/lib/haptics';
import { useThemeMode } from '@/providers/theme-provider';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export const EASE_OUT_EXPO = Easing.bezier(0.22, 1, 0.36, 1);

export const SPRING_SNAPPY = {
  damping: 22,
  stiffness: 420,
  mass: 0.55,
};

export const SPRING_GLIDE = {
  damping: 28,
  stiffness: 340,
  mass: 0.7,
};

export const LAYOUT_SPRING = LinearTransition.springify().damping(26).stiffness(320);

export function fadeInUp(delayMs = 0, distance = 14) {
  return FadeInDown.delay(delayMs)
    .duration(420)
    .easing(EASE_OUT_EXPO)
    .withInitialValues({
      opacity: 0,
      transform: [{ translateY: distance }],
    });
}

function useMinimalPalette() {
  const { isDark: dark } = useThemeMode();
  return {
    dark,
    background: dark ? '#0a0a0a' : '#ffffff',
    foreground: dark ? '#f5f5f5' : '#171717',
    surface: dark ? '#141414' : '#f7f8fa',
    muted: dark ? '#a3a3a3' : '#6b7280',
    accent: '#ef4444',
  };
}

export interface SpringPressableProps extends PressableProps {
  scaleTo?: number;
  haptic?: 'tap' | 'select' | 'none';
  style?: StyleProp<ViewStyle>;
  className?: string;
  children?: React.ReactNode;
}

/**
 * Lightweight 60/120fps UI-thread spring pressable — zero blur, zero layout thrash.
 */
export function SpringPressable({
  scaleTo = 0.96,
  haptic = 'none',
  onPressIn,
  onPressOut,
  onPress,
  disabled,
  style,
  children,
  ...rest
}: SpringPressableProps) {
  const scale = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <AnimatedPressable
      disabled={disabled}
      style={[animatedStyle, style]}
      onPressIn={(e) => {
        if (!disabled) {
          scale.value = withSpring(scaleTo, SPRING_SNAPPY);
        }
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        scale.value = withSpring(1, SPRING_SNAPPY);
        onPressOut?.(e);
      }}
      onPress={(e) => {
        if (!disabled) {
          if (haptic === 'tap') hapticTap();
          else if (haptic === 'select') hapticSelect();
        }
        onPress?.(e);
      }}
      {...rest}
    >
      {children}
    </AnimatedPressable>
  );
}

/**
 * Minimal borderless circular icon button matching the web's `bg-surface` buttons.
 */
export function IconCircleButton({
  icon,
  onPress,
  accessibilityLabel,
  badgeCount,
  size = 36,
  iconSize = 18,
  active = false,
  activeColor,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  onPress: (e?: any) => void;
  accessibilityLabel: string;
  badgeCount?: number;
  size?: number;
  iconSize?: number;
  active?: boolean;
  activeColor?: string;
}) {
  const palette = useMinimalPalette();
  const pop = useSharedValue(1);

  useEffect(() => {
    if (active) {
      pop.value = withSequence(
        withSpring(1.22, { stiffness: 520, damping: 14 }),
        withSpring(1, SPRING_SNAPPY),
      );
    }
  }, [active, pop]);

  const iconAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pop.value }],
  }));

  return (
    <SpringPressable
      hitSlop={6}
      haptic="tap"
      scaleTo={0.9}
      onPress={onPress}
      accessibilityLabel={accessibilityLabel}
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: active ? (activeColor ?? palette.accent) : palette.surface,
        alignItems: 'center',
        justifyContent: 'center',
        position: 'relative',
      }}
    >
      <Animated.View style={iconAnimStyle}>
        <Ionicons name={icon} size={iconSize} color={active ? '#ffffff' : palette.foreground} />
      </Animated.View>
      {badgeCount && badgeCount > 0 ? (
        <Animated.View
          entering={FadeIn.duration(180)}
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: -3,
            right: -3,
            minWidth: 16,
            height: 16,
            borderRadius: 8,
            backgroundColor: palette.accent,
            alignItems: 'center',
            justifyContent: 'center',
            paddingHorizontal: 4,
          }}
        >
          <Text style={{ color: '#ffffff', fontSize: 9, fontWeight: '700' }}>
            {badgeCount > 9 ? '9+' : badgeCount}
          </Text>
        </Animated.View>
      ) : null}
    </SpringPressable>
  );
}

/**
 * Minimal borderless pill chip matching the web's `bg-surface` / `bg-foreground` pills.
 */
export function MinimalPill({
  label,
  active = false,
  tone = 'ink',
  icon,
  onPress,
}: {
  label: string;
  active?: boolean;
  tone?: 'ink' | 'accent';
  icon?: React.ComponentProps<typeof Ionicons>['name'];
  onPress: () => void;
}) {
  const palette = useMinimalPalette();
  const activeBg = tone === 'accent' ? palette.accent : palette.foreground;
  const activeText = tone === 'accent' ? '#ffffff' : palette.background;

  return (
    <SpringPressable
      haptic="select"
      scaleTo={0.95}
      onPress={onPress}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        paddingHorizontal: 14,
        paddingVertical: 8,
        borderRadius: 999,
        backgroundColor: active ? activeBg : palette.surface,
      }}
    >
      {icon ? <Ionicons name={icon} size={13} color={active ? activeText : palette.muted} /> : null}
      <Text
        style={{
          fontSize: 12,
          fontWeight: active ? '600' : '500',
          color: active ? activeText : palette.foreground,
        }}
      >
        {label}
      </Text>
    </SpringPressable>
  );
}

/**
 * Smooth spring-gliding segmented control matching web's `layoutId` pill switcher.
 */
export function SegmentedPill<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { key: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
}) {
  const palette = useMinimalPalette();
  const [containerWidth, setContainerWidth] = useState(0);
  const activeIndex = Math.max(
    0,
    options.findIndex((o) => o.key === value),
  );
  const translateX = useSharedValue(0);

  const count = options.length || 1;
  const pad = 4;
  const tabWidth = containerWidth > 0 ? (containerWidth - pad * 2) / count : 0;

  useEffect(() => {
    if (tabWidth > 0) {
      translateX.value = withSpring(activeIndex * tabWidth, SPRING_GLIDE);
    }
  }, [activeIndex, tabWidth, translateX]);

  const indicatorStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }],
  }));

  function handleLayout(e: LayoutChangeEvent) {
    setContainerWidth(e.nativeEvent.layout.width);
  }

  return (
    <View
      onLayout={handleLayout}
      style={{
        flexDirection: 'row',
        backgroundColor: palette.surface,
        borderRadius: 999,
        padding: pad,
        position: 'relative',
      }}
    >
      {tabWidth > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            {
              position: 'absolute',
              top: pad,
              bottom: pad,
              left: pad,
              width: tabWidth,
              borderRadius: 999,
              backgroundColor: palette.background,
            },
            indicatorStyle,
          ]}
        />
      ) : null}

      {options.map((opt) => {
        const active = opt.key === value;
        return (
          <Pressable
            key={opt.key}
            onPress={() => {
              if (opt.key !== value) {
                hapticSelect();
                onChange(opt.key);
              }
            }}
            style={{
              flex: 1,
              paddingVertical: 8,
              paddingHorizontal: 14,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text
              numberOfLines={1}
              style={{
                fontSize: 12,
                fontWeight: '600',
                color: active ? palette.foreground : palette.muted,
              }}
            >
              {opt.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * Smooth vertical slide-fade live thought pill + blinking red caret from web `AiNativeHero`.
 */
export function LiveThoughtPill({ thoughts }: { thoughts: string[] }) {
  const palette = useMinimalPalette();
  const [index, setIndex] = useState(0);
  const caretOpacity = useSharedValue(1);

  useEffect(() => {
    caretOpacity.value = withRepeat(
      withSequence(withTiming(0.15, { duration: 520 }), withTiming(1, { duration: 520 })),
      -1,
      false,
    );
  }, [caretOpacity]);

  useEffect(() => {
    const id = setInterval(() => {
      setIndex((i) => (i + 1) % thoughts.length);
    }, 3400);
    return () => clearInterval(id);
  }, [thoughts.length]);

  const caretStyle = useAnimatedStyle(() => ({
    opacity: caretOpacity.value,
  }));

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        backgroundColor: palette.surface,
        borderRadius: 999,
        paddingHorizontal: 14,
        paddingVertical: 8,
        maxWidth: '94%',
        overflow: 'hidden',
      }}
    >
      <View
        style={{
          width: 7,
          height: 7,
          borderRadius: 4,
          backgroundColor: '#dc2626',
        }}
      />
      <Animated.Text
        key={index}
        entering={FadeInDown.duration(260).easing(EASE_OUT_EXPO)}
        exiting={FadeOutUp.duration(180)}
        numberOfLines={1}
        style={{
          fontSize: 12,
          fontWeight: '500',
          color: palette.foreground,
          flexShrink: 1,
        }}
      >
        {thoughts[index]}
      </Animated.Text>
      <Animated.View
        style={[
          {
            width: 2,
            height: 13,
            borderRadius: 1,
            backgroundColor: '#b91c1c',
          },
          caretStyle,
        ]}
      />
    </View>
  );
}

/**
 * Custom circular back button matching the Product Details header control:
 * 38×38 borderless surface circle, 19px `arrow-back` icon, spring press & haptic tap.
 */
export function BackButton({
  onPress,
  icon = 'arrow-back',
  accessibilityLabel = 'Go back',
}: {
  onPress?: () => void;
  icon?: React.ComponentProps<typeof Ionicons>['name'];
  accessibilityLabel?: string;
}) {
  const router = useRouter();
  return (
    <IconCircleButton
      icon={icon}
      size={38}
      iconSize={19}
      accessibilityLabel={accessibilityLabel}
      onPress={() => {
        if (onPress) {
          onPress();
          return;
        }
        if (router.canGoBack()) {
          router.back();
        } else {
          router.replace('/');
        }
      }}
    />
  );
}

/**
 * Minimal custom Stack header used across all pushed screens so every screen
 * shares the exact custom `BackButton` (and avoids native iOS bar button capsules).
 */
export function MinimalStackHeader({
  title,
  canGoBack,
  onBack,
  right,
}: {
  title?: string;
  canGoBack: boolean;
  onBack?: () => void;
  right?: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const palette = useMinimalPalette();

  return (
    <View
      style={{
        paddingTop: insets.top + 6,
        paddingBottom: 10,
        paddingHorizontal: 16,
        backgroundColor: palette.background,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: palette.dark ? '#262626' : '#e5e7eb',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
      }}
    >
      <View style={{ width: 38, alignItems: 'flex-start' }}>
        {canGoBack ? <BackButton onPress={onBack} /> : null}
      </View>

      <Text
        numberOfLines={1}
        style={{
          flex: 1,
          textAlign: 'center',
          fontSize: 16,
          fontWeight: '600',
          letterSpacing: -0.25,
          color: palette.foreground,
        }}
      >
        {title ?? ''}
      </Text>

      <View style={{ minWidth: 38, alignItems: 'flex-end' }}>{right ?? null}</View>
    </View>
  );
}

export { FadeIn, FadeInDown, FadeOut };
