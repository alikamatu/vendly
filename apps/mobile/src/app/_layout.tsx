import '../../global.css';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useState } from 'react';

import { MinimalStackHeader } from '@/components/motion';
import { useThemeColors } from '@/components/ui';
import { VerndlyAiProvider } from '@/providers/ai-provider';
import { AuthProvider, useAuth } from '@/providers/auth-provider';
import { CartProvider } from '@/providers/cart-provider';
import { ThemeProvider } from '@/providers/theme-provider';

SplashScreen.preventAutoHideAsync().catch(() => {});

function RootNavigator() {
  const { isRestoring } = useAuth();
  const colors = useThemeColors();

  useEffect(() => {
    if (!isRestoring) SplashScreen.hideAsync().catch(() => {});
  }, [isRestoring]);

  if (isRestoring) return null;

  return (
    <>
      <StatusBar style={colors.dark ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          header: ({ options, route, back, navigation }) => {
            const title =
              typeof options.title === 'string'
                ? options.title
                : typeof options.headerTitle === 'string'
                  ? options.headerTitle
                  : route.name;
            const right = options.headerRight
              ? options.headerRight({
                  canGoBack: Boolean(back),
                  tintColor: colors.foreground,
                })
              : null;
            return (
              <MinimalStackHeader
                title={title}
                canGoBack={Boolean(back)}
                onBack={() => navigation.goBack()}
                right={right}
              />
            );
          },
          contentStyle: { backgroundColor: colors.background },
          animation: 'slide_from_right',
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="categories" options={{ headerShown: false }} />
        <Stack.Screen name="product/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="store/[slug]" options={{ headerShown: false }} />
        <Stack.Screen name="checkout/[storeLink]" options={{ title: 'Checkout' }} />
        <Stack.Screen name="orders/index" options={{ title: 'My Orders' }} />
        <Stack.Screen name="orders/[id]" options={{ title: 'Order Details' }} />
        <Stack.Screen name="favorites" options={{ title: 'Saved Items' }} />
        <Stack.Screen name="notifications" options={{ title: 'Notifications' }} />
        <Stack.Screen name="account/profile" options={{ title: 'Edit Profile' }} />
        <Stack.Screen name="account/addresses" options={{ title: 'Saved Addresses' }} />
        <Stack.Screen name="login" options={{ headerShown: false, presentation: 'modal' }} />
        <Stack.Screen name="register" options={{ headerShown: false, presentation: 'modal' }} />
        <Stack.Screen
          name="forgot-password"
          options={{ headerShown: false, presentation: 'modal' }}
        />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 60_000, retry: 1 },
        },
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          <CartProvider>
            <VerndlyAiProvider>
              <RootNavigator />
            </VerndlyAiProvider>
          </CartProvider>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
