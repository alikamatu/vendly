'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { Archive, Bell, Bookmark, ExternalLink, Send, CheckCircle2, Trash2 } from 'lucide-react';
import { AdminShell } from '@/components/layout/AdminShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Modal } from '@/components/ui/modal';
import { Spinner } from '@/components/ui/spinner';
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  TableEmpty,
} from '@/components/ui/table';
import { dateTime } from '@/lib/format';
import { VendlyNotificationService } from '@/services/notification.service';
import type { AdminNotification, BroadcastInput } from '@/types/operations';
import { useToast } from '@/contexts/ToastContext';
import { useConfirm } from '@/contexts/ConfirmContext';

type Folder = 'inbox' | 'saved' | 'archived';

function relatedAdminPath(link: string | null | undefined): string | null {
  if (!link) return null;
  const path = link.split('?')[0];
  if (path.startsWith('/reports')) return link;
  if (path.startsWith('/orders') || path.startsWith('/dashboard/orders')) return '/orders';
  if (path.startsWith('/products') || path.startsWith('/dashboard/products')) return '/products';
  if (path.startsWith('/payments') || path.startsWith('/dashboard/transactions'))
    return '/payments';
  if (path.startsWith('/returns')) return '/returns';
  if (path.startsWith('/reviews')) return '/reviews';
  if (path.startsWith('/users') || path.startsWith('/account')) return '/users';
  if (path.startsWith('/verifications')) return '/verifications';
  return null;
}

export default function NotificationsPage() {
  const router = useRouter();
  const [folder, setFolder] = useState<Folder>('inbox');
  const [notifications, setNotifications] = useState<AdminNotification[]>([]);
  const [selected, setSelected] = useState<AdminNotification | null>(null);
  const [loading, setLoading] = useState(true);
  const [actingId, setActingId] = useState<string | null>(null);
  const [broadcastOpen, setBroadcastOpen] = useState(false);
  const [broadcastLoading, setBroadcastLoading] = useState(false);
  const [broadcastForm, setBroadcastForm] = useState<BroadcastInput>({
    title: '',
    body: '',
    role: undefined,
  });

  const { success, error: toastError } = useToast();
  const { confirm } = useConfirm();

  const fetchNotifications = useCallback(async () => {
    setLoading(true);
    try {
      const res = await VendlyNotificationService.list({ limit: 50, view: folder });
      setNotifications(res.data || []);
    } catch (err) {
      setNotifications([]);
      toastError(err instanceof Error ? err.message : 'Could not load notifications');
    } finally {
      setLoading(false);
    }
  }, [folder, toastError]);

  useEffect(() => {
    void fetchNotifications();
  }, [fetchNotifications]);

  const handleBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!broadcastForm.title || !broadcastForm.body) {
      toastError('Title and message are required');
      return;
    }

    setBroadcastLoading(true);
    try {
      const res = await VendlyNotificationService.broadcast(broadcastForm);
      success(`Broadcast delivered to ${res.count || 'all targeted'} users`);
      setBroadcastOpen(false);
      setBroadcastForm({ title: '', body: '', role: undefined });
      await fetchNotifications();
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Broadcast failed');
    } finally {
      setBroadcastLoading(false);
    }
  };

  const openNotification = async (notification: AdminNotification) => {
    setSelected(notification);
    if (notification.is_read) return;
    setNotifications((prev) =>
      prev.map((row) => (row.id === notification.id ? { ...row, is_read: true } : row)),
    );
    setSelected({ ...notification, is_read: true });
    try {
      await VendlyNotificationService.update(notification.id, { is_read: true });
    } catch {
      await fetchNotifications();
    }
  };

  const patchNotification = async (
    notification: AdminNotification,
    input: { archived?: boolean; saved?: boolean },
    message: string,
  ) => {
    setActingId(notification.id);
    try {
      const updated = await VendlyNotificationService.update(notification.id, input);
      success(message);
      const leavesFolder =
        (folder === 'inbox' && input.archived) ||
        (folder === 'archived' && input.archived === false) ||
        (folder === 'saved' && input.saved === false);
      setNotifications((prev) =>
        leavesFolder
          ? prev.filter((row) => row.id !== notification.id)
          : prev.map((row) => (row.id === notification.id ? { ...row, ...updated } : row)),
      );
      setSelected((current) =>
        current?.id === notification.id
          ? leavesFolder
            ? null
            : { ...current, ...updated }
          : current,
      );
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setActingId(null);
    }
  };

  const handleDelete = async (notification: AdminNotification) => {
    const ok = await confirm({
      title: 'Delete notification',
      description: `Delete “${notification.title}”? The recipient will no longer see it.`,
      confirmText: 'Delete',
      variant: 'destructive',
    });
    if (!ok) return;
    setActingId(notification.id);
    try {
      await VendlyNotificationService.remove(notification.id);
      setNotifications((prev) => prev.filter((row) => row.id !== notification.id));
      setSelected((current) => (current?.id === notification.id ? null : current));
      success('Notification deleted');
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Could not delete notification');
    } finally {
      setActingId(null);
    }
  };

  const handleOpenRelated = (notification: AdminNotification) => {
    const href = relatedAdminPath(notification.link);
    if (!href) {
      toastError('This notification has no admin page to open');
      return;
    }
    setSelected(null);
    router.push(href);
  };

  const handleMarkAllRead = async () => {
    try {
      await VendlyNotificationService.markAllRead();
      success('All notifications marked as read');
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Action failed');
    }
  };

  return (
    <AdminShell>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-foreground text-xl font-bold tracking-tight sm:text-2xl">
              Notifications & Broadcasts
            </h2>
            <p className="text-muted-foreground mt-0.5 text-xs sm:text-sm">
              Review operational alerts and send platform announcements across the marketplace.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {(['inbox', 'saved', 'archived'] as Folder[]).map((item) => (
              <Button
                key={item}
                variant={folder === item ? 'secondary' : 'ghost'}
                size="sm"
                onClick={() => setFolder(item)}
                className="text-xs capitalize"
              >
                {item}
              </Button>
            ))}
            <Button variant="outline" size="sm" onClick={handleMarkAllRead} className="text-xs">
              <CheckCircle2 className="mr-1 h-3.5 w-3.5" />
              Mark All Read
            </Button>
            <Button
              size="sm"
              onClick={() => setBroadcastOpen(true)}
              className="bg-brand hover:bg-brand-hover text-xs text-white"
            >
              <Send className="mr-1 h-3.5 w-3.5" />
              Compose Broadcast
            </Button>
          </div>
        </div>

        {/* Table */}
        {loading ? (
          <div className="flex flex-col items-center justify-center gap-2 py-20">
            <Spinner size="lg" className="text-brand" />
            <p className="text-muted-foreground text-xs">Loading notifications...</p>
          </div>
        ) : notifications.length === 0 ? (
          <TableEmpty
            icon={Bell}
            title="No notifications"
            description={
              folder === 'saved'
                ? 'Saved notifications stay here until you remove the bookmark.'
                : folder === 'archived'
                  ? 'Archived notifications are kept out of the inbox.'
                  : 'You have no alerts or broadcast records in history.'
            }
          />
        ) : (
          <Table>
            <TableHeader>
              <tr>
                <TableHead>Type</TableHead>
                <TableHead>Title</TableHead>
                <TableHead>Message Body</TableHead>
                <TableHead>Recipient</TableHead>
                <TableHead>Read Status</TableHead>
                <TableHead className="text-right">Sent</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </tr>
            </TableHeader>
            <TableBody>
              {notifications.map((n) => (
                <TableRow
                  key={n.id}
                  className="cursor-pointer"
                  onClick={() => void openNotification(n)}
                >
                  <TableCell>
                    <Badge variant="outline">{n.type}</Badge>
                  </TableCell>
                  <TableCell className="text-foreground text-xs font-semibold">{n.title}</TableCell>
                  <TableCell className="text-muted-foreground max-w-[300px] truncate text-xs">
                    {n.body}
                  </TableCell>
                  <TableCell className="text-foreground text-xs">
                    {n.user?.full_name || n.user?.email || 'System Broadcast'}
                  </TableCell>
                  <TableCell>
                    {n.is_read ? (
                      <span className="text-muted-foreground text-[11px]">Read</span>
                    ) : (
                      <Badge variant="brand" dot>
                        Unread
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-muted-foreground text-right text-xs">
                    {dateTime(n.created_at)}
                  </TableCell>
                  <TableCell className="text-right">
                    <div
                      className="flex justify-end gap-1"
                      onClick={(event) => event.stopPropagation()}
                    >
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={actingId === n.id}
                        title={n.saved_at ? 'Remove saved' : 'Save'}
                        aria-label={n.saved_at ? 'Remove saved' : 'Save notification'}
                        onClick={() =>
                          void patchNotification(
                            n,
                            { saved: !n.saved_at },
                            n.saved_at ? 'Removed from saved' : 'Notification saved',
                          )
                        }
                      >
                        <Bookmark className={`h-3.5 w-3.5 ${n.saved_at ? 'fill-current' : ''}`} />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={actingId === n.id}
                        title={n.archived_at ? 'Restore' : 'Archive'}
                        aria-label={n.archived_at ? 'Restore notification' : 'Archive notification'}
                        onClick={() =>
                          void patchNotification(
                            n,
                            { archived: !n.archived_at },
                            n.archived_at ? 'Notification restored' : 'Notification archived',
                          )
                        }
                      >
                        <Archive className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={actingId === n.id}
                        title="Delete"
                        aria-label="Delete notification"
                        onClick={() => void handleDelete(n)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}

        <Modal
          isOpen={!!selected}
          onClose={() => setSelected(null)}
          title={selected?.title || 'Notification'}
          description={selected ? dateTime(selected.created_at) : undefined}
          maxWidth="md"
        >
          {selected && (
            <div className="space-y-4 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline">{selected.type}</Badge>
                <span className="text-muted-foreground">
                  {selected.user?.full_name || selected.user?.email || 'System broadcast'}
                </span>
              </div>
              <p className="text-foreground whitespace-pre-wrap text-sm leading-relaxed">
                {selected.body}
              </p>
              <div className="border-border flex flex-wrap justify-end gap-2 border-t pt-3">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={actingId === selected.id}
                  onClick={() =>
                    void patchNotification(
                      selected,
                      { saved: !selected.saved_at },
                      selected.saved_at ? 'Removed from saved' : 'Notification saved',
                    )
                  }
                >
                  <Bookmark
                    className={`mr-1 h-3.5 w-3.5 ${selected.saved_at ? 'fill-current' : ''}`}
                  />
                  {selected.saved_at ? 'Unsave' : 'Save'}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={actingId === selected.id}
                  onClick={() =>
                    void patchNotification(
                      selected,
                      { archived: !selected.archived_at },
                      selected.archived_at ? 'Notification restored' : 'Notification archived',
                    )
                  }
                >
                  <Archive className="mr-1 h-3.5 w-3.5" />
                  {selected.archived_at ? 'Restore' : 'Archive'}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={actingId === selected.id}
                  onClick={() => void handleDelete(selected)}
                >
                  <Trash2 className="mr-1 h-3.5 w-3.5" />
                  Delete
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={!relatedAdminPath(selected.link)}
                  onClick={() => handleOpenRelated(selected)}
                  className="bg-brand hover:bg-brand-hover text-white"
                >
                  <ExternalLink className="mr-1 h-3.5 w-3.5" />
                  Open
                </Button>
              </div>
            </div>
          )}
        </Modal>

        {/* Broadcast Composer Modal */}
        <Modal
          isOpen={broadcastOpen}
          onClose={() => setBroadcastOpen(false)}
          title="Compose Platform Announcement"
          description="Send real-time in-app alerts and notifications to users."
          maxWidth="md"
        >
          <form onSubmit={handleBroadcast} className="space-y-4 text-xs">
            <div className="space-y-1.5">
              <label className="text-foreground font-medium">Target Audience</label>
              <select
                value={broadcastForm.role || ''}
                onChange={(e) =>
                  setBroadcastForm((prev) => ({
                    ...prev,
                    role: (e.target.value as any) || undefined,
                  }))
                }
                className="border-border bg-card text-foreground focus:ring-brand h-9 w-full rounded-lg border px-3 text-xs focus:outline-none focus:ring-1"
              >
                <option value="">All Platform Members</option>
                <option value="SELLER">Verified Merchants Only</option>
                <option value="USER">Buyers Only</option>
                <option value="ADMIN">Administrative Staff Only</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-foreground font-medium">Announcement Title</label>
              <Input
                placeholder="e.g. Scheduled System Maintenance / Black Friday Seller Boost"
                value={broadcastForm.title}
                onChange={(e) => setBroadcastForm((prev) => ({ ...prev, title: e.target.value }))}
                className="text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-foreground font-medium">Message Content</label>
              <textarea
                rows={4}
                placeholder="Enter detailed broadcast announcement..."
                value={broadcastForm.body}
                onChange={(e) => setBroadcastForm((prev) => ({ ...prev, body: e.target.value }))}
                className="border-border bg-card text-foreground focus:ring-brand w-full rounded-lg border p-3 text-xs leading-relaxed focus:outline-none focus:ring-1"
              />
            </div>

            <div className="border-border flex justify-end gap-2 border-t pt-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setBroadcastOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={broadcastLoading}
                className="bg-brand hover:bg-brand-hover text-white"
              >
                {broadcastLoading ? 'Sending...' : 'Send Broadcast'}
              </Button>
            </div>
          </form>
        </Modal>
      </div>
    </AdminShell>
  );
}
