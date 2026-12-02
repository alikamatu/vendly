'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import ColourSwatches from '@/components/product-detail/ColourSwatches';
import VariantPicker, {
  matchVariant,
  offeredColours,
  variantAxes,
  type ProductVariant,
} from '@/components/product-detail/VariantPicker';

const MotionDiv = motion.div as any;
const MotionButton = motion.button as any;

export interface VariantChoice {
  variant: ProductVariant;
  selected: Record<string, string>;
  label: string;
  price: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  title: string;
  price: string | number;
  currency?: string;
  imageUrl?: string | null;
  variants: ProductVariant[];
  attributes?: Record<string, unknown> | null;
  initialSelected?: Record<string, string>;
  initialColour?: string | null;
  confirmLabel?: string;
  onConfirm: (choice: VariantChoice) => void;
}

export default function VariantChoiceModal({
  open,
  onClose,
  title,
  price,
  currency = 'GH₵',
  imageUrl,
  variants,
  attributes,
  initialSelected,
  initialColour,
  confirmLabel = 'Add to cart',
  onConfirm,
}: Props) {
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [colour, setColour] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);
  const onCloseRef = useRef(onClose);
  const initialSelectedRef = useRef(initialSelected);
  const initialColourRef = useRef(initialColour);
  useEffect(() => {
    onCloseRef.current = onClose;
    initialSelectedRef.current = initialSelected;
    initialColourRef.current = initialColour;
  });

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!open) return;
    const starting = initialSelectedRef.current ?? {};
    setSelected(starting);
    setColour(initialColourRef.current ?? starting.colour ?? starting.color ?? null);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const colours = useMemo(() => offeredColours({ attributes, variants }), [attributes, variants]);
  const colourOnVariant = variants.some(
    (variant) => variant.attributes.colour || variant.attributes.color,
  );
  const colourKey = variants.some(
    (variant) => variant.attributes.color && !variant.attributes.colour,
  )
    ? 'color'
    : 'colour';
  const axes = useMemo(() => variantAxes(variants), [variants]);
  const matched = useMemo(
    () => (open ? matchVariant(variants, selected) : null),
    [open, variants, selected],
  );
  const pickedColour = colourOnVariant ? selected[colourKey] : colour;
  const ready =
    (colours.length <= 1 || Boolean(pickedColour)) &&
    (axes.length === 0 || (!!matched && matched.quantity_available > 0));
  const displayPrice = matched?.price != null && Number(matched.price) > 0 ? matched.price : price;

  const confirm = () => {
    if (!ready) return;
    const variant =
      matched && matched.quantity_available > 0
        ? matched
        : variants.find((row) => row.quantity_available > 0) || variants[0];
    if (!variant) return;
    const labelParts = Object.entries(selected).map(([key, value]) => `${key}: ${value}`);
    if (!colourOnVariant && colour) labelParts.unshift(`colour: ${colour}`);
    onConfirm({
      variant,
      selected: colour && !colourOnVariant ? { ...selected, colour } : selected,
      label: labelParts.join(' · '),
      price: String(displayPrice),
    });
  };

  if (!mounted) return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[120] flex items-end justify-center sm:items-center sm:p-6">
          <MotionDiv
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="absolute inset-0 bg-black/55"
            onClick={onClose}
          />
          <MotionDiv
            role="dialog"
            aria-modal="true"
            aria-label={`Choose options for ${title}`}
            initial={{ opacity: 0, y: 48, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 32, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className="bg-background relative z-10 flex max-h-[88vh] w-full max-w-md flex-col overflow-hidden rounded-t-[1.75rem] shadow-2xl sm:rounded-[1.75rem]"
          >
            <div className="flex items-start gap-3 p-4 sm:p-5">
              {imageUrl && (
                <img
                  src={imageUrl}
                  alt=""
                  className="bg-surface h-16 w-16 shrink-0 rounded-2xl object-contain object-center p-1"
                />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-muted text-[10px] font-semibold uppercase tracking-wider">
                  Choose your options
                </p>
                <h2 className="mt-1 line-clamp-2 text-sm font-semibold">{title}</h2>
                <p className="mt-1 text-sm font-bold tabular-nums">
                  {currency} {Number(displayPrice).toLocaleString()}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="text-muted hover:text-foreground rounded-full p-1"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-2 sm:px-5">
              {colours.length > 1 && (
                <div className="mb-4">
                  <ColourSwatches
                    colours={colours}
                    selected={colourOnVariant ? selected[colourKey] : colour}
                    onSelect={(next) => {
                      if (colourOnVariant) setSelected({ ...selected, [colourKey]: next });
                      else setColour(next);
                    }}
                  />
                </div>
              )}
              <VariantPicker
                hideAxes={colours.length > 1 ? ['colour', 'color'] : []}
                variants={variants}
                selected={selected}
                onChange={setSelected}
              />
              {!ready && (
                <p className="text-muted mt-3 text-[11px]">
                  Select an in-stock option to continue.
                </p>
              )}
            </div>
            <div className="p-4 sm:p-5">
              <MotionButton
                type="button"
                disabled={!ready}
                onClick={confirm}
                whileTap={ready ? { scale: 0.98 } : undefined}
                className="bg-foreground text-background h-12 w-full rounded-2xl text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-40"
              >
                {confirmLabel}
              </MotionButton>
            </div>
          </MotionDiv>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
