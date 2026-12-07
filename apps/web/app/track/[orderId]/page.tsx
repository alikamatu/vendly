import React, { Suspense } from 'react';
import Header from '@/components/layout/Header';
import GuestOrderTrackClient from '@/components/checkout/GuestOrderTrackClient';

export default async function GuestOrderTrackPage({
  params,
}: {
  params: Promise<{ orderId: string }>;
}) {
  const { orderId } = await params;

  return (
    <div className="min-h-screen overflow-x-hidden bg-white text-neutral-900">
      <Header />
      <Suspense
        fallback={
          <div className="mx-auto max-w-lg px-4 py-16 text-center text-sm text-neutral-500">
            Loading tracking details...
          </div>
        }
      >
        <GuestOrderTrackClient orderId={orderId} />
      </Suspense>
    </div>
  );
}
