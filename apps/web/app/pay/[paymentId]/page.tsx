import React, { Suspense } from 'react';
import { notFound } from 'next/navigation';
import Header from '@/components/layout/Header';
import PaymentWaitingClient from '@/components/checkout/PaymentWaitingClient';
import { isGuestCheckoutEnabled } from '@/lib/feature-flags';

export default async function PayWaitingPage({
  params,
}: {
  params: Promise<{ paymentId: string }>;
}) {
  if (!isGuestCheckoutEnabled()) {
    notFound();
  }
  const { paymentId } = await params;

  return (
    <div className="min-h-screen overflow-x-hidden bg-white text-neutral-900">
      <Header />
      <Suspense
        fallback={
          <div className="mx-auto max-w-lg px-4 py-16 text-center text-sm text-neutral-500">
            Loading payment status...
          </div>
        }
      >
        <PaymentWaitingClient paymentId={paymentId} />
      </Suspense>
    </div>
  );
}
