import { Ionicons } from '@expo/vector-icons';
import { router, type Href } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import React from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { fadeInUp, SpringPressable } from '@/components/motion';
import { RequireAuth } from '@/components/require-auth';
import { Divider, useThemeColors } from '@/components/ui';
import { WEB_URL } from '@/lib/config';
import { useAuth } from '@/providers/auth-provider';
import { useThemeMode } from '@/providers/theme-provider';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

function Row({
  icon,
  label,
  subtitle,
  onPress,
  danger,
  rightText,
}: {
  icon: IconName;
  label: string;
  subtitle?: string;
  onPress: () => void;
  danger?: boolean;
  rightText?: string;
}) {
  const colors = useThemeColors();
  return (
    <SpringPressable
      haptic="select"
      scaleTo={0.985}
      onPress={onPress}
      className="flex-row items-center gap-3.5 px-4 py-3.5"
    >
      <View
        style={{ backgroundColor: colors.background }}
        className="h-9 w-9 items-center justify-center rounded-full"
      >
        <Ionicons name={icon} size={17} color={danger ? '#ef4444' : colors.foreground} />
      </View>
      <View className="flex-1">
        <Text
          className={`text-sm font-medium ${
            danger ? 'text-red-500' : 'text-neutral-950 dark:text-neutral-50'
          }`}
        >
          {label}
        </Text>
        {subtitle ? (
          <Text className="text-muted dark:text-muted-dark text-xs">{subtitle}</Text>
        ) : null}
      </View>
      {rightText ? (
        <Text className="text-muted dark:text-muted-dark text-xs capitalize">{rightText}</Text>
      ) : null}
      {!danger ? <Ionicons name="chevron-forward" size={16} color={colors.muted} /> : null}
    </SpringPressable>
  );
}

function Section({ title, children }: { title?: string; children: React.ReactNode }) {
  const colors = useThemeColors();
  return (
    <View className="gap-2">
      {title ? (
        <Text className="text-muted dark:text-muted-dark px-1 text-[10px] font-medium uppercase tracking-widest">
          {title}
        </Text>
      ) : null}
      <View style={{ backgroundColor: colors.surface }} className="overflow-hidden rounded-3xl">
        {children}
      </View>
    </View>
  );
}

function AccountContent() {
  const { user, logout } = useAuth();
  const { mode, toggle: toggleTheme } = useThemeMode();
  const colors = useThemeColors();
  const openWeb = (path: string) => WebBrowser.openBrowserAsync(`${WEB_URL}${path}`);
  const go = (href: Href) => router.push(href);

  const confirmLogout = () =>
    Alert.alert('Sign out?', 'You can sign back in at any time.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => void logout() },
    ]);

  const initials = (user?.full_name ?? '?')
    .split(' ')
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.background }}>
      <View
        style={{
          paddingHorizontal: 16,
          paddingTop: 8,
          paddingBottom: 12,
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: colors.border,
          backgroundColor: colors.background,
        }}
      >
        <Text className="text-2xl font-semibold tracking-tight text-neutral-950 dark:text-neutral-50">
          Account
        </Text>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ gap: 18, padding: 16, paddingBottom: 116 }}
        showsVerticalScrollIndicator={false}
      >
        <Animated.View
          entering={fadeInUp(0, 12)}
          style={{ backgroundColor: colors.surface }}
          className="flex-row items-center gap-3.5 rounded-3xl p-4"
        >
          <View className="h-14 w-14 items-center justify-center rounded-full bg-neutral-950 dark:bg-white">
            <Text className="text-lg font-semibold text-white dark:text-neutral-950">
              {initials}
            </Text>
          </View>
          <View className="flex-1">
            <Text className="text-base font-semibold tracking-tight text-neutral-950 dark:text-neutral-50">
              {user?.full_name}
            </Text>
            <Text className="text-muted dark:text-muted-dark text-xs">{user?.email}</Text>
          </View>
          <SpringPressable
            haptic="tap"
            onPress={() => go('/account/profile')}
            style={{ backgroundColor: colors.background }}
            className="rounded-full px-3.5 py-1.5"
          >
            <Text className="text-xs font-medium text-neutral-900 dark:text-neutral-100">Edit</Text>
          </SpringPressable>
        </Animated.View>

        <Animated.View entering={fadeInUp(50, 12)}>
          <SpringPressable
            haptic="tap"
            onPress={() => void openWeb(user?.role === 'SELLER' ? '/dashboard' : '/onboarding')}
            className="flex-row items-center justify-between rounded-3xl bg-neutral-950 p-4 dark:bg-white"
          >
            <View className="flex-1 flex-row items-center gap-3 pr-2">
              <View className="bg-accent h-10 w-10 items-center justify-center rounded-full">
                <Ionicons name="storefront-outline" size={18} color="#fff" />
              </View>
              <View className="flex-1">
                <Text className="text-sm font-semibold text-white dark:text-neutral-950">
                  {user?.role === 'SELLER' ? 'Seller Dashboard' : 'Start selling on Verndly'}
                </Text>
                <Text className="text-xs text-white/70 dark:text-neutral-600">
                  {user?.role === 'SELLER'
                    ? 'Manage listings, sizes, payouts & orders'
                    : 'Zero monthly rent · launch in minutes'}
                </Text>
              </View>
            </View>
            <Ionicons name="arrow-forward" size={16} color={colors.dark ? '#0a0a0a' : '#ffffff'} />
          </SpringPressable>
        </Animated.View>

        <Animated.View entering={fadeInUp(100, 12)} className="gap-5">
          <Section title="Activity">
            <Row
              icon="receipt-outline"
              label="My Orders"
              subtitle="Track deliveries, escrow & receipts"
              onPress={() => go('/orders')}
            />
            <Divider />
            <Row
              icon="heart-outline"
              label="Saved Items"
              subtitle="Your favorited products"
              onPress={() => go('/favorites')}
            />
            <Divider />
            <Row
              icon="notifications-outline"
              label="Notifications"
              subtitle="Order updates & marketplace alerts"
              onPress={() => go('/notifications')}
            />
            <Divider />
            <Row
              icon="grid-outline"
              label="Departments & Brands"
              subtitle="Explore all 14 categories & subcategories"
              onPress={() => go('/categories')}
            />
          </Section>

          <Section title="Settings">
            <Row
              icon="person-outline"
              label="Personal Details"
              subtitle="Name, phone & contact info"
              onPress={() => go('/account/profile')}
            />
            <Divider />
            <Row
              icon="location-outline"
              label="Saved Addresses"
              subtitle="Delivery locations for fast checkout"
              onPress={() => go('/account/addresses')}
            />
            <Divider />
            <Row
              icon={mode === 'dark' ? 'moon-outline' : 'sunny-outline'}
              label="Appearance"
              subtitle="Switch between Light and Dark"
              rightText={mode}
              onPress={toggleTheme}
            />
            <Divider />
            <Row
              icon="shield-checkmark-outline"
              label="Security & 2FA"
              subtitle="Two-factor authentication & password"
              onPress={() => void openWeb('/account/security')}
            />
          </Section>

          <Section title="Support">
            <Row
              icon="shield-outline"
              label="3-Day Buyer Protection"
              onPress={() => void openWeb('/buyer-protection')}
            />
            <Divider />
            <Row
              icon="help-circle-outline"
              label="Help Centre"
              onPress={() => void openWeb('/help')}
            />
            <Divider />
            <Row
              icon="document-text-outline"
              label="Terms & Privacy"
              onPress={() => void openWeb('/terms')}
            />
          </Section>

          <Section>
            <Row icon="log-out-outline" label="Sign out" danger onPress={confirmLogout} />
          </Section>
        </Animated.View>
      </ScrollView>
    </SafeAreaView>
  );
}

export default function AccountScreen() {
  return (
    <RequireAuth
      title="Your Verndly account"
      message="Sign in to track orders, save items, and manage your details."
    >
      <AccountContent />
    </RequireAuth>
  );
}
