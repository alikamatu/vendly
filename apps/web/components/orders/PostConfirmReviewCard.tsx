'use client';

import React, { useState } from 'react';
import { CheckCircle2, Star } from 'lucide-react';
import Button from '@/components/ui/Button';
import Textarea from '@/components/ui/Textarea';
import { reviews } from '@/lib/api/review';
import { toast } from 'sonner';

interface ReviewableOrderItem {
  id: string;
  product_id?: string | null;
  product_title?: string | null;
  product?: {
    id?: string;
    title?: string;
    image_urls?: string[];
  } | null;
}

export default function PostConfirmReviewCard({ items }: { items: ReviewableOrderItem[] }) {
  const [ratings, setRatings] = useState<Record<string, number>>({});
  const [comments, setComments] = useState<Record<string, string>>({});
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [submittedIds, setSubmittedIds] = useState<Record<string, boolean>>({});

  if (!items || items.length === 0) return null;

  const handleSubmit = async (item: ReviewableOrderItem) => {
    const rating = ratings[item.id] || 0;
    if (rating < 1) {
      toast.error('Tap a star rating (1–5) first');
      return;
    }
    setSubmittingId(item.id);
    try {
      await reviews.create({
        order_item_id: item.id,
        rating,
        body: comments[item.id]?.trim() || undefined,
      });
      setSubmittedIds((prev) => ({ ...prev, [item.id]: true }));
      toast.success('Thanks for reviewing your order!');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Could not submit review';
      if (msg.toLowerCase().includes('already')) {
        setSubmittedIds((prev) => ({ ...prev, [item.id]: true }));
      }
      toast.error(msg);
    } finally {
      setSubmittingId(null);
    }
  };

  return (
    <div className="bg-surface/40 space-y-4 rounded-3xl p-6 sm:p-7">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="h-5 w-5" />
        </div>
        <div>
          <h3 className="text-foreground text-base font-semibold tracking-tight">
            Delivery confirmed — payment released!
          </h3>
          <p className="text-muted-foreground mt-0.5 text-xs">
            How was your purchase? Leave a quick rating to help other buyers on Verndly.
          </p>
        </div>
      </div>

      <div className="space-y-3">
        {items.map((item) => {
          const title = item.product?.title || item.product_title || 'Purchased item';
          const thumb = item.product?.image_urls?.[0];
          const chosen = ratings[item.id] || 0;
          const done = Boolean(submittedIds[item.id]);

          return (
            <div key={item.id} className="bg-surface/60 space-y-3 rounded-2xl p-4">
              <div className="flex items-center gap-3">
                {thumb && (
                  <img
                    src={thumb}
                    alt=""
                    className="bg-background h-11 w-11 shrink-0 rounded-xl object-cover"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-foreground truncate text-xs font-semibold">{title}</p>
                  {done ? (
                    <p className="mt-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                      Review submitted — thank you!
                    </p>
                  ) : (
                    <div className="mt-1.5 flex items-center gap-1">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <button
                          key={star}
                          type="button"
                          onClick={() => setRatings((prev) => ({ ...prev, [item.id]: star }))}
                          aria-label={`Rate ${star} stars`}
                          className="p-0.5 transition-transform hover:scale-110"
                        >
                          <Star
                            className={`h-5 w-5 ${
                              star <= chosen
                                ? 'fill-amber-400 text-amber-400'
                                : 'text-muted-foreground/40'
                            }`}
                          />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {!done && chosen > 0 && (
                <div className="space-y-2.5 pt-1">
                  <Textarea
                    rows={2}
                    placeholder="Share a quick note about quality or delivery (optional)"
                    value={comments[item.id] || ''}
                    onChange={(e) =>
                      setComments((prev) => ({ ...prev, [item.id]: e.target.value.slice(0, 400) }))
                    }
                  />
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    isLoading={submittingId === item.id}
                    loadingText="Submitting..."
                    onClick={() => handleSubmit(item)}
                    className="text-xs"
                  >
                    Submit Review
                  </Button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
