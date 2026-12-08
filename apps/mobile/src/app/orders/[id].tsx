import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import React, { useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, Text, TextInput, View } from 'react-native';

import { RequireAuth } from '@/components/require-auth';
import { ListSkeleton } from '@/components/skeleton';
import { Badge, Button, EmptyState, ErrorState, useThemeColors } from '@/components/ui';
import { orderApi, reviewApi } from '@/lib/api';
import { formatDate, formatPrice, humanizeStatus, shortOrderId } from '@/lib/format';

function formatEscrowCountdown(iso?: string | null): string {
  if (!iso) return 'within 3 days';
  const diff = new Date(iso).getTime() - Date.now();
  if (Number.isNaN(diff)) return 'within 3 days';
  if (diff <= 0) return 'shortly';
  const totalHours = Math.floor(diff / (1000 * 60 * 60));
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  if (days > 0) return `in ${days}d ${hours}h`;
  const mins = Math.max(1, Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60)));
  return hours > 0 ? `in ${hours}h ${mins}m` : `in ${mins}m`;
}

function statusTone(status: string): 'neutral' | 'accent' | 'success' | 'warning' {
  switch (status) {
    case 'DELIVERED':
    case 'CONFIRMED':
      return 'success';
    case 'PENDING':
    case 'PROCESSING':
    case 'ON THE WAY':
    case 'AVAILABLE FOR PICKUP':
      return 'warning';
    case 'CANCELLED':
    case 'RETURNED':
    case 'REFUNDED':
      return 'accent';
    default:
      return 'neutral';
  }
}

function OrderDetailContent({ orderId }: { orderId: string }) {
  const colors = useThemeColors();
  const qc = useQueryClient();
  const [isRetryingPayment, setIsRetryingPayment] = useState(false);
  const [justConfirmed, setJustConfirmed] = useState(false);
  const [showReportForm, setShowReportForm] = useState(false);
  const [reportReason, setReportReason] = useState<string>('DAMAGED');
  const [reportDescription, setReportDescription] = useState('');
  const [ratings, setRatings] = useState<Record<string, number>>({});
  const [submittedReviews, setSubmittedReviews] = useState<Record<string, boolean>>({});
  const [submittingReviewId, setSubmittingReviewId] = useState<string | null>(null);

  const {
    data: order,
    isPending,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['order', orderId],
    queryFn: () => orderApi.byId(orderId),
    enabled: !!orderId,
  });

  const cancelMutation = useMutation({
    mutationFn: (reason?: string) => orderApi.cancel(orderId, reason),
    onSuccess: () => {
      Alert.alert('Order Cancelled', 'Your order has been cancelled.');
      qc.invalidateQueries({ queryKey: ['order', orderId] });
      qc.invalidateQueries({ queryKey: ['orders'] });
    },
    onError: (err: any) => {
      Alert.alert('Error', err.message || 'Failed to cancel order.');
    },
  });

  const confirmMutation = useMutation({
    mutationFn: () => orderApi.confirmDelivery(orderId),
    onSuccess: () => {
      setJustConfirmed(true);
      setShowReportForm(false);
      Alert.alert('Delivery Confirmed', 'Payment has been released to the seller. Thank you!');
      qc.invalidateQueries({ queryKey: ['order', orderId] });
      qc.invalidateQueries({ queryKey: ['orders'] });
    },
    onError: (err: any) => {
      Alert.alert('Error', err.message || 'Could not confirm delivery.');
    },
  });

  const reportMutation = useMutation({
    mutationFn: () =>
      orderApi.createReturnRequest(orderId, {
        reason: reportReason,
        description:
          reportDescription.trim() || 'Buyer reported an issue with the delivered order.',
      }),
    onSuccess: () => {
      setShowReportForm(false);
      setReportDescription('');
      Alert.alert(
        'Issue Reported',
        'Auto-release has been paused while our team and the seller review your report.',
      );
      qc.invalidateQueries({ queryKey: ['order', orderId] });
      qc.invalidateQueries({ queryKey: ['orders'] });
    },
    onError: (err: any) => {
      Alert.alert('Error', err.message || 'Could not submit report.');
    },
  });

  const handleSubmitQuickReview = async (orderItemId: string) => {
    const rating = ratings[orderItemId] || 0;
    if (rating < 1) {
      Alert.alert('Select Rating', 'Tap a star (1–5) before submitting.');
      return;
    }
    setSubmittingReviewId(orderItemId);
    try {
      await reviewApi.create({ order_item_id: orderItemId, rating });
      setSubmittedReviews((prev) => ({ ...prev, [orderItemId]: true }));
      Alert.alert('Thank you!', 'Your review has been submitted.');
    } catch (err: any) {
      Alert.alert('Review Error', err.message || 'Could not submit review.');
    } finally {
      setSubmittingReviewId(null);
    }
  };

  if (isPending) return <ListSkeleton rows={4} />;
  if (isError) return <ErrorState message={error.message} onRetry={() => refetch()} />;
  if (!order) return <EmptyState icon="alert-circle-outline" title="Order not found" />;

  const seller = order.items?.[0]?.product?.seller;
  const isPaid = order.transaction?.status === 'SUCCESS';
  const isPendingPayment = !isPaid && order.status !== 'CANCELLED';
  const hasOpenReturn = Boolean(
    order.return_request && order.return_request.status?.toUpperCase() !== 'REJECTED',
  );
  const canConfirmDelivery = order.status?.toUpperCase() === 'DELIVERED' && !hasOpenReturn;

  const handleRetryPayment = async () => {
    setIsRetryingPayment(true);
    try {
      const res = await orderApi.retryPayment(order.id);
      if (res.authorization_url) {
        await WebBrowser.openAuthSessionAsync(res.authorization_url, 'verndly://');
        if (res.reference) {
          try {
            await orderApi.verifyPayment(res.reference, order.id);
          } catch {
            // let refetch pick up DB status
          }
        }
        refetch();
      }
    } catch (err: any) {
      Alert.alert('Payment Error', err.message || 'Could not initiate payment retry.');
    } finally {
      setIsRetryingPayment(false);
    }
  };

  const handleCancel = () => {
    Alert.alert('Cancel order?', 'Are you sure you want to cancel this order?', [
      { text: 'Keep order', style: 'cancel' },
      {
        text: 'Cancel order',
        style: 'destructive',
        onPress: () => cancelMutation.mutate('Buyer requested cancellation'),
      },
    ]);
  };

  const handleWhatsAppSeller = () => {
    if (!seller?.whatsapp_number) return;
    const clean = seller.whatsapp_number.replace(/[^\d]/g, '');
    const url = `https://wa.me/${clean}?text=Hi! I have a question regarding order %23${shortOrderId(order.id)}`;
    Linking.openURL(url).catch(() => {
      Alert.alert('Error', 'Unable to open WhatsApp.');
    });
  };

  return (
    <ScrollView
      className="flex-1 bg-white dark:bg-neutral-950"
      contentContainerClassName="p-4 gap-6 pb-20"
    >
      {/* Delivery Confirmation Prompt */}
      {canConfirmDelivery ? (
        <View className="gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4">
          <View className="flex-row items-center justify-between gap-2">
            <View className="flex-row items-center gap-2">
              <Ionicons name="checkmark-circle" size={20} color="#10b981" />
              <Text className="text-base font-bold text-neutral-900 dark:text-neutral-100">
                Did you receive your item?
              </Text>
            </View>
          </View>
          <Text className="text-xs leading-5 text-neutral-700 dark:text-neutral-300">
            Confirming receipt releases payment faster to the seller. If you don&apos;t confirm or
            report an issue, funds auto-release{' '}
            <Text className="font-semibold">
              {formatEscrowCountdown(order.escrow_info?.auto_release_at)}
            </Text>
            .
          </Text>
          <View className="flex-row gap-2.5">
            <View className="flex-1">
              <Button
                title="Confirm Received"
                onPress={() => confirmMutation.mutate()}
                loading={confirmMutation.isPending}
                className="h-11 bg-emerald-600"
              />
            </View>
            <View className="flex-1">
              <Button
                title={showReportForm ? 'Cancel' : 'Report Issue'}
                variant="secondary"
                onPress={() => setShowReportForm((v) => !v)}
                className="h-11"
              />
            </View>
          </View>

          {showReportForm ? (
            <View className="mt-2 gap-2.5 rounded-xl bg-white p-3.5 dark:bg-neutral-900">
              <Text className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                What went wrong? (Reporting pauses the 3-day auto-release)
              </Text>
              <View className="flex-row flex-wrap gap-1.5">
                {[
                  { id: 'DAMAGED', label: 'Damaged' },
                  { id: 'WRONG_ITEM', label: 'Wrong item' },
                  { id: 'NOT_AS_DESCRIBED', label: 'Not as described' },
                  { id: 'OTHER', label: 'Not received / Other' },
                ].map((opt) => (
                  <Pressable
                    key={opt.id}
                    onPress={() => setReportReason(opt.id)}
                    className={`rounded-full px-3 py-1.5 ${
                      reportReason === opt.id
                        ? 'bg-neutral-900 dark:bg-white'
                        : 'bg-neutral-100 dark:bg-neutral-800'
                    }`}
                  >
                    <Text
                      className={`text-xs font-medium ${
                        reportReason === opt.id
                          ? 'text-white dark:text-neutral-900'
                          : 'text-neutral-700 dark:text-neutral-300'
                      }`}
                    >
                      {opt.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <TextInput
                value={reportDescription}
                onChangeText={setReportDescription}
                placeholder="Briefly describe the issue..."
                placeholderTextColor={colors.muted}
                multiline
                numberOfLines={3}
                className="min-h-[72px] rounded-xl bg-neutral-100 p-3 text-xs text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
              />
              <Button
                title="Submit Report & Pause Escrow"
                variant="danger"
                onPress={() => reportMutation.mutate()}
                loading={reportMutation.isPending}
                className="h-10"
              />
            </View>
          ) : null}
        </View>
      ) : null}

      {/* Post-Confirmation Quick Review Prompt */}
      {justConfirmed && order.status?.toUpperCase() === 'COMPLETED' ? (
        <View className="border-border dark:border-border-dark gap-3 rounded-2xl border p-4">
          <Text className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
            Rate your purchase
          </Text>
          <Text className="text-muted dark:text-muted-dark text-xs">
            Tap a star rating to leave quick feedback for the seller.
          </Text>
          {order.items.map((item) => {
            const chosen = ratings[item.id] || 0;
            const done = Boolean(submittedReviews[item.id]);
            return (
              <View
                key={item.id}
                className="gap-2 rounded-xl bg-neutral-50 p-3 dark:bg-neutral-900"
              >
                <Text
                  numberOfLines={1}
                  className="text-xs font-semibold text-neutral-900 dark:text-neutral-100"
                >
                  {item.product?.title || 'Purchased item'}
                </Text>
                {done ? (
                  <Text className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                    Review submitted — thank you!
                  </Text>
                ) : (
                  <View className="flex-row items-center justify-between">
                    <View className="flex-row gap-1">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <Pressable
                          key={star}
                          onPress={() => setRatings((prev) => ({ ...prev, [item.id]: star }))}
                          className="p-0.5"
                        >
                          <Ionicons
                            name={star <= chosen ? 'star' : 'star-outline'}
                            size={22}
                            color={star <= chosen ? '#f59e0b' : colors.muted}
                          />
                        </Pressable>
                      ))}
                    </View>
                    {chosen > 0 ? (
                      <Button
                        title="Submit"
                        onPress={() => handleSubmitQuickReview(item.id)}
                        loading={submittingReviewId === item.id}
                        className="h-9 px-4"
                      />
                    ) : null}
                  </View>
                )}
              </View>
            );
          })}
        </View>
      ) : null}

      {/* Header status */}
      <View className="border-border dark:border-border-dark gap-3 rounded-2xl border p-5">
        <View className="flex-row items-center justify-between">
          <Text className="text-xl font-bold text-neutral-900 dark:text-neutral-100">
            Order #{shortOrderId(order.id)}
          </Text>
          <Badge label={humanizeStatus(order.status)} tone={statusTone(order.status)} />
        </View>
        <Text className="text-muted dark:text-muted-dark text-xs">
          Placed on {formatDate(order.created_at)}
        </Text>

        {/* Payment Warning / Banner */}
        {isPendingPayment && order.transaction ? (
          <View className="mt-2 rounded-xl border border-amber-200 bg-amber-50 p-3.5 dark:border-amber-800 dark:bg-amber-950/40">
            <Text className="text-xs font-semibold text-amber-800 dark:text-amber-200">
              Payment Status: {humanizeStatus(order.transaction.status)}
            </Text>
            <Text className="mt-0.5 text-xs text-amber-700 dark:text-amber-300">
              Payment was not completed. Tap below to pay and confirm your order.
            </Text>
            <Button
              title="Pay Now"
              onPress={handleRetryPayment}
              loading={isRetryingPayment}
              className="mt-3 h-10 bg-amber-600"
            />
          </View>
        ) : null}
      </View>

      {/* Seller info */}
      {seller ? (
        <View className="border-border dark:border-border-dark gap-3 rounded-2xl border p-4">
          <Text className="text-muted dark:text-muted-dark text-xs font-bold uppercase tracking-wider">
            Vendor
          </Text>
          <View className="flex-row items-center justify-between">
            <View className="flex-row items-center gap-3">
              {seller.logo_url ? (
                <Image
                  source={{ uri: seller.logo_url }}
                  style={{ width: 40, height: 40, borderRadius: 20 }}
                />
              ) : (
                <View className="bg-surface dark:bg-surface-dark h-10 w-10 items-center justify-center rounded-full">
                  <Ionicons name="storefront-outline" size={20} color={colors.muted} />
                </View>
              )}
              <Text className="text-base font-bold text-neutral-900 dark:text-neutral-100">
                {seller.store_name}
              </Text>
            </View>

            {seller.whatsapp_number ? (
              <Pressable
                onPress={handleWhatsAppSeller}
                className="flex-row items-center gap-1.5 rounded-full bg-green-50 px-3 py-1.5 dark:bg-green-950"
              >
                <Ionicons name="logo-whatsapp" size={16} color="#16a34a" />
                <Text className="text-xs font-semibold text-green-700 dark:text-green-400">
                  Chat
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}

      {/* Items list */}
      <View className="border-border dark:border-border-dark gap-4 rounded-2xl border p-4">
        <Text className="text-muted dark:text-muted-dark text-xs font-bold uppercase tracking-wider">
          Items Ordered ({order.items.length})
        </Text>
        <View className="gap-3">
          {order.items.map((item) => (
            <View key={item.id} className="flex-row gap-3">
              {item.product?.image_urls?.[0] ? (
                <Image
                  source={{ uri: item.product.image_urls[0] }}
                  style={{ width: 60, height: 60, borderRadius: 12 }}
                  contentFit="cover"
                />
              ) : (
                <View className="h-15 w-15 bg-surface dark:bg-surface-dark items-center justify-center rounded-xl">
                  <Ionicons name="bag-outline" size={20} color={colors.muted} />
                </View>
              )}
              <View className="flex-1 justify-between py-0.5">
                <Text
                  numberOfLines={2}
                  className="text-sm font-semibold text-neutral-900 dark:text-neutral-100"
                >
                  {item.product?.title || 'Product'}
                </Text>
                <View className="flex-row items-center justify-between">
                  <Text className="text-muted dark:text-muted-dark text-xs">
                    Qty: {item.quantity}
                  </Text>
                  <Text className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
                    {formatPrice(Number(item.price) * item.quantity)}
                  </Text>
                </View>
              </View>
            </View>
          ))}
        </View>

        <View className="border-border dark:border-border-dark flex-row items-center justify-between border-t pt-3">
          <Text className="font-semibold text-neutral-900 dark:text-neutral-100">
            Total Paid / Due
          </Text>
          <Text className="text-xl font-bold text-neutral-900 dark:text-neutral-100">
            {formatPrice(order.total_amount)}
          </Text>
        </View>
      </View>

      {/* Delivery & Customer details */}
      <View className="border-border dark:border-border-dark gap-3 rounded-2xl border p-4">
        <Text className="text-muted dark:text-muted-dark text-xs font-bold uppercase tracking-wider">
          Delivery Details
        </Text>
        <View className="gap-1.5 text-sm">
          <Text className="font-semibold text-neutral-900 dark:text-neutral-100">
            {order.customer_name || 'Customer'}
          </Text>
          {order.customer_phone ? (
            <Text className="text-sm text-neutral-700 dark:text-neutral-300">
              {order.customer_phone}
            </Text>
          ) : null}
          <Text className="mt-1 text-sm text-neutral-700 dark:text-neutral-300">
            Method: <Text className="font-medium">{order.delivery_method || 'Pickup'}</Text>
          </Text>
          {order.delivery_location ? (
            <Text className="text-sm text-neutral-700 dark:text-neutral-300">
              Location: <Text className="font-medium">{order.delivery_location}</Text>
            </Text>
          ) : null}
          {order.delivery_notes ? (
            <Text className="text-muted dark:text-muted-dark mt-1 text-xs">
              Note: {order.delivery_notes}
            </Text>
          ) : null}
        </View>
      </View>

      {/* Cancel action if order is pending */}
      {order.status === 'PENDING' ? (
        <Button
          title="Cancel Order"
          variant="danger"
          onPress={handleCancel}
          loading={cancelMutation.isPending}
        />
      ) : null}
    </ScrollView>
  );
}

export default function OrderDetailsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();

  return (
    <RequireAuth
      title="Sign in to view order"
      message="You must be signed in to see order details."
    >
      <OrderDetailContent orderId={id!} />
    </RequireAuth>
  );
}
