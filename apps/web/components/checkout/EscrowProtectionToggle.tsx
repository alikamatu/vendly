'use client';

import React from 'react';
import { ShieldCheck, AlertTriangle, Lock } from 'lucide-react';

export const ESCROW_FEE_PERCENT = 2;

export function calculateEscrowFee(baseAmount: number, enabled: boolean): number {
  if (!enabled || !Number.isFinite(baseAmount) || baseAmount <= 0) return 0;
  return Number(((baseAmount * ESCROW_FEE_PERCENT) / 100).toFixed(2));
}

interface EscrowProtectionToggleProps {
  enabled: boolean;
  onChange: (enabled: boolean) => void;
  /** Base amount (items subtotal + delivery fee) used to display the 2% fee. */
  baseAmount: number;
  /** Only verified sellers allow buyers to untick escrow protection. */
  canOptOut?: boolean;
  disabled?: boolean;
  compact?: boolean;
}

export default function EscrowProtectionToggle({
  enabled,
  onChange,
  baseAmount,
  canOptOut = true,
  disabled = false,
  compact = false,
}: EscrowProtectionToggleProps) {
  const potentialFee = calculateEscrowFee(baseAmount, true);
  const lockedOn = !canOptOut;
  const effectiveEnabled = lockedOn ? true : enabled;

  return (
    <div
      className={`rounded-2xl border transition-colors ${
        effectiveEnabled
          ? 'border-emerald-500/30 bg-emerald-500/[0.05]'
          : 'border-amber-500/40 bg-amber-500/[0.06]'
      } ${compact ? 'p-3' : 'p-4'}`}
    >
      <label
        className={`flex items-start gap-3 ${
          disabled || lockedOn ? 'cursor-not-allowed' : 'cursor-pointer'
        }`}
      >
        <input
          type="checkbox"
          checked={effectiveEnabled}
          disabled={disabled || lockedOn}
          onChange={(e) => {
            if (lockedOn) return;
            onChange(e.target.checked);
          }}
          className="mt-0.5 h-4 w-4 shrink-0 rounded accent-emerald-600 disabled:opacity-60"
        />

        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span
              className={`text-foreground inline-flex items-center gap-1.5 font-semibold ${
                compact ? 'text-xs' : 'text-xs sm:text-sm'
              }`}
            >
              <ShieldCheck
                className={`h-4 w-4 shrink-0 ${
                  effectiveEnabled ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-500'
                }`}
              />
              <span>Verndly Escrow Protection</span>
              {lockedOn && (
                <span className="bg-foreground/10 text-muted-foreground inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium">
                  <Lock className="h-2.5 w-2.5" />
                  Required
                </span>
              )}
            </span>

            <span
              className={`font-mono font-semibold ${compact ? 'text-[11px]' : 'text-xs'} ${
                effectiveEnabled
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-muted-foreground line-through'
              }`}
            >
              +{ESCROW_FEE_PERCENT}% (GH₵ {potentialFee.toFixed(2)})
            </span>
          </div>

          {effectiveEnabled ? (
            <p className="text-muted-foreground text-[11px] leading-relaxed">
              Your payment is held safely by Verndly until you confirm delivery (or 3 days after
              delivery). {canOptOut ? 'Untick to pay the seller directly and skip the 2% fee.' : ''}
            </p>
          ) : (
            <div className="mt-1.5 flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] leading-relaxed text-amber-800 dark:text-amber-300">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <p>
                <strong className="font-semibold">Direct Pay (No Escrow):</strong> Payment is
                released to the seller immediately after you pay. You save{' '}
                <strong className="font-mono">GH₵ {potentialFee.toFixed(2)}</strong>, but Verndly
                will not hold your funds and cannot guarantee refunds if the item is undelivered or
                faulty.
              </p>
            </div>
          )}
        </div>
      </label>
    </div>
  );
}
