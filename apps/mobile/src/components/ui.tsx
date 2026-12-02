import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type PressableProps,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';

import { SpringPressable } from '@/components/motion';
import { useThemeMode } from '@/providers/theme-provider';

/**
 * Exact minimal design tokens from `apps/web/app/globals.css`:
 * - Light: background `#ffffff`, foreground `#171717`, surface `#f7f8fa`, border `#e2e4e9`, muted `#6b7280`
 * - Dark:  background `#0a0a0a`, foreground `#f5f5f5`, surface `#141414`, border `#262626`, muted `#a3a3a3`
 */
export function useThemeColors() {
  const { isDark: dark } = useThemeMode();
  return {
    dark,
    foreground: dark ? '#f5f5f5' : '#171717',
    muted: dark ? '#a3a3a3' : '#6b7280',
    background: dark ? '#0a0a0a' : '#ffffff',
    surface: dark ? '#141414' : '#f7f8fa',
    border: dark ? '#262626' : '#e2e4e9',
    accent: '#ef4444',
  };
}

type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'danger';

const buttonStyles: Record<ButtonVariant, { container: string; text: string }> = {
  primary: { container: 'bg-neutral-950 dark:bg-white', text: 'text-white dark:text-neutral-950' },
  secondary: { container: 'bg-accent', text: 'text-white' },
  outline: {
    container: 'bg-surface dark:bg-surface-dark',
    text: 'text-neutral-900 dark:text-neutral-100',
  },
  danger: { container: 'bg-red-500/10', text: 'text-red-600 dark:text-red-400' },
};

interface ButtonProps extends Omit<PressableProps, 'children' | 'style'> {
  title: string;
  variant?: ButtonVariant;
  loading?: boolean;
  icon?: React.ComponentProps<typeof Ionicons>['name'];
  style?: StyleProp<ViewStyle>;
  className?: string;
}

export function Button({
  title,
  variant = 'primary',
  loading,
  disabled,
  icon,
  className = '',
  ...rest
}: ButtonProps) {
  const s = buttonStyles[variant];
  const isDisabled = disabled || loading;
  const colors = useThemeColors();
  const iconColor =
    variant === 'primary'
      ? colors.dark
        ? '#0a0a0a'
        : '#ffffff'
      : variant === 'secondary'
        ? '#ffffff'
        : variant === 'danger'
          ? '#ef4444'
          : colors.foreground;

  return (
    <SpringPressable
      accessibilityRole="button"
      haptic="tap"
      disabled={isDisabled}
      className={`h-12 flex-row items-center justify-center gap-2 rounded-full px-5 ${s.container} ${isDisabled ? 'opacity-45' : ''} ${className}`}
      {...rest}
    >
      {loading ? (
        <ActivityIndicator color={iconColor} />
      ) : (
        <>
          {icon ? <Ionicons name={icon} size={17} color={iconColor} /> : null}
          <Text className={`text-sm font-semibold ${s.text}`}>{title}</Text>
        </>
      )}
    </SpringPressable>
  );
}

interface TextFieldProps extends TextInputProps {
  label?: string;
  hint?: string;
  leftIcon?: React.ComponentProps<typeof Ionicons>['name'];
  isPassword?: boolean;
  prefix?: string;
}

export function TextField({
  label,
  hint,
  leftIcon,
  isPassword = false,
  prefix,
  className = '',
  secureTextEntry,
  onFocus,
  onBlur,
  ...rest
}: TextFieldProps) {
  const colors = useThemeColors();
  const [showPassword, setShowPassword] = React.useState(false);
  const [isFocused, setIsFocused] = React.useState(false);

  const effectiveSecure = isPassword ? !showPassword : secureTextEntry;
  const effectiveRightIcon = isPassword
    ? showPassword
      ? 'eye-off-outline'
      : 'eye-outline'
    : undefined;

  const handleRightPress = isPassword ? () => setShowPassword((prev) => !prev) : undefined;

  return (
    <View className="gap-1.5">
      {label ? (
        <Text className="text-[11px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
          {label}
        </Text>
      ) : null}
      <View
        style={{
          backgroundColor: colors.surface,
          borderWidth: isFocused ? 1 : 0,
          borderColor: colors.foreground,
        }}
        className={`h-12 flex-row items-center rounded-2xl px-4 ${className}`}
      >
        {leftIcon ? (
          <Ionicons
            name={leftIcon}
            size={18}
            color={isFocused ? colors.foreground : colors.muted}
            style={{ marginRight: 8 }}
          />
        ) : null}
        {prefix ? (
          <View className="mr-2 flex-row items-center gap-1 border-r border-neutral-200 pr-2 dark:border-neutral-800">
            <Text className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
              {prefix}
            </Text>
          </View>
        ) : null}
        <TextInput
          placeholderTextColor={colors.muted}
          className="h-full flex-1 text-sm text-neutral-900 dark:text-neutral-100"
          secureTextEntry={effectiveSecure}
          onFocus={(e) => {
            setIsFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setIsFocused(false);
            onBlur?.(e);
          }}
          {...rest}
        />
        {effectiveRightIcon ? (
          <Pressable
            hitSlop={8}
            onPress={handleRightPress}
            disabled={!handleRightPress}
            className="ml-2 items-center justify-center"
          >
            <Ionicons name={effectiveRightIcon} size={18} color={colors.muted} />
          </Pressable>
        ) : null}
      </View>
      {hint ? <Text className="text-muted dark:text-muted-dark text-[11px]">{hint}</Text> : null}
    </View>
  );
}

interface EmptyStateProps {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  title: string;
  message?: string;
  action?: { title: string; onPress: () => void };
}

export function EmptyState({ icon, title, message, action }: EmptyStateProps) {
  const colors = useThemeColors();
  return (
    <View
      className="flex-1 items-center justify-center gap-3 p-8"
      style={{ backgroundColor: colors.background }}
    >
      <View
        className="mb-1 h-14 w-14 items-center justify-center rounded-full"
        style={{ backgroundColor: colors.surface }}
      >
        <Ionicons name={icon} size={24} color={colors.muted} />
      </View>
      <Text className="text-center text-base font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">
        {title}
      </Text>
      {message ? (
        <Text className="text-muted dark:text-muted-dark max-w-xs text-center text-xs leading-5">
          {message}
        </Text>
      ) : null}
      {action ? <Button title={action.title} onPress={action.onPress} className="mt-2" /> : null}
    </View>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <EmptyState
      icon="cloud-offline-outline"
      title="Something went wrong"
      message={message}
      action={onRetry ? { title: 'Try again', onPress: onRetry } : undefined}
    />
  );
}

export function Badge({
  label,
  tone = 'neutral',
}: {
  label: string;
  tone?: 'neutral' | 'accent' | 'success' | 'warning';
}) {
  const tones = {
    neutral: 'bg-surface dark:bg-surface-dark text-neutral-700 dark:text-neutral-300',
    accent: 'bg-accent text-white',
    success: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400',
    warning: 'bg-amber-500/12 text-amber-700 dark:text-amber-400',
  };
  return (
    <Text
      className={`self-start overflow-hidden rounded-full px-3 py-1 text-[11px] font-medium ${tones[tone]}`}
    >
      {label}
    </Text>
  );
}

export function Divider() {
  const colors = useThemeColors();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.border }} />;
}

/**
 * Minimal web-matching SectionHeader (`apps/web/components/home/SectionHeader.tsx`):
 * uppercase subtle eyebrow, clean medium-semibold tight title, borderless `bg-surface` pill CTA.
 */
export function SectionHeader({
  eyebrow,
  title,
  subtitle,
  actionLabel,
  onAction,
}: {
  eyebrow?: string;
  eyebrowIcon?: React.ComponentProps<typeof Ionicons>['name'];
  title: string;
  subtitle?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const colors = useThemeColors();
  return (
    <View className="mb-4 flex-row items-end justify-between gap-3">
      <View className="flex-1">
        {eyebrow ? (
          <Text className="text-muted dark:text-muted-dark mb-1 text-[10px] font-medium uppercase tracking-widest">
            {eyebrow}
          </Text>
        ) : null}
        <Text className="text-[22px] font-medium tracking-tight text-neutral-950 dark:text-neutral-50">
          {title}
        </Text>
        {subtitle ? (
          <Text className="text-muted dark:text-muted-dark mt-0.5 text-xs leading-4">
            {subtitle}
          </Text>
        ) : null}
      </View>
      {actionLabel && onAction ? (
        <SpringPressable
          haptic="tap"
          onPress={onAction}
          style={{ backgroundColor: colors.surface }}
          className="flex-row items-center gap-1 rounded-full px-4 py-2"
        >
          <Text className="text-xs font-medium text-neutral-900 dark:text-neutral-100">
            {actionLabel}
          </Text>
          <Ionicons name="arrow-forward" size={12} color={colors.foreground} />
        </SpringPressable>
      ) : null}
    </View>
  );
}
