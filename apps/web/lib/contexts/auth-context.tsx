'use client';

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { authApi } from '@/lib/api/auth';
import { COOKIE_SESSION_SENTINEL } from '@/lib/api/index';

export interface User {
  id: string;
  full_name: string;
  email: string;
  /** Business name (legacy column was "school"; UI labels it as Business). */
  school?: string;
  /** E.164 phone number, e.g. "+233244123456". Set during signup. */
  phone_e164?: string | null;
  role: 'USER' | 'ADMIN' | 'SELLER';
  is_verified: boolean;
  has_verification_doc: boolean;
  approval_status: 'PENDING' | 'APPROVED' | 'REJECTED' | null;
  /** True when the user has an active Pro subscription (not expired). */
  is_pro?: boolean;
  pro_expires_at?: string | null;
  has_password?: boolean;
  disabled_at?: string | null;
  deletion_requested_at?: string | null;
  deletion_scheduled_for?: string | null;
  seller_profile?: {
    id: string;
    store_name: string;
    store_link: string;
    bio: string | null;
    logo_url: string | null;
    location: string | null;
    location_id: string | null;
    area: string | null;
    delivery_policies: string | null;
    business_hours: string | null;
    whatsapp_number: string | null;
    social_links: any | null;
    accepted_payment_methods: string[];
    payment_timing: string | null;
    service_area: string | null;
    fulfillment_mode?: 'PICKUP_ONLY' | 'DELIVERY_ONLY' | 'BOTH';
    delivery_free?: boolean;
    delivery_bands?: { up_to_km: number; fee: number }[];
    has_location?: boolean;
    latitude?: number | null;
    longitude?: number | null;
    avg_delivery_time: string | null;
    bank_name: string | null;
    bank_code: string | null;
    account_number: string | null;
    paystack_subaccount_code?: string | null;
    onboarding_completed: boolean;
    is_seller_verified?: boolean;
    is_shop_open?: boolean;
    shop_closed_message?: string | null;
    shop_reopens_at?: string | null;
    shop_closed_at?: string | null;
    can_receive_orders?: boolean;
    structured_location?: {
      id: string;
      region: string;
      city: string;
    } | null;
  } | null;
}

interface AuthContextValue {
  user: User | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  error: string | null;
  /**
   * Resolves with `{ totp_required: true }` when the server demands a 2FA
   * code; the caller should re-invoke `login` passing `opts.totp_code` or
   * `opts.totp_backup_code`. Resolves with `void` on full success.
   */
  login: (
    email: string,
    password: string,
    opts?: { totp_code?: string; totp_backup_code?: string },
  ) => Promise<{
    totp_required?: boolean;
    method?: 'TOTP' | 'SMS';
    phone_hint?: string | null;
  } | void>;
  register: (data: {
    full_name: string;
    email: string;
    password: string;
    school: string;
    accept_terms: boolean;
    marketing_opt_in?: boolean;
  }) => Promise<{ message: string }>;
  logout: () => void;
  clearError: () => void;
  refreshUser: () => Promise<void>;
  setAuthData: (token: string, user: User) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const isAuthenticated = !!token && !!user;

  // Hydrate from HttpOnly session cookie on mount; scrub any legacy localStorage JWT
  useEffect(() => {
    try {
      localStorage.removeItem('vendly_token');
    } catch {
      // ignore storage errors
    }
    authApi
      .getMe()
      .then((u) => {
        setUser(u as User);
        setToken(COOKIE_SESSION_SENTINEL);
      })
      .catch(() => {
        setToken(null);
        setUser(null);
      })
      .finally(() => setIsLoading(false));
  }, []);

  const login = useCallback(
    async (
      email: string,
      password: string,
      opts: { totp_code?: string; totp_backup_code?: string } = {},
    ) => {
      setIsLoading(true);
      setError(null);
      try {
        const res = await authApi.login(email, password, opts);
        if (res.totp_required) {
          // No token issued — caller should now collect a code and retry.
          return {
            totp_required: true,
            method: res.method,
            phone_hint: res.phone_hint ?? null,
          };
        }
        if (!res.user) {
          throw new Error(res.message || 'Login failed');
        }
        try {
          localStorage.removeItem('vendly_token');
        } catch {
          // ignore
        }
        setToken(COOKIE_SESSION_SENTINEL);
        setUser(res.user as User);
        return;
      } catch (err: any) {
        setError(err.message || 'Login failed');
        throw err;
      } finally {
        setIsLoading(false);
      }
    },
    [],
  );

  const register = useCallback(
    async (data: {
      full_name: string;
      email: string;
      password: string;
      school: string;
      accept_terms: boolean;
      marketing_opt_in?: boolean;
    }) => {
      setIsLoading(true);
      setError(null);
      try {
        const res = await authApi.register(data);
        return res;
      } catch (err: any) {
        setError(err.message || 'Registration failed');
        throw err;
      } finally {
        setIsLoading(false);
      }
    },
    [],
  );

  const logout = useCallback(() => {
    authApi.logout().catch(() => {});
    try {
      localStorage.removeItem('vendly_token');
    } catch {
      // ignore
    }
    setToken(null);
    setUser(null);
  }, []);

  const clearError = useCallback(() => setError(null), []);

  const refreshUser = useCallback(async () => {
    try {
      const u = await authApi.getMe();
      setUser(u as User);
      setToken(COOKIE_SESSION_SENTINEL);
    } catch {
      // ignore
    }
  }, []);

  const setAuthData = useCallback((_newToken: string, newUser: User) => {
    try {
      localStorage.removeItem('vendly_token');
    } catch {
      // ignore
    }
    setToken(COOKIE_SESSION_SENTINEL);
    setUser(newUser);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isAuthenticated,
        isLoading,
        error,
        login,
        register,
        logout,
        clearError,
        refreshUser,
        setAuthData,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
