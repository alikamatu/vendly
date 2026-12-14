'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  Shield,
  ShieldCheck,
  ShieldOff,
  AlertTriangle,
  Ban,
  CheckCircle2,
  Trash2,
  KeyRound,
  Sparkles,
  Store,
  Package,
  ShoppingBag,
  Flag,
  Send,
  Mail,
  RotateCcw,
  ExternalLink,
  RefreshCw,
  MapPin,
  CreditCard,
  Save,
  Lock,
  Phone,
  Clock,
  Star,
  Wallet,
  FileText,
  Truck,
  Globe,
  User as UserIcon,
  Copy,
  Check,
  Building2,
  AlertCircle,
} from 'lucide-react';
import { AdminShell } from '@/components/layout/AdminShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Spinner } from '@/components/ui/spinner';
import { dateShort, dateTime, formatCurrency, shortId } from '@/lib/format';
import { useToast } from '@/contexts/ToastContext';
import { useConfirm } from '@/contexts/ConfirmContext';
import { useAuth } from '@/contexts/AuthContext';
import { VendlyUserService } from '@/services/user.service';
import type { AdminUserDetail, UserRole } from '@/types/operations';

const STOREFRONT_BASE_URL = process.env.NEXT_PUBLIC_WEB_URL || 'https://verndly.com';

type ProfileTab = 'overview' | 'buyer' | 'store' | 'finance' | 'controls';

function isImageUrl(url?: string | null): boolean {
  if (!url) return false;
  return /\.(png|jpe?g|webp|gif|avif)(\?|$)/i.test(url) || url.includes('/image/upload/');
}

function AvatarThumb({
  src,
  name,
  size = 'md',
}: {
  src?: string | null;
  name?: string | null;
  size?: 'sm' | 'md' | 'lg';
}) {
  const dims =
    size === 'lg'
      ? 'h-16 w-16 text-lg'
      : size === 'sm'
        ? 'h-7 w-7 text-[10px]'
        : 'h-10 w-10 text-xs';
  const initial = (name || 'U').trim().charAt(0).toUpperCase() || 'U';
  if (src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt={name || 'Profile photo'}
        className={`${dims} border-border shrink-0 rounded-full border object-cover`}
      />
    );
  }
  return (
    <div
      className={`${dims} bg-muted text-muted-foreground border-border flex shrink-0 items-center justify-center rounded-full border font-semibold uppercase`}
    >
      {initial}
    </div>
  );
}

function StoreLogoThumb({
  src,
  name,
  size = 'md',
}: {
  src?: string | null;
  name?: string | null;
  size?: 'sm' | 'md' | 'lg';
}) {
  const dims = size === 'lg' ? 'h-16 w-16' : size === 'sm' ? 'h-7 w-7' : 'h-10 w-10';
  const iconDims = size === 'lg' ? 'h-7 w-7' : size === 'sm' ? 'h-3.5 w-3.5' : 'h-5 w-5';
  if (src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt={name || 'Store logo'}
        className={`${dims} border-border shrink-0 rounded-xl border object-cover`}
      />
    );
  }
  return (
    <div
      className={`${dims} bg-muted text-muted-foreground border-border flex shrink-0 items-center justify-center rounded-xl border`}
    >
      <Store className={iconDims} />
    </div>
  );
}

export default function AdminUserDetailPage() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const userId = typeof params?.id === 'string' ? params.id : '';

  const { user: currentAdmin } = useAuth();
  const { success, error: toastError } = useToast();
  const { confirm } = useConfirm();

  const requestedTab = searchParams.get('tab') as ProfileTab | null;
  const [tab, setTab] = useState<ProfileTab>(requestedTab || 'overview');
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [detail, setDetail] = useState<AdminUserDetail | null>(null);
  const [copiedId, setCopiedId] = useState(false);

  // Inline edit forms
  const [editProfile, setEditProfile] = useState({
    full_name: '',
    email: '',
    school: '',
    phone_e164: '',
    reason: '',
  });
  const [editStore, setEditStore] = useState({
    store_name: '',
    store_link: '',
    bio: '',
    whatsapp_number: '',
    location: '',
    area: '',
    payment_timing: '',
    service_area: '',
    avg_delivery_time: '',
    onboarding_completed: false,
    reason: '',
  });

  // Control action inputs
  const [suspendReason, setSuspendReason] = useState('');
  const [warnReason, setWarnReason] = useState('');
  const [notifyTitle, setNotifyTitle] = useState('');
  const [notifyBody, setNotifyBody] = useState('');
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleteReason, setDeleteReason] = useState('');

  const hydrateForms = (d: AdminUserDetail) => {
    setEditProfile({
      full_name: d.user.full_name || '',
      email: d.user.email || '',
      school: d.user.school || '',
      phone_e164: d.user.phone_e164 || '',
      reason: '',
    });
    if (d.user.seller_profile) {
      const s = d.user.seller_profile;
      setEditStore({
        store_name: s.store_name || '',
        store_link: s.store_link || '',
        bio: s.bio || '',
        whatsapp_number: s.whatsapp_number || '',
        location: s.location || '',
        area: s.area || '',
        payment_timing: s.payment_timing || '',
        service_area: s.service_area || '',
        avg_delivery_time: s.avg_delivery_time || '',
        onboarding_completed: Boolean(s.onboarding_completed),
        reason: '',
      });
    }
  };

  const loadDetail = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    try {
      const d = await VendlyUserService.getUserById(userId);
      setDetail(d);
      hydrateForms(d);
      if ((requestedTab === 'store' || requestedTab === 'finance') && !d.user.seller_profile) {
        setTab('overview');
      }
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Failed to load user dossier');
    } finally {
      setLoading(false);
    }
  }, [userId, requestedTab, toastError]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  useEffect(() => {
    if (
      requestedTab &&
      ['overview', 'buyer', 'store', 'finance', 'controls'].includes(requestedTab)
    ) {
      setTab(requestedTab);
    }
  }, [requestedTab]);

  const u = detail?.user ?? null;
  const store = u?.seller_profile ?? null;
  const isSelf = Boolean(currentAdmin?.id && u?.id && currentAdmin.id === u.id);

  const tabs = useMemo(() => {
    const list: Array<{ id: ProfileTab; label: string; icon: React.ElementType; count?: number }> =
      [
        { id: 'overview', label: 'Overview & Profile', icon: UserIcon },
        {
          id: 'buyer',
          label: 'Buyer Activity',
          icon: ShoppingBag,
          count: detail?.buyerStats?.totalOrders,
        },
      ];
    if (store) {
      list.push({
        id: 'store',
        label: 'Seller & Storefront',
        icon: Store,
        count: detail?.stats?.productCount,
      });
      list.push({
        id: 'finance',
        label: 'Payouts & Ledger',
        icon: Wallet,
        count: detail?.payouts?.length,
      });
    }
    list.push({ id: 'controls', label: 'Admin Controls', icon: Lock });
    return list;
  }, [store, detail]);

  const handleSelectTab = (next: ProfileTab) => {
    setTab(next);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', next);
      window.history.replaceState({}, '', url.toString());
    }
  };

  const handleCopyId = async () => {
    if (!u) return;
    try {
      await navigator.clipboard.writeText(u.id);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 1800);
    } catch {
      // ignore clipboard error
    }
  };

  const runAction = async (fn: () => Promise<{ message?: string } | unknown>, okMsg?: string) => {
    setActionLoading(true);
    try {
      const res: any = await fn();
      success(okMsg || res?.message || 'Action completed');
      await loadDetail();
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Operation failed');
    } finally {
      setActionLoading(false);
    }
  };

  const handleRoleChange = async (nextRole: UserRole) => {
    if (!u || u.role === nextRole) return;
    const ok = await confirm({
      title: `Change Role to ${nextRole}`,
      description:
        nextRole === 'ADMIN'
          ? `Grant FULL Super Admin privileges to ${u.full_name || u.email}? They will have restricted access to platform operations.`
          : `Change ${u.full_name || u.email}'s permission role from ${u.role} to ${nextRole}?`,
      confirmText: `Set Role: ${nextRole}`,
      variant: nextRole === 'ADMIN' ? 'danger' : 'warning',
    });
    if (!ok) return;
    await runAction(() => VendlyUserService.updateRole(u.id, nextRole));
  };

  const handleToggleSuspension = async () => {
    if (!u) return;
    const suspending = !u.is_suspended;
    const ok = await confirm({
      title: suspending ? 'Suspend User Account' : 'Lift Account Suspension',
      description: suspending
        ? `Suspend ${u.full_name || u.email}? Their login, storefront, and listings will be blocked immediately.`
        : `Restore access for ${u.full_name || u.email}?`,
      confirmText: suspending ? 'Suspend Account' : 'Lift Suspension',
      variant: suspending ? 'danger' : 'warning',
    });
    if (!ok) return;
    await runAction(() =>
      VendlyUserService.toggleSuspension(u.id, suspendReason.trim() || undefined),
    );
    setSuspendReason('');
  };

  const handleToggleVerify = async () => {
    if (!u) return;
    const next = !u.is_verified;
    const ok = await confirm({
      title: next ? 'Verify Account' : 'Revoke Verification',
      description: next
        ? `Mark ${u.full_name || u.email} as verified on Verndly?`
        : `Revoke verified badge from ${u.full_name || u.email}?`,
      confirmText: next ? 'Verify Account' : 'Revoke Badge',
      variant: 'warning',
    });
    if (!ok) return;
    await runAction(() => VendlyUserService.setVerification(u.id, next));
  };

  const handleWarn = async () => {
    if (!u) return;
    if (warnReason.trim().length < 2) {
      toastError('Enter a reason before issuing a warning.');
      return;
    }
    await runAction(() => VendlyUserService.warnUser(u.id, warnReason.trim()));
    setWarnReason('');
  };

  const handleResetWarnings = async () => {
    if (!u) return;
    const ok = await confirm({
      title: 'Reset Warning Count',
      description: `Clear all ${u.warnings} warning(s) on ${u.full_name || u.email}?`,
      confirmText: 'Clear Warnings',
      variant: 'warning',
    });
    if (!ok) return;
    await runAction(() => VendlyUserService.resetWarnings(u.id));
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!u) return;
    await runAction(() =>
      VendlyUserService.updateProfile(u.id, {
        full_name: editProfile.full_name,
        email: editProfile.email,
        school: editProfile.school,
        phone_e164: editProfile.phone_e164 || null,
        reason: editProfile.reason || undefined,
      }),
    );
  };

  const handleSaveStore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!u || !store) return;
    await runAction(() =>
      VendlyUserService.updateStore(u.id, {
        store_name: editStore.store_name,
        store_link: editStore.store_link,
        bio: editStore.bio || null,
        whatsapp_number: editStore.whatsapp_number || null,
        location: editStore.location || null,
        area: editStore.area || null,
        payment_timing: editStore.payment_timing || undefined,
        service_area: editStore.service_area || undefined,
        avg_delivery_time: editStore.avg_delivery_time || undefined,
        onboarding_completed: editStore.onboarding_completed,
        reason: editStore.reason || undefined,
      }),
    );
  };

  const handleSendNotification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!u) return;
    if (notifyTitle.trim().length < 2 || notifyBody.trim().length < 2) {
      toastError('Provide both a notification title and message.');
      return;
    }
    await runAction(() =>
      VendlyUserService.notifyUser(u.id, {
        title: notifyTitle.trim(),
        body: notifyBody.trim(),
      }),
    );
    setNotifyTitle('');
    setNotifyBody('');
  };

  const handlePermanentDelete = async () => {
    if (!u) return;
    if (
      deleteConfirmText.trim().toUpperCase() !== 'DELETE' &&
      deleteConfirmText.trim().toLowerCase() !== (u.email || '').toLowerCase()
    ) {
      toastError(`Type DELETE or "${u.email}" to confirm permanent deletion.`);
      return;
    }
    setActionLoading(true);
    try {
      const res = await VendlyUserService.executeDeletion(
        u.id,
        deleteConfirmText.trim(),
        deleteReason.trim() || undefined,
      );
      success(res.message || 'Account permanently deleted');
      router.push('/users');
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Permanent deletion failed');
    } finally {
      setActionLoading(false);
    }
  };

  const socialEntries =
    store?.social_links && typeof store.social_links === 'object'
      ? Object.entries(store.social_links).filter(([, val]) => Boolean(val && String(val).trim()))
      : [];

  return (
    <AdminShell>
      <div className="space-y-6 pb-16">
        {/* Top Breadcrumb & Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/users"
              className="border-border bg-card text-foreground hover:bg-muted/60 inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Users &amp; Stores
            </Link>
            {u && (
              <button
                type="button"
                onClick={() => void handleCopyId()}
                className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 font-mono text-[11px]"
                title="Copy full User ID"
              >
                ID: {shortId(u.id)}
                {copiedId ? (
                  <Check className="h-3 w-3 text-emerald-500" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {store && (
              <a
                href={`${STOREFRONT_BASE_URL}/s/${store.store_link}`}
                target="_blank"
                rel="noopener noreferrer"
                className="border-border bg-card text-foreground hover:bg-muted/60 inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Live Storefront
              </a>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={() => void loadDetail()}
              disabled={loading}
              className="gap-1.5 text-xs"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
          </div>
        </div>

        {loading && !detail ? (
          <div className="flex flex-col items-center justify-center gap-3 py-28">
            <Spinner size="lg" className="text-brand" />
            <p className="text-muted-foreground text-xs">
              Loading full buyer, seller &amp; store dossier…
            </p>
          </div>
        ) : !u || !detail ? (
          <div className="bg-card border-border rounded-2xl border p-12 text-center">
            <AlertCircle className="text-muted-foreground mx-auto mb-3 h-8 w-8" />
            <h3 className="text-foreground text-base font-semibold">User not found</h3>
            <p className="text-muted-foreground mt-1 text-xs">
              This account may have been deleted or the ID is invalid.
            </p>
            <Link
              href="/users"
              className="bg-foreground text-background mt-4 inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
            >
              Return to Directory
            </Link>
          </div>
        ) : (
          <>
            {/* ── HERO PROFILE PHOTO + STORE LOGO HEADER ────────────────────────── */}
            <div className="bg-card border-border rounded-2xl border p-5 sm:p-6">
              <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
                {/* User / Buyer Identity + Profile Photo */}
                <div className="flex items-start gap-4">
                  <div className="relative shrink-0">
                    {u.avatar_url ? (
                      <a
                        href={u.avatar_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Open full profile photo"
                        className="block transition-opacity hover:opacity-90"
                      >
                        <AvatarThumb src={u.avatar_url} name={u.full_name || u.email} size="lg" />
                      </a>
                    ) : (
                      <AvatarThumb src={null} name={u.full_name || u.email} size="lg" />
                    )}
                    {u.is_verified && (
                      <span
                        title="Verified account"
                        className="bg-card absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full shadow-sm"
                      >
                        <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                      </span>
                    )}
                  </div>

                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h1 className="text-foreground text-xl font-bold tracking-tight sm:text-2xl">
                        {u.full_name || 'Unnamed User'}
                      </h1>
                      <Badge
                        variant={
                          u.role === 'ADMIN' ? 'brand' : u.role === 'SELLER' ? 'info' : 'default'
                        }
                      >
                        {u.role}
                      </Badge>
                      {u.is_pro && (
                        <Badge variant="brand">
                          <Sparkles className="mr-1 h-3 w-3" />
                          Pro{u.pro_expires_at ? ` · ${dateShort(u.pro_expires_at)}` : ''}
                        </Badge>
                      )}
                    </div>

                    <div className="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                      <span className="inline-flex items-center gap-1 break-all">
                        <Mail className="h-3.5 w-3.5 shrink-0" />
                        {u.email || 'No email'}
                      </span>
                      {u.phone_e164 && (
                        <span className="inline-flex items-center gap-1">
                          <Phone className="h-3.5 w-3.5 shrink-0" />
                          {u.phone_e164}
                        </span>
                      )}
                      {u.school && (
                        <span className="inline-flex items-center gap-1">
                          <Building2 className="h-3.5 w-3.5 shrink-0" />
                          {u.school}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      {u.is_verified ? (
                        <Badge variant="success" dot>
                          Verified
                        </Badge>
                      ) : (
                        <Badge variant="default" dot>
                          Unverified
                        </Badge>
                      )}
                      {u.is_suspended && (
                        <Badge variant="danger" dot>
                          Suspended
                        </Badge>
                      )}
                      {u.deletion_scheduled_for && (
                        <Badge variant="danger" dot>
                          Deleting {dateShort(u.deletion_scheduled_for)}
                        </Badge>
                      )}
                      {u.disabled_at && !u.deletion_scheduled_for && (
                        <Badge variant="warning" dot>
                          Self-Disabled
                        </Badge>
                      )}
                      {u.totp_enabled && (
                        <Badge variant="info">2FA ({u.totp_method || 'TOTP'})</Badge>
                      )}
                      {u.oauth_provider && (
                        <Badge variant="outline">OAuth: {u.oauth_provider}</Badge>
                      )}
                      {u.warnings > 0 && (
                        <Badge variant="warning">
                          <AlertTriangle className="mr-1 h-3 w-3" />
                          {u.warnings} Warning(s)
                        </Badge>
                      )}
                    </div>
                  </div>
                </div>

                {/* Seller Storefront Brand Card (Logo + Status) */}
                {store && (
                  <div className="bg-muted/30 border-border flex items-center gap-3.5 rounded-2xl border p-3.5 lg:min-w-[300px]">
                    {store.logo_url ? (
                      <a
                        href={store.logo_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Open full store logo"
                        className="shrink-0 transition-opacity hover:opacity-90"
                      >
                        <StoreLogoThumb src={store.logo_url} name={store.store_name} size="lg" />
                      </a>
                    ) : (
                      <StoreLogoThumb src={null} name={store.store_name} size="lg" />
                    )}
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-1.5">
                        <p className="text-foreground truncate text-sm font-bold">
                          {store.store_name}
                        </p>
                        {store.is_seller_verified && (
                          <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-500" />
                        )}
                      </div>
                      <p className="text-muted-foreground truncate text-xs">@{store.store_link}</p>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {store.is_shop_open === false ? (
                          <Badge variant="warning" dot>
                            Shop Closed
                          </Badge>
                        ) : (
                          <Badge variant="success" dot>
                            Shop Open
                          </Badge>
                        )}
                        <span className="text-muted-foreground inline-flex items-center gap-0.5 text-[11px] font-medium">
                          <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                          {(store.rating_avg ?? 0).toFixed(1)} ({store.rating_count ?? 0})
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {isSelf && (
                <div className="mt-4 flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-600 dark:text-amber-400">
                  <Lock className="h-4 w-4 shrink-0" />
                  <span>
                    You are viewing your own Super Admin account. Self-demotion, self-suspension,
                    and self-deletion are locked.
                  </span>
                </div>
              )}
            </div>

            {/* ── KPI SUMMARY STRIP ────────────────────────────────────────────── */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <div className="bg-card border-border rounded-2xl border p-4">
                <span className="text-muted-foreground text-[10px] font-semibold uppercase tracking-wider">
                  Buyer Orders
                </span>
                <p className="text-foreground mt-1 text-xl font-bold">
                  {detail.buyerStats.totalOrders}
                </p>
                <p className="text-muted-foreground mt-0.5 font-mono text-[11px]">
                  {formatCurrency(detail.buyerStats.totalSpent)} spent
                </p>
              </div>

              <div className="bg-card border-border rounded-2xl border p-4">
                <span className="text-muted-foreground text-[10px] font-semibold uppercase tracking-wider">
                  Addresses &amp; Saved
                </span>
                <p className="text-foreground mt-1 text-xl font-bold">{u.addresses?.length ?? 0}</p>
                <p className="text-muted-foreground mt-0.5 text-[11px]">
                  {detail.buyerStats.favoritesCount ?? 0} favorites ·{' '}
                  {detail.reviewsWritten?.length ?? 0} reviews
                </p>
              </div>

              {store ? (
                <>
                  <div className="bg-card border-border rounded-2xl border p-4">
                    <span className="text-muted-foreground text-[10px] font-semibold uppercase tracking-wider">
                      Store Products
                    </span>
                    <p className="text-foreground mt-1 text-xl font-bold">
                      {detail.stats?.productCount ?? detail.products.length}
                    </p>
                    <p className="text-muted-foreground mt-0.5 text-[11px]">
                      {detail.stats?.totalOrders ?? 0} seller orders
                    </p>
                  </div>

                  <div className="bg-card border-border rounded-2xl border p-4">
                    <span className="text-muted-foreground text-[10px] font-semibold uppercase tracking-wider">
                      Total Earned
                    </span>
                    <p className="mt-1 font-mono text-xl font-bold text-emerald-500">
                      {formatCurrency(store.balance_snapshot?.total_earned ?? 0)}
                    </p>
                    <p className="text-muted-foreground mt-0.5 font-mono text-[11px]">
                      {formatCurrency(store.balance_snapshot?.available_balance ?? 0)} avail
                    </p>
                  </div>

                  <div className="bg-card border-border rounded-2xl border p-4">
                    <span className="text-muted-foreground text-[10px] font-semibold uppercase tracking-wider">
                      Pending Escrow
                    </span>
                    <p className="mt-1 font-mono text-xl font-bold text-amber-500">
                      {formatCurrency(store.balance_snapshot?.pending_balance ?? 0)}
                    </p>
                    <p className="text-muted-foreground mt-0.5 font-mono text-[11px]">
                      {formatCurrency(store.balance_snapshot?.total_withdrawn ?? 0)} withdrawn
                    </p>
                  </div>
                </>
              ) : (
                <div className="bg-card border-border col-span-2 rounded-2xl border p-4 sm:col-span-1 lg:col-span-3">
                  <span className="text-muted-foreground text-[10px] font-semibold uppercase tracking-wider">
                    Storefront Status
                  </span>
                  <p className="text-foreground mt-1 text-base font-semibold">Buyer Only</p>
                  <p className="text-muted-foreground mt-0.5 text-[11px]">
                    This user has not created a seller store.
                  </p>
                </div>
              )}

              <div className="bg-card border-border rounded-2xl border p-4">
                <span className="text-muted-foreground text-[10px] font-semibold uppercase tracking-wider">
                  Trust &amp; Disputes
                </span>
                <p
                  className={`mt-1 text-xl font-bold ${
                    detail.reportsReceived.length > 0 || u.warnings > 0
                      ? 'text-rose-500'
                      : 'text-foreground'
                  }`}
                >
                  {detail.reportsReceived.length} reports
                </p>
                <p className="text-muted-foreground mt-0.5 text-[11px]">
                  {(detail.returnRequests?.length ?? 0) + (detail.sellerReturns?.length ?? 0)}{' '}
                  returns · {u.warnings} warn
                </p>
              </div>
            </div>

            {/* ── PAGE NAVIGATION TABS ─────────────────────────────────────────── */}
            <div className="border-border flex flex-wrap items-center gap-2 border-b pb-3">
              {tabs.map((item) => {
                const Icon = item.icon;
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectTab(item.id)}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-foreground text-background'
                        : 'bg-card border-border text-muted-foreground hover:text-foreground border'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{item.label}</span>
                    {typeof item.count === 'number' && (
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                          active ? 'bg-background/20 text-background' : 'bg-muted text-foreground'
                        }`}
                      >
                        {item.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* ══════════════════════════════════════════════════════════════════
                TAB 1: OVERVIEW & PROFILE
            ══════════════════════════════════════════════════════════════════ */}
            {tab === 'overview' && (
              <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
                <div className="space-y-6 xl:col-span-2">
                  {/* Complete Account Identity & Security Grid */}
                  <div className="bg-card border-border rounded-2xl border p-5">
                    <h2 className="text-foreground mb-4 flex items-center gap-2 text-sm font-semibold">
                      <Shield className="h-4 w-4" />
                      Full Account Identity &amp; Security
                    </h2>
                    <div className="grid grid-cols-1 gap-4 text-xs sm:grid-cols-2 lg:grid-cols-3">
                      <div>
                        <span className="text-muted-foreground text-[10px] uppercase">User ID</span>
                        <p className="text-foreground mt-0.5 break-all font-mono text-[11px]">
                          {u.id}
                        </p>
                      </div>
                      <div>
                        <span className="text-muted-foreground text-[10px] uppercase">
                          Full Name
                        </span>
                        <p className="text-foreground mt-0.5 font-medium">{u.full_name || '—'}</p>
                      </div>
                      <div>
                        <span className="text-muted-foreground text-[10px] uppercase">Email</span>
                        <p className="text-foreground mt-0.5 break-all font-medium">
                          {u.email || '—'}
                        </p>
                      </div>
                      <div>
                        <span className="text-muted-foreground text-[10px] uppercase">
                          Phone (E.164)
                        </span>
                        <p className="text-foreground mt-0.5 font-medium">
                          {u.phone_e164 || '—'}
                          {u.phone_verified_at && (
                            <span className="ml-1.5 text-[10px] text-emerald-500">
                              (Verified {dateShort(u.phone_verified_at)})
                            </span>
                          )}
                        </p>
                      </div>
                      <div>
                        <span className="text-muted-foreground text-[10px] uppercase">
                          School / Business
                        </span>
                        <p className="text-foreground mt-0.5 font-medium">{u.school || '—'}</p>
                      </div>
                      <div>
                        <span className="text-muted-foreground text-[10px] uppercase">
                          Authentication &amp; 2FA
                        </span>
                        <p className="text-foreground mt-0.5 font-medium">
                          {u.oauth_provider ? `OAuth (${u.oauth_provider})` : 'Email / Password'} •{' '}
                          {u.totp_enabled
                            ? `2FA ${u.totp_method || 'TOTP'}${u.totp_verified_at ? ` (${dateShort(u.totp_verified_at)})` : ''}`
                            : 'No 2FA'}
                        </p>
                      </div>
                      <div>
                        <span className="text-muted-foreground text-[10px] uppercase">Joined</span>
                        <p className="text-foreground mt-0.5 font-medium">
                          {dateTime(u.created_at)}
                        </p>
                      </div>
                      <div>
                        <span className="text-muted-foreground text-[10px] uppercase">
                          Last Updated
                        </span>
                        <p className="text-foreground mt-0.5 font-medium">
                          {u.updated_at ? dateTime(u.updated_at) : '—'}
                        </p>
                      </div>
                      <div>
                        <span className="text-muted-foreground text-[10px] uppercase">
                          Terms Accepted
                        </span>
                        <p className="text-foreground mt-0.5 font-medium">
                          {u.terms_accepted_at ? dateTime(u.terms_accepted_at) : '—'}
                        </p>
                      </div>
                      {u.disabled_at && (
                        <div>
                          <span className="text-muted-foreground text-[10px] uppercase">
                            Self-Disabled At
                          </span>
                          <p className="mt-0.5 font-medium text-amber-500">
                            {dateTime(u.disabled_at)}
                          </p>
                        </div>
                      )}
                      {u.deletion_requested_at && (
                        <div>
                          <span className="text-muted-foreground text-[10px] uppercase">
                            Deletion Requested
                          </span>
                          <p className="mt-0.5 font-medium text-rose-500">
                            {dateTime(u.deletion_requested_at)}
                          </p>
                        </div>
                      )}
                      {u.deletion_scheduled_for && (
                        <div>
                          <span className="text-muted-foreground text-[10px] uppercase">
                            Scheduled Permanent Deletion
                          </span>
                          <p className="mt-0.5 font-medium text-rose-500">
                            {dateTime(u.deletion_scheduled_for)}
                          </p>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Edit User Profile Form */}
                  <form
                    onSubmit={handleSaveProfile}
                    className="bg-card border-border space-y-4 rounded-2xl border p-5"
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="text-foreground text-sm font-semibold">Edit User Profile</h3>
                      <span className="text-muted-foreground text-[11px]">Audit-logged</span>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="text-muted-foreground mb-1 block text-[10px] uppercase">
                          Full Name
                        </label>
                        <Input
                          value={editProfile.full_name}
                          onChange={(e) =>
                            setEditProfile((p) => ({ ...p, full_name: e.target.value }))
                          }
                          className="h-9 text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-muted-foreground mb-1 block text-[10px] uppercase">
                          Email
                        </label>
                        <Input
                          type="email"
                          value={editProfile.email}
                          onChange={(e) => setEditProfile((p) => ({ ...p, email: e.target.value }))}
                          className="h-9 text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-muted-foreground mb-1 block text-[10px] uppercase">
                          Phone (E.164 / Local)
                        </label>
                        <Input
                          value={editProfile.phone_e164}
                          onChange={(e) =>
                            setEditProfile((p) => ({ ...p, phone_e164: e.target.value }))
                          }
                          placeholder="+233..."
                          className="h-9 text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-muted-foreground mb-1 block text-[10px] uppercase">
                          School / Affiliation
                        </label>
                        <Input
                          value={editProfile.school}
                          onChange={(e) =>
                            setEditProfile((p) => ({ ...p, school: e.target.value }))
                          }
                          className="h-9 text-xs"
                        />
                      </div>
                    </div>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <Input
                        value={editProfile.reason}
                        onChange={(e) => setEditProfile((p) => ({ ...p, reason: e.target.value }))}
                        placeholder="Optional audit reason for profile change…"
                        className="h-9 flex-1 text-xs"
                      />
                      <Button
                        type="submit"
                        size="sm"
                        disabled={actionLoading}
                        className="h-9 gap-1.5 text-xs"
                      >
                        <Save className="h-3.5 w-3.5" />
                        Save Profile
                      </Button>
                    </div>
                  </form>
                </div>

                {/* Right Column: Photos, Verification Document & Approval History */}
                <div className="space-y-6">
                  {/* Profile Photo & Store Logo Media Card */}
                  <div className="bg-card border-border space-y-4 rounded-2xl border p-5">
                    <h3 className="text-foreground text-sm font-semibold">
                      Profile Photo &amp; Brand Media
                    </h3>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="bg-muted/30 border-border flex flex-col items-center gap-2 rounded-xl border p-3 text-center">
                        <AvatarThumb src={u.avatar_url} name={u.full_name || u.email} size="lg" />
                        <p className="text-foreground text-[11px] font-semibold">Profile Photo</p>
                        {u.avatar_url ? (
                          <a
                            href={u.avatar_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-brand inline-flex items-center gap-1 text-[10px] hover:underline"
                          >
                            View Full <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        ) : (
                          <span className="text-muted-foreground text-[10px]">Not uploaded</span>
                        )}
                      </div>

                      <div className="bg-muted/30 border-border flex flex-col items-center gap-2 rounded-xl border p-3 text-center">
                        <StoreLogoThumb
                          src={store?.logo_url}
                          name={store?.store_name || 'No store'}
                          size="lg"
                        />
                        <p className="text-foreground text-[11px] font-semibold">Store Logo</p>
                        {store?.logo_url ? (
                          <a
                            href={store.logo_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-brand inline-flex items-center gap-1 text-[10px] hover:underline"
                          >
                            View Full <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        ) : (
                          <span className="text-muted-foreground text-[10px]">
                            {store ? 'No logo uploaded' : 'Not a seller'}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Verification Document & History */}
                  <div className="bg-card border-border space-y-4 rounded-2xl border p-5">
                    <h3 className="text-foreground flex items-center gap-1.5 text-sm font-semibold">
                      <FileText className="h-4 w-4" />
                      Verification &amp; KYC
                    </h3>

                    {u.verification_doc ? (
                      <div className="space-y-2">
                        {isImageUrl(u.verification_doc) && (
                          <a
                            href={u.verification_doc}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="border-border block overflow-hidden rounded-xl border"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={u.verification_doc}
                              alt="Submitted verification document"
                              className="max-h-48 w-full object-cover"
                            />
                          </a>
                        )}
                        <a
                          href={u.verification_doc}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-brand inline-flex items-center gap-1 text-xs font-medium hover:underline"
                        >
                          Open Submitted Document <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                    ) : (
                      <p className="text-muted-foreground text-xs">
                        No verification document uploaded.
                      </p>
                    )}

                    {u.admin_approvals && u.admin_approvals.length > 0 && (
                      <div className="border-border space-y-2 border-t pt-3">
                        <p className="text-muted-foreground text-[10px] font-semibold uppercase tracking-wider">
                          Submission History ({u.admin_approvals.length})
                        </p>
                        {u.admin_approvals.map((ap) => (
                          <div
                            key={ap.id}
                            className="bg-muted/20 border-border flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
                          >
                            <div>
                              <span className="text-foreground font-medium">{ap.type}</span>
                              <p className="text-muted-foreground text-[10px]">
                                Submitted {dateShort(ap.created_at)}
                                {ap.reviewed_at ? ` • Reviewed ${dateShort(ap.reviewed_at)}` : ''}
                              </p>
                            </div>
                            <Badge
                              variant={
                                ap.status === 'APPROVED'
                                  ? 'success'
                                  : ap.status === 'REJECTED'
                                    ? 'danger'
                                    : 'warning'
                              }
                            >
                              {ap.status}
                            </Badge>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* ══════════════════════════════════════════════════════════════════
                TAB 2: BUYER ACTIVITY (ADDRESSES, ORDERS, REVIEWS, RETURNS, REPORTS)
            ══════════════════════════════════════════════════════════════════ */}
            {tab === 'buyer' && (
              <div className="space-y-6">
                {/* Saved Delivery Addresses */}
                <div className="bg-card border-border space-y-3 rounded-2xl border p-5">
                  <h2 className="text-foreground flex items-center gap-2 text-sm font-semibold">
                    <MapPin className="h-4 w-4" />
                    Saved Delivery Addresses ({u.addresses?.length ?? 0})
                  </h2>
                  {!u.addresses || u.addresses.length === 0 ? (
                    <p className="text-muted-foreground text-xs">No saved delivery addresses.</p>
                  ) : (
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                      {u.addresses.map((a) => (
                        <div
                          key={a.id}
                          className="bg-muted/20 border-border space-y-1 rounded-xl border p-3.5 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-foreground font-semibold">
                              {a.label ? `${a.label} · ` : ''}
                              {a.name}
                            </span>
                            {a.is_default && <Badge variant="info">Default</Badge>}
                          </div>
                          <p className="text-muted-foreground">
                            {a.street}, {a.city}
                            {a.region ? `, ${a.region}` : ''}
                          </p>
                          <p className="text-muted-foreground text-[11px]">{a.phone}</p>
                          {a.latitude != null && a.longitude != null && (
                            <a
                              href={`https://www.openstreetmap.org/?mlat=${a.latitude}&mlon=${a.longitude}#map=16/${a.latitude}/${a.longitude}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-brand inline-flex items-center gap-1 pt-0.5 font-mono text-[10px] hover:underline"
                            >
                              {a.latitude.toFixed(5)}, {a.longitude.toFixed(5)}
                              <ExternalLink className="h-2.5 w-2.5" />
                            </a>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Buyer Recent Purchases */}
                <div className="bg-card border-border space-y-3 rounded-2xl border p-5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-foreground flex items-center gap-2 text-sm font-semibold">
                      <ShoppingBag className="h-4 w-4" />
                      Purchases &amp; Orders ({detail.buyerStats.totalOrders})
                    </h2>
                    <span className="text-muted-foreground font-mono text-xs">
                      Lifetime Spent:{' '}
                      <strong className="text-foreground">
                        {formatCurrency(detail.buyerStats.totalSpent)}
                      </strong>
                    </span>
                  </div>
                  {detail.buyerStats.recentOrders.length === 0 ? (
                    <p className="text-muted-foreground text-xs">No purchases yet.</p>
                  ) : (
                    <div className="space-y-2">
                      {detail.buyerStats.recentOrders.map((o) => (
                        <div
                          key={o.id}
                          className="bg-muted/20 border-border flex flex-col justify-between gap-3 rounded-xl border p-3.5 text-xs sm:flex-row sm:items-center"
                        >
                          <div className="flex min-w-0 items-start gap-3">
                            {o.thumbnail ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={o.thumbnail}
                                alt={o.items_summary}
                                className="border-border h-11 w-11 shrink-0 rounded-lg border object-cover"
                              />
                            ) : (
                              <div className="bg-muted flex h-11 w-11 shrink-0 items-center justify-center rounded-lg">
                                <Package className="text-muted-foreground h-4 w-4" />
                              </div>
                            )}
                            <div className="min-w-0 space-y-0.5">
                              <p className="text-foreground truncate font-semibold">
                                #{shortId(o.id)} — {o.items_summary || 'Order'}
                              </p>
                              <div className="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                                <span>{dateTime(o.created_at)}</span>
                                <span>• {o.delivery_method || 'Standard'}</span>
                                {o.delivery_location && (
                                  <span className="truncate">• {o.delivery_location}</span>
                                )}
                                {o.payment_provider && (
                                  <span>
                                    • {o.payment_provider}
                                    {o.payment_status ? ` (${o.payment_status})` : ''}
                                  </span>
                                )}
                              </div>
                              {o.seller_store_name && (
                                <div className="flex items-center gap-1.5 pt-0.5">
                                  <StoreLogoThumb
                                    src={o.seller_logo_url}
                                    name={o.seller_store_name}
                                    size="sm"
                                  />
                                  {o.seller_user_id ? (
                                    <Link
                                      href={`/users/${o.seller_user_id}?tab=store`}
                                      className="text-brand text-[11px] font-medium hover:underline"
                                    >
                                      {o.seller_store_name}
                                    </Link>
                                  ) : (
                                    <span className="text-foreground text-[11px]">
                                      {o.seller_store_name}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-2 self-end sm:self-center">
                            <span className="text-foreground font-mono text-sm font-bold">
                              {formatCurrency(o.total_amount)}
                            </span>
                            <Badge variant="default">{o.status}</Badge>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Reviews Written + Return Requests + Reports Filed */}
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                  {/* Reviews Written */}
                  <div className="bg-card border-border space-y-3 rounded-2xl border p-5">
                    <h3 className="text-foreground flex items-center gap-2 text-sm font-semibold">
                      <Star className="h-4 w-4 text-amber-500" />
                      Reviews Written ({detail.reviewsWritten?.length ?? 0})
                    </h3>
                    {!detail.reviewsWritten || detail.reviewsWritten.length === 0 ? (
                      <p className="text-muted-foreground text-xs">No reviews written yet.</p>
                    ) : (
                      <div className="space-y-2.5">
                        {detail.reviewsWritten.map((r) => (
                          <div
                            key={r.id}
                            className="bg-muted/20 border-border space-y-1.5 rounded-xl border p-3 text-xs"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-foreground font-semibold">
                                {r.product_title}
                              </span>
                              <span className="font-semibold text-amber-500">
                                {'★'.repeat(r.rating)}
                                {'☆'.repeat(Math.max(0, 5 - r.rating))}
                              </span>
                            </div>
                            {r.title && <p className="text-foreground font-medium">{r.title}</p>}
                            {r.body && <p className="text-muted-foreground">{r.body}</p>}
                            <div className="text-muted-foreground flex items-center justify-between text-[10px]">
                              <span>
                                {r.store_name ? (
                                  r.seller_user_id ? (
                                    <Link
                                      href={`/users/${r.seller_user_id}?tab=store`}
                                      className="text-brand hover:underline"
                                    >
                                      {r.store_name}
                                    </Link>
                                  ) : (
                                    r.store_name
                                  )
                                ) : (
                                  'Store'
                                )}{' '}
                                • {dateShort(r.created_at)}
                              </span>
                              <Badge variant="outline">{r.status}</Badge>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Return Requests & Reports Filed */}
                  <div className="space-y-6">
                    <div className="bg-card border-border space-y-3 rounded-2xl border p-5">
                      <h3 className="text-foreground flex items-center gap-2 text-sm font-semibold">
                        <RotateCcw className="h-4 w-4" />
                        Return &amp; Dispute Claims ({detail.returnRequests?.length ?? 0})
                      </h3>
                      {!detail.returnRequests || detail.returnRequests.length === 0 ? (
                        <p className="text-muted-foreground text-xs">
                          No return requests opened by this buyer.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {detail.returnRequests.map((ret) => (
                            <div
                              key={ret.id}
                              className="bg-muted/20 border-border space-y-1 rounded-xl border p-3 text-xs"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-foreground font-semibold">
                                  Order #{shortId(ret.order_id)} • {ret.reason}
                                </span>
                                <Badge variant="warning">{ret.status}</Badge>
                              </div>
                              <p className="text-muted-foreground text-[11px]">{ret.description}</p>
                              <p className="text-muted-foreground text-[10px]">
                                {dateTime(ret.created_at)}
                                {ret.refund_amount != null
                                  ? ` • Refund: ${formatCurrency(ret.refund_amount)}`
                                  : ''}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="bg-card border-border space-y-3 rounded-2xl border p-5">
                      <h3 className="text-foreground flex items-center gap-2 text-sm font-semibold">
                        <Flag className="h-4 w-4" />
                        Reports Filed ({detail.reportsFiled.length})
                      </h3>
                      {detail.reportsFiled.length === 0 ? (
                        <p className="text-muted-foreground text-xs">
                          No reports filed by this user.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {detail.reportsFiled.map((r) => (
                            <div
                              key={r.id}
                              className="bg-muted/20 border-border flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
                            >
                              <div>
                                <p className="text-foreground font-medium">
                                  {r.target_type} • {r.reason}
                                </p>
                                <p className="text-muted-foreground text-[10px]">
                                  {dateTime(r.created_at)}
                                </p>
                              </div>
                              <Badge variant={r.status === 'OPEN' ? 'danger' : 'default'}>
                                {r.status}
                              </Badge>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* ══════════════════════════════════════════════════════════════════
                TAB 3: SELLER & STOREFRONT
            ══════════════════════════════════════════════════════════════════ */}
            {tab === 'store' && store && (
              <div className="space-y-6">
                {/* Store Identity, Location, Logistics & Policies */}
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                  {/* Brand, Bio & Onboarding Checklist */}
                  <div className="bg-card border-border space-y-4 rounded-2xl border p-5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3.5">
                        <StoreLogoThumb src={store.logo_url} name={store.store_name} size="lg" />
                        <div>
                          <h2 className="text-foreground text-base font-bold">
                            {store.store_name}
                          </h2>
                          <p className="text-muted-foreground text-xs">@{store.store_link}</p>
                          <p className="text-muted-foreground mt-0.5 text-[11px]">
                            Created {store.created_at ? dateShort(store.created_at) : '—'}
                          </p>
                        </div>
                      </div>
                      <a
                        href={`${STOREFRONT_BASE_URL}/s/${store.store_link}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-brand inline-flex items-center gap-1 text-xs font-semibold hover:underline"
                      >
                        Visit <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </div>

                    {store.bio && (
                      <p className="bg-muted/30 text-foreground rounded-xl p-3 text-xs leading-relaxed">
                        {store.bio}
                      </p>
                    )}

                    {store.is_shop_open === false && (
                      <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
                        <p className="font-semibold">Shop is temporarily closed</p>
                        {store.shop_closed_message && (
                          <p className="mt-0.5">{store.shop_closed_message}</p>
                        )}
                        {store.shop_reopens_at && (
                          <p className="mt-0.5 text-[11px]">
                            Reopens: {dateTime(store.shop_reopens_at)}
                          </p>
                        )}
                      </div>
                    )}

                    {/* Onboarding & Verification Flags */}
                    <div>
                      <p className="text-muted-foreground mb-2 text-[10px] font-semibold uppercase tracking-wider">
                        Setup &amp; Verification Status
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        <Badge variant={store.is_seller_verified ? 'success' : 'warning'} dot>
                          {store.is_seller_verified ? 'Seller Verified' : 'Unverified Seller'}
                        </Badge>
                        <Badge variant={store.onboarding_completed ? 'success' : 'default'}>
                          Onboarding: {store.onboarding_completed ? 'Complete' : 'Incomplete'}
                        </Badge>
                        <Badge variant={store.store_profile_completed ? 'info' : 'outline'}>
                          Profile: {store.store_profile_completed ? 'Done' : 'Pending'}
                        </Badge>
                        <Badge variant={store.location_set ? 'info' : 'outline'}>
                          Location: {store.location_set ? 'Set' : 'Pending'}
                        </Badge>
                        <Badge variant={store.payment_setup_completed ? 'info' : 'outline'}>
                          Payout Setup: {store.payment_setup_completed ? 'Done' : 'Pending'}
                        </Badge>
                      </div>
                    </div>

                    {/* Social Links */}
                    {socialEntries.length > 0 && (
                      <div>
                        <p className="text-muted-foreground mb-1.5 text-[10px] font-semibold uppercase tracking-wider">
                          Social Links
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {socialEntries.map(([platform, val]) => (
                            <span
                              key={platform}
                              className="bg-muted/40 border-border text-foreground inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px]"
                            >
                              <Globe className="text-muted-foreground h-3 w-3" />
                              <strong className="capitalize">{platform}:</strong> {String(val)}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Location, Delivery & Contact Card */}
                  <div className="bg-card border-border space-y-4 rounded-2xl border p-5 text-xs">
                    <h3 className="text-foreground flex items-center gap-2 text-sm font-semibold">
                      <Truck className="h-4 w-4" />
                      Location, Logistics &amp; Contact
                    </h3>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <span className="text-muted-foreground text-[10px] uppercase">
                          WhatsApp Business
                        </span>
                        <p className="text-foreground mt-0.5 font-medium">
                          {store.whatsapp_number || '—'}
                        </p>
                      </div>
                      <div>
                        <span className="text-muted-foreground text-[10px] uppercase">
                          City / Region
                        </span>
                        <p className="text-foreground mt-0.5 font-medium">
                          {store.structured_location
                            ? `${store.structured_location.city}, ${store.structured_location.region}`
                            : store.location || '—'}
                        </p>
                      </div>
                      <div className="sm:col-span-2">
                        <span className="text-muted-foreground text-[10px] uppercase">
                          Address &amp; Landmark
                        </span>
                        <p className="text-foreground mt-0.5 font-medium">
                          {[store.location, store.area].filter(Boolean).join(' • ') || '—'}
                        </p>
                        {store.latitude != null && store.longitude != null && (
                          <a
                            href={`https://www.openstreetmap.org/?mlat=${store.latitude}&mlon=${store.longitude}#map=16/${store.latitude}/${store.longitude}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-brand mt-0.5 inline-flex items-center gap-1 font-mono text-[10px] hover:underline"
                          >
                            <MapPin className="h-3 w-3" />
                            {store.latitude.toFixed(5)}, {store.longitude.toFixed(5)} (Open on Map)
                            <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        )}
                      </div>
                      <div>
                        <span className="text-muted-foreground text-[10px] uppercase">
                          Fulfillment Mode
                        </span>
                        <p className="text-foreground mt-0.5 font-medium">
                          {store.fulfillment_mode || 'BOTH'}
                        </p>
                      </div>
                      <div>
                        <span className="text-muted-foreground text-[10px] uppercase">
                          Service Area &amp; Speed
                        </span>
                        <p className="text-foreground mt-0.5 font-medium">
                          {store.service_area || '—'}
                          {store.avg_delivery_time ? ` • ${store.avg_delivery_time}` : ''}
                        </p>
                      </div>
                      <div>
                        <span className="text-muted-foreground text-[10px] uppercase">
                          Business Hours
                        </span>
                        <p className="text-foreground mt-0.5 font-medium">
                          {store.business_hours || '—'}
                        </p>
                      </div>
                      <div>
                        <span className="text-muted-foreground text-[10px] uppercase">
                          Delivery Pricing
                        </span>
                        <p className="text-foreground mt-0.5 font-medium">
                          {store.delivery_free
                            ? 'Free Delivery'
                            : Array.isArray(store.delivery_bands) && store.delivery_bands.length > 0
                              ? store.delivery_bands
                                  .map((b) => `≤${b.up_to_km}km: ${formatCurrency(b.fee)}`)
                                  .join(' · ')
                              : 'Not configured'}
                        </p>
                      </div>
                      {store.delivery_policies && (
                        <div className="sm:col-span-2">
                          <span className="text-muted-foreground text-[10px] uppercase">
                            Delivery Policies
                          </span>
                          <p className="text-foreground mt-0.5">{store.delivery_policies}</p>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Store Products Catalog */}
                <div className="bg-card border-border space-y-3 rounded-2xl border p-5">
                  <h3 className="text-foreground flex items-center gap-2 text-sm font-semibold">
                    <Package className="h-4 w-4" />
                    Store Products ({detail.stats?.productCount ?? detail.products.length})
                  </h3>
                  {detail.products.length === 0 ? (
                    <p className="text-muted-foreground text-xs">No products listed yet.</p>
                  ) : (
                    <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                      {detail.products.map((p) => (
                        <div
                          key={p.id}
                          className="bg-muted/20 border-border flex items-center justify-between gap-3 rounded-xl border p-3 text-xs"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            {p.image_urls?.[0] ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={p.image_urls[0]}
                                alt={p.title}
                                className="border-border h-11 w-11 shrink-0 rounded-lg border object-cover"
                              />
                            ) : (
                              <div className="bg-muted flex h-11 w-11 shrink-0 items-center justify-center rounded-lg">
                                <Package className="text-muted-foreground h-4 w-4" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <p className="text-foreground truncate font-semibold">{p.title}</p>
                              <p className="text-muted-foreground text-[10px]">
                                {p.category} • Stock: {p.quantity_available} • Views:{' '}
                                {p.views_count}
                              </p>
                            </div>
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-1">
                            <span className="text-foreground font-mono font-bold">
                              {formatCurrency(p.price)}
                            </span>
                            <Badge
                              variant={
                                p.status === 'active' || p.status === 'published'
                                  ? 'success'
                                  : p.status === 'rejected'
                                    ? 'danger'
                                    : 'default'
                              }
                            >
                              {p.status}
                            </Badge>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Recent Seller Orders Received */}
                <div className="bg-card border-border space-y-3 rounded-2xl border p-5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-foreground flex items-center gap-2 text-sm font-semibold">
                      <ShoppingBag className="h-4 w-4" />
                      Recent Seller Orders ({detail.stats?.totalOrders ?? 0})
                    </h3>
                    <span className="text-muted-foreground font-mono text-xs">
                      Gross Sales:{' '}
                      <strong className="text-foreground">
                        {formatCurrency(detail.stats?.totalSales ?? 0)}
                      </strong>
                    </span>
                  </div>
                  {!detail.stats || detail.stats.recentOrders.length === 0 ? (
                    <p className="text-muted-foreground text-xs">No seller orders yet.</p>
                  ) : (
                    <div className="space-y-2">
                      {detail.stats.recentOrders.map((o, idx) => (
                        <div
                          key={`${o.id}-${idx}`}
                          className="bg-muted/20 border-border flex flex-col justify-between gap-2 rounded-xl border p-3 text-xs sm:flex-row sm:items-center"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            {o.thumbnail ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={o.thumbnail}
                                alt={o.product}
                                className="border-border h-10 w-10 shrink-0 rounded-lg border object-cover"
                              />
                            ) : (
                              <div className="bg-muted flex h-10 w-10 shrink-0 items-center justify-center rounded-lg">
                                <Package className="text-muted-foreground h-4 w-4" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <p className="text-foreground truncate font-semibold">
                                #{shortId(o.id)} — {o.quantity ? `${o.quantity}x ` : ''}
                                {o.product}
                              </p>
                              <div className="text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                                <span className="inline-flex items-center gap-1">
                                  <AvatarThumb
                                    src={o.buyer_avatar_url}
                                    name={o.buyer_name}
                                    size="sm"
                                  />
                                  {o.buyer_id ? (
                                    <Link
                                      href={`/users/${o.buyer_id}`}
                                      className="text-brand font-medium hover:underline"
                                    >
                                      {o.buyer_name}
                                    </Link>
                                  ) : (
                                    <span>{o.buyer_name || 'Guest Buyer'}</span>
                                  )}
                                </span>
                                <span>• {dateTime(o.date)}</span>
                                {o.delivery_method && <span>• {o.delivery_method}</span>}
                              </div>
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-2 self-end sm:self-center">
                            <span className="text-foreground font-mono font-bold">
                              {formatCurrency(o.amount)}
                            </span>
                            <Badge variant="default">{o.status}</Badge>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Reviews Received & Seller Trust / Reports */}
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                  {/* Customer Reviews Received */}
                  <div className="bg-card border-border space-y-3 rounded-2xl border p-5">
                    <h3 className="text-foreground flex items-center gap-2 text-sm font-semibold">
                      <Star className="h-4 w-4 text-amber-500" />
                      Customer Reviews Received ({detail.reviewsReceived?.length ?? 0})
                    </h3>
                    {!detail.reviewsReceived || detail.reviewsReceived.length === 0 ? (
                      <p className="text-muted-foreground text-xs">No store reviews yet.</p>
                    ) : (
                      <div className="space-y-2.5">
                        {detail.reviewsReceived.map((r) => (
                          <div
                            key={r.id}
                            className="bg-muted/20 border-border space-y-1.5 rounded-xl border p-3 text-xs"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <AvatarThumb
                                  src={r.buyer_avatar_url}
                                  name={r.buyer_name}
                                  size="sm"
                                />
                                {r.buyer_id ? (
                                  <Link
                                    href={`/users/${r.buyer_id}`}
                                    className="text-brand font-semibold hover:underline"
                                  >
                                    {r.buyer_name}
                                  </Link>
                                ) : (
                                  <span className="text-foreground font-semibold">
                                    {r.buyer_name}
                                  </span>
                                )}
                              </div>
                              <span className="font-semibold text-amber-500">
                                {'★'.repeat(r.rating)}
                                {'☆'.repeat(Math.max(0, 5 - r.rating))}
                              </span>
                            </div>
                            <p className="text-muted-foreground text-[10px]">
                              {r.product_title} • {dateShort(r.created_at)}
                            </p>
                            {r.body && <p className="text-foreground">{r.body}</p>}
                            {r.seller_reply && (
                              <p className="text-muted-foreground border-border border-l-2 pl-2 text-[11px]">
                                Seller reply: {r.seller_reply}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Reports & Disputes Against Seller */}
                  <div className="space-y-6">
                    <div className="bg-card border-border space-y-3 rounded-2xl border p-5">
                      <h3 className="flex items-center gap-2 text-sm font-semibold text-rose-500">
                        <Flag className="h-4 w-4" />
                        Reports Against Store ({detail.reportsReceived.length})
                      </h3>
                      {detail.reportsReceived.length === 0 ? (
                        <p className="text-muted-foreground text-xs">
                          No reports filed against this seller.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {detail.reportsReceived.map((r) => (
                            <div
                              key={r.id}
                              className="flex items-center justify-between gap-2 rounded-xl border border-rose-500/20 bg-rose-500/5 px-3 py-2 text-xs"
                            >
                              <div>
                                <p className="text-foreground font-medium">
                                  {r.target_type} • {r.reason}
                                </p>
                                <p className="text-muted-foreground text-[10px]">
                                  {dateTime(r.created_at)}
                                  {r.resolution_action ? ` • Action: ${r.resolution_action}` : ''}
                                </p>
                              </div>
                              <Badge variant={r.status === 'OPEN' ? 'danger' : 'default'}>
                                {r.status}
                              </Badge>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="bg-card border-border space-y-3 rounded-2xl border p-5">
                      <h3 className="text-foreground flex items-center gap-2 text-sm font-semibold">
                        <RotateCcw className="h-4 w-4" />
                        Disputes / Returns on Store Orders ({detail.sellerReturns?.length ?? 0})
                      </h3>
                      {!detail.sellerReturns || detail.sellerReturns.length === 0 ? (
                        <p className="text-muted-foreground text-xs">
                          No disputes or return claims on this store&apos;s orders.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {detail.sellerReturns.map((ret) => (
                            <div
                              key={ret.id}
                              className="bg-muted/20 border-border space-y-1 rounded-xl border p-3 text-xs"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-foreground font-semibold">
                                  Order #{shortId(ret.order_id)} • {ret.reason}
                                </span>
                                <Badge variant="warning">{ret.status}</Badge>
                              </div>
                              <p className="text-muted-foreground text-[11px]">{ret.description}</p>
                              <div className="text-muted-foreground flex items-center justify-between text-[10px]">
                                <span>
                                  Buyer:{' '}
                                  {ret.buyer_id ? (
                                    <Link
                                      href={`/users/${ret.buyer_id}`}
                                      className="text-brand hover:underline"
                                    >
                                      {ret.buyer_name}
                                    </Link>
                                  ) : (
                                    ret.buyer_name
                                  )}
                                </span>
                                <span>{dateShort(ret.created_at)}</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Edit Storefront Details Form */}
                <form
                  onSubmit={handleSaveStore}
                  className="bg-card border-border space-y-4 rounded-2xl border p-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-foreground text-sm font-semibold">
                      Edit Storefront Details
                    </h3>
                    <label className="text-foreground inline-flex items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={editStore.onboarding_completed}
                        onChange={(e) =>
                          setEditStore((s) => ({ ...s, onboarding_completed: e.target.checked }))
                        }
                      />
                      Onboarding Completed
                    </label>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    <div>
                      <label className="text-muted-foreground mb-1 block text-[10px] uppercase">
                        Store Name
                      </label>
                      <Input
                        value={editStore.store_name}
                        onChange={(e) =>
                          setEditStore((s) => ({ ...s, store_name: e.target.value }))
                        }
                        className="h-9 text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-muted-foreground mb-1 block text-[10px] uppercase">
                        Store Handle (@slug)
                      </label>
                      <Input
                        value={editStore.store_link}
                        onChange={(e) =>
                          setEditStore((s) => ({ ...s, store_link: e.target.value }))
                        }
                        className="h-9 text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-muted-foreground mb-1 block text-[10px] uppercase">
                        WhatsApp Number
                      </label>
                      <Input
                        value={editStore.whatsapp_number}
                        onChange={(e) =>
                          setEditStore((s) => ({ ...s, whatsapp_number: e.target.value }))
                        }
                        className="h-9 text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-muted-foreground mb-1 block text-[10px] uppercase">
                        Location / Address
                      </label>
                      <Input
                        value={editStore.location}
                        onChange={(e) => setEditStore((s) => ({ ...s, location: e.target.value }))}
                        className="h-9 text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-muted-foreground mb-1 block text-[10px] uppercase">
                        Area / Landmark
                      </label>
                      <Input
                        value={editStore.area}
                        onChange={(e) => setEditStore((s) => ({ ...s, area: e.target.value }))}
                        className="h-9 text-xs"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-muted-foreground mb-1 block text-[10px] uppercase">
                      Store Bio
                    </label>
                    <textarea
                      rows={2}
                      value={editStore.bio}
                      onChange={(e) => setEditStore((s) => ({ ...s, bio: e.target.value }))}
                      className="bg-background border-border text-foreground w-full resize-none rounded-xl border p-2.5 text-xs focus:outline-none"
                    />
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <Input
                      value={editStore.reason}
                      onChange={(e) => setEditStore((s) => ({ ...s, reason: e.target.value }))}
                      placeholder="Audit reason for store edit…"
                      className="h-9 flex-1 text-xs"
                    />
                    <Button
                      type="submit"
                      size="sm"
                      disabled={actionLoading}
                      className="h-9 gap-1.5 text-xs"
                    >
                      <Save className="h-3.5 w-3.5" />
                      Save Store
                    </Button>
                  </div>
                </form>
              </div>
            )}

            {/* ══════════════════════════════════════════════════════════════════
                TAB 4: PAYOUTS & LEDGER (SELLER FINANCIALS)
            ══════════════════════════════════════════════════════════════════ */}
            {tab === 'finance' && store && (
              <div className="space-y-6">
                {/* Settlement Destination & Subaccount */}
                <div className="bg-card border-border flex flex-wrap items-center justify-between gap-4 rounded-2xl border p-5">
                  <div className="space-y-1.5 text-xs">
                    <h2 className="text-foreground flex items-center gap-2 text-sm font-semibold">
                      <CreditCard className="h-4 w-4" />
                      Settlement Destination &amp; Paystack Subaccount
                    </h2>
                    <p className="text-muted-foreground">
                      Bank / MoMo:{' '}
                      <strong className="text-foreground">
                        {store.bank_name || 'Not set'}
                        {store.bank_code ? ` (${store.bank_code})` : ''}
                      </strong>{' '}
                      • Account:{' '}
                      <strong className="text-foreground font-mono">
                        {store.account_number || '—'}
                      </strong>
                    </p>
                    <p className="text-muted-foreground">
                      Paystack Subaccount:{' '}
                      <strong className="text-foreground font-mono">
                        {store.paystack_subaccount_code || 'Not provisioned'}
                      </strong>{' '}
                      • Payment Timing:{' '}
                      <strong className="text-foreground">{store.payment_timing || 'BOTH'}</strong>
                    </p>
                    {store.accepted_payment_methods &&
                      store.accepted_payment_methods.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {store.accepted_payment_methods.map((m) => (
                            <Badge key={m} variant="outline">
                              {m}
                            </Badge>
                          ))}
                        </div>
                      )}
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={actionLoading || !store.account_number}
                    onClick={() =>
                      void runAction(() => VendlyUserService.retryStoreSubaccount(u.id))
                    }
                    className="h-9 gap-1.5 text-xs"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    {store.paystack_subaccount_code ? 'Sync Subaccount' : 'Provision Subaccount'}
                  </Button>
                </div>

                {/* Payouts History & Ledger Entries */}
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                  <div className="bg-card border-border space-y-3 rounded-2xl border p-5">
                    <h3 className="text-foreground flex items-center gap-2 text-sm font-semibold">
                      <Wallet className="h-4 w-4" />
                      Payout History ({detail.payouts?.length ?? 0})
                    </h3>
                    {!detail.payouts || detail.payouts.length === 0 ? (
                      <p className="text-muted-foreground text-xs">No payouts recorded yet.</p>
                    ) : (
                      <div className="space-y-2">
                        {detail.payouts.map((p) => (
                          <div
                            key={p.id}
                            className="bg-muted/20 border-border flex items-start justify-between gap-2 rounded-xl border p-3 text-xs"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <p className="text-foreground truncate font-mono text-[11px] font-semibold">
                                {p.reference}
                              </p>
                              <p className="text-muted-foreground text-[10px]">
                                {p.mode} • {p.provider} • {dateTime(p.created_at)}
                              </p>
                              {p.failure_reason && (
                                <p className="text-[10px] text-rose-500">{p.failure_reason}</p>
                              )}
                            </div>
                            <div className="flex shrink-0 flex-col items-end gap-1">
                              <span className="text-foreground font-mono font-bold">
                                {formatCurrency(p.amount)}
                              </span>
                              <Badge
                                variant={
                                  p.status === 'COMPLETED' || p.status === 'SUCCESS'
                                    ? 'success'
                                    : p.status === 'FAILED'
                                      ? 'danger'
                                      : 'warning'
                                }
                              >
                                {p.status}
                              </Badge>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="bg-card border-border space-y-3 rounded-2xl border p-5">
                    <h3 className="text-foreground flex items-center gap-2 text-sm font-semibold">
                      <Clock className="h-4 w-4" />
                      Payment Ledger Entries ({detail.ledgerEntries?.length ?? 0})
                    </h3>
                    {!detail.ledgerEntries || detail.ledgerEntries.length === 0 ? (
                      <p className="text-muted-foreground text-xs">No ledger entries yet.</p>
                    ) : (
                      <div className="space-y-2">
                        {detail.ledgerEntries.map((l) => (
                          <div
                            key={l.id}
                            className="bg-muted/20 border-border flex items-start justify-between gap-2 rounded-xl border p-3 text-xs"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <p className="text-foreground font-medium">
                                {l.source_type} • {l.type}
                              </p>
                              {l.description && (
                                <p className="text-muted-foreground text-[11px]">{l.description}</p>
                              )}
                              <p className="text-muted-foreground font-mono text-[10px]">
                                {l.reference} • {dateTime(l.created_at)}
                              </p>
                            </div>
                            <span
                              className={`shrink-0 font-mono font-bold ${
                                l.type === 'CREDIT' ? 'text-emerald-500' : 'text-rose-500'
                              }`}
                            >
                              {l.type === 'CREDIT' ? '+' : '-'}
                              {formatCurrency(l.amount)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* ══════════════════════════════════════════════════════════════════
                TAB 5: RESTRICTED SUPER-ADMIN CONTROLS
            ══════════════════════════════════════════════════════════════════ */}
            {tab === 'controls' && (
              <div className="max-w-3xl space-y-4 text-xs">
                {/* Role Management */}
                <div className="bg-card border-border flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4">
                  <div>
                    <p className="text-foreground text-sm font-semibold">Permission Role</p>
                    <p className="text-muted-foreground text-xs">
                      Promote to Seller/Admin or demote. Last active Admin is protected.
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {(['USER', 'SELLER', 'ADMIN'] as UserRole[]).map((r) => (
                      <Button
                        key={r}
                        size="sm"
                        variant={u.role === r ? 'primary' : 'outline'}
                        disabled={actionLoading || u.role === r || isSelf}
                        onClick={() => void handleRoleChange(r)}
                        className="h-8 px-3 text-xs"
                      >
                        {r}
                      </Button>
                    ))}
                  </div>
                </div>

                {/* Verification Override */}
                <div className="bg-card border-border flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4">
                  <div>
                    <p className="text-foreground text-sm font-semibold">Verification Status</p>
                    <p className="text-muted-foreground text-xs">
                      Directly grant or revoke the Verified badge.
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={actionLoading}
                    onClick={() => void handleToggleVerify()}
                    className="h-8 gap-1.5 text-xs"
                  >
                    {u.is_verified ? (
                      <>
                        <ShieldOff className="h-3.5 w-3.5 text-amber-500" />
                        Revoke Verification
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
                        Mark Verified
                      </>
                    )}
                  </Button>
                </div>

                {/* Suspension Control */}
                <div className="bg-card border-border space-y-3 rounded-2xl border p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-foreground text-sm font-semibold">
                        {u.is_suspended ? 'Lift Suspension' : 'Suspend Account'}
                      </p>
                      <p className="text-muted-foreground text-xs">
                        Immediately blocks login and hides storefront/products from buyers.
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant={u.is_suspended ? 'primary' : 'outline'}
                      disabled={actionLoading || isSelf}
                      onClick={() => void handleToggleSuspension()}
                      className={`h-8 gap-1.5 text-xs ${
                        !u.is_suspended
                          ? 'border-rose-500/30 text-rose-500 hover:bg-rose-500/10'
                          : ''
                      }`}
                    >
                      <Ban className="h-3.5 w-3.5" />
                      {u.is_suspended ? 'Reinstate Account' : 'Suspend Account'}
                    </Button>
                  </div>
                  {!u.is_suspended && !isSelf && (
                    <Input
                      value={suspendReason}
                      onChange={(e) => setSuspendReason(e.target.value)}
                      placeholder="Reason for suspension (sent in email & audit log)…"
                      className="h-9 text-xs"
                    />
                  )}
                </div>

                {/* Warnings Control */}
                <div className="bg-card border-border space-y-3 rounded-2xl border p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-foreground text-sm font-semibold">
                        Warnings ({u.warnings})
                      </p>
                      <p className="text-muted-foreground text-xs">
                        Issue an official warning notification or clear existing strikes.
                      </p>
                    </div>
                    {u.warnings > 0 && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={actionLoading}
                        onClick={() => void handleResetWarnings()}
                        className="h-8 gap-1 text-xs"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Clear Warnings
                      </Button>
                    )}
                  </div>
                  {!isSelf && (
                    <div className="flex gap-2">
                      <Input
                        value={warnReason}
                        onChange={(e) => setWarnReason(e.target.value)}
                        placeholder="Enter official warning message…"
                        className="h-9 flex-1 text-xs"
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={actionLoading || warnReason.trim().length < 2}
                        onClick={() => void handleWarn()}
                        className="h-9 border-amber-500/30 text-xs text-amber-500 hover:bg-amber-500/10"
                      >
                        <AlertTriangle className="mr-1 h-3.5 w-3.5" />
                        Warn
                      </Button>
                    </div>
                  )}
                </div>

                {/* Pro Membership Control */}
                <div className="bg-card border-border flex flex-wrap items-center justify-between gap-2 rounded-2xl border p-4">
                  <div>
                    <p className="text-foreground text-sm font-semibold">Pro Subscription</p>
                    <p className="text-muted-foreground text-xs">
                      {u.is_pro
                        ? `Active Pro${u.pro_expires_at ? ` until ${dateShort(u.pro_expires_at)}` : ''}`
                        : 'Standard Free Plan'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={actionLoading}
                      onClick={() =>
                        void runAction(
                          () =>
                            VendlyUserService.setProStatus(u.id, {
                              is_pro: true,
                              duration_days: 30,
                            }),
                          'Granted 30 days of Pro',
                        )
                      }
                      className="h-8 text-xs"
                    >
                      <Sparkles className="text-brand mr-1 h-3 w-3" />
                      +30d Pro
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={actionLoading}
                      onClick={() =>
                        void runAction(
                          () =>
                            VendlyUserService.setProStatus(u.id, {
                              is_pro: true,
                              duration_days: 90,
                            }),
                          'Granted 90 days of Pro',
                        )
                      }
                      className="h-8 text-xs"
                    >
                      +90d Pro
                    </Button>
                    {u.is_pro && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={actionLoading}
                        onClick={() =>
                          void runAction(
                            () => VendlyUserService.setProStatus(u.id, { is_pro: false }),
                            'Pro status revoked',
                          )
                        }
                        className="h-8 text-xs text-rose-500 hover:bg-rose-500/10"
                      >
                        Revoke
                      </Button>
                    )}
                  </div>
                </div>

                {/* Account Lifecycle Overrides */}
                {(u.disabled_at || u.deletion_scheduled_for) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4">
                    <div>
                      <p className="text-foreground text-sm font-semibold">
                        Account Lifecycle Override
                      </p>
                      <p className="text-muted-foreground text-xs">
                        {u.deletion_scheduled_for
                          ? `Scheduled for permanent deletion on ${dateTime(u.deletion_scheduled_for)}`
                          : `Self-disabled on ${dateTime(u.disabled_at!)}`}
                      </p>
                    </div>
                    {u.deletion_scheduled_for ? (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={actionLoading}
                        onClick={() => void runAction(() => VendlyUserService.cancelDeletion(u.id))}
                        className="h-8 text-xs text-emerald-600"
                      >
                        <CheckCircle2 className="mr-1 h-3.5 w-3.5" />
                        Cancel Deletion
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={actionLoading}
                        onClick={() => void runAction(() => VendlyUserService.reactivateUser(u.id))}
                        className="h-8 text-xs text-emerald-600"
                      >
                        <CheckCircle2 className="mr-1 h-3.5 w-3.5" />
                        Reactivate Account
                      </Button>
                    )}
                  </div>
                )}

                {/* Security Actions */}
                <div className="bg-card border-border flex flex-wrap items-center justify-between gap-2 rounded-2xl border p-4">
                  <div>
                    <p className="text-foreground text-sm font-semibold">
                      Account Security &amp; Recovery
                    </p>
                    <p className="text-muted-foreground text-xs">
                      Reset locked 2FA or dispatch a password reset link to {u.email}.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={actionLoading}
                      onClick={() =>
                        void runAction(() => VendlyUserService.sendPasswordReset(u.id))
                      }
                      className="h-8 gap-1 text-xs"
                    >
                      <Mail className="h-3.5 w-3.5" />
                      Send Password Reset
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={actionLoading || !u.totp_enabled}
                      onClick={() => void runAction(() => VendlyUserService.forceDisable2fa(u.id))}
                      className="h-8 gap-1 text-xs"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      Disable 2FA
                    </Button>
                  </div>
                </div>

                {/* Direct In-App Notification */}
                <form
                  onSubmit={handleSendNotification}
                  className="bg-card border-border space-y-2.5 rounded-2xl border p-4"
                >
                  <p className="text-foreground text-sm font-semibold">Send Direct In-App Notice</p>
                  <Input
                    value={notifyTitle}
                    onChange={(e) => setNotifyTitle(e.target.value)}
                    placeholder="Notice title (e.g. Action required on your store)…"
                    className="h-9 text-xs"
                  />
                  <div className="flex gap-2">
                    <Input
                      value={notifyBody}
                      onChange={(e) => setNotifyBody(e.target.value)}
                      placeholder="Write message to deliver directly to this user's notifications…"
                      className="h-9 flex-1 text-xs"
                    />
                    <Button
                      type="submit"
                      size="sm"
                      disabled={actionLoading}
                      className="h-9 gap-1 text-xs"
                    >
                      <Send className="h-3.5 w-3.5" />
                      Send
                    </Button>
                  </div>
                </form>

                {/* Danger Zone */}
                {!isSelf && (
                  <div className="space-y-3 rounded-2xl border border-rose-500/30 bg-rose-500/5 p-5">
                    <div>
                      <p className="text-sm font-semibold text-rose-600 dark:text-rose-400">
                        Danger Zone — Permanent Account &amp; Products Deletion
                      </p>
                      <p className="text-muted-foreground mt-0.5 text-xs">
                        Hard-deletes all seller products and Cloudinary media, retires store link,
                        snapshots order history, and permanently deletes/anonymizes this account.
                        Type <strong className="text-foreground font-mono">DELETE</strong> or the
                        user&apos;s email to unlock.
                      </p>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <Input
                        value={deleteConfirmText}
                        onChange={(e) => setDeleteConfirmText(e.target.value)}
                        placeholder="Type DELETE or exact email"
                        className="h-9 text-xs"
                      />
                      <Input
                        value={deleteReason}
                        onChange={(e) => setDeleteReason(e.target.value)}
                        placeholder="Audit reason (optional)"
                        className="h-9 text-xs"
                      />
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={
                        actionLoading ||
                        (deleteConfirmText.trim().toUpperCase() !== 'DELETE' &&
                          deleteConfirmText.trim().toLowerCase() !== (u.email || '').toLowerCase())
                      }
                      onClick={() => void handlePermanentDelete()}
                      className="h-9 gap-1.5 border-rose-600 bg-rose-600 text-xs text-white hover:bg-rose-700"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Execute Permanent Deletion
                    </Button>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </AdminShell>
  );
}
