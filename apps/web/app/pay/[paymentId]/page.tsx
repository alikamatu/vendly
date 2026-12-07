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
    <div className="bg-background text-foreground min-h-screen overflow-x-hidden">
      <Header />
      <Suspense
        fallback={
          <div className="text-muted-foreground mx-auto max-w-xl px-4 py-16 text-center text-xs">
            Loading payment status...
          </div>
        }
      >
        <PaymentWaitingClient paymentId={paymentId} />
      </Suspense>
    </div>
  );
}
