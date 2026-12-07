import React, { Suspense } from 'react';
import { notFound } from 'next/navigation';
import Header from '@/components/layout/Header';
import GuestOrderTrackClient from '@/components/checkout/GuestOrderTrackClient';
import { isGuestCheckoutEnabled } from '@/lib/feature-flags';

export default async function GuestOrderTrackPage({
  params,
}: {
  params: Promise<{ orderId: string }>;
}) {
  if (!isGuestCheckoutEnabled()) {
    notFound();
  }
  const { orderId } = await params;

  return (
    <div className="bg-background text-foreground min-h-screen overflow-x-hidden">
      <Header />
      <Suspense
        fallback={
          <div className="text-muted-foreground mx-auto max-w-xl px-4 py-16 text-center text-xs">
            Loading tracking details...
          </div>
        }
      >
        <GuestOrderTrackClient orderId={orderId} />
      </Suspense>
    </div>
  );
}
