'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, X } from 'lucide-react';
import ColourSwatches from '@/components/product-detail/ColourSwatches';
import VariantPicker, {
  matchVariant,
  offeredColours,
  variantAxes,
  type ProductVariant,
} from '@/components/product-detail/VariantPicker';
import type { VariantChoice } from '@/components/product-detail/VariantChoiceModal';

const MotionDiv = motion.div as any;
const MotionButton = motion.button as any;

interface Props {
  open: boolean;
  onClose: () => void;
  price: string | number;
  currency?: string;
  variants: ProductVariant[];
  attributes?: Record<string, unknown> | null;
  onConfirm: (choice: VariantChoice) => void;
  onPreview?: (imageUrl: string | null) => void;
}

function photosFor(variants: ProductVariant[]) {
  const seen = new Set<string>();
  const photos: { url: string; label: string }[] = [];
  for (const variant of variants) {
    const url = variant.image_url?.trim();
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const label =
      variant.attributes.colour || variant.attributes.color || variant.attributes.size || 'Option';
    photos.push({ url, label });
  }
  return photos;
}

export default function CardVariantChooser({
  open,
  onClose,
  price,
  currency = 'GH₵',
  variants,
  attributes,
  onConfirm,
  onPreview,
}: Props) {
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [colour, setColour] = useState<string | null>(null);
  const [lockedPhoto, setLockedPhoto] = useState<string | null>(null);
  const onCloseRef = React.useRef(onClose);
  const onPreviewRef = React.useRef(onPreview);
  useEffect(() => {
    onCloseRef.current = onClose;
    onPreviewRef.current = onPreview;
  });
  const colours = useMemo(() => offeredColours({ attributes, variants }), [attributes, variants]);
  const colourOnVariant = useMemo(
    () => variants.some((variant) => variant.attributes.colour || variant.attributes.color),
    [variants],
  );
  const colourKey = variants.some(
    (variant) => variant.attributes.color && !variant.attributes.colour,
  )
    ? 'color'
    : 'colour';
  const axes = useMemo(() => variantAxes(variants), [variants]);
  const photos = useMemo(() => photosFor(variants), [variants]);
  const matched = useMemo(
    () => (open ? matchVariant(variants, selected) : null),
    [open, variants, selected],
  );
  const pickedColour = colourOnVariant ? selected[colourKey] : colour;
  const colourReady = colours.length <= 1 || Boolean(pickedColour);
  const variantReady = axes.length === 0 || (!!matched && matched.quantity_available > 0);
  const ready = colourReady && variantReady;
  const displayPrice = matched?.price != null && Number(matched.price) > 0 ? matched.price : price;

  useEffect(() => {
    if (!open) return;
    setSelected({});
    setColour(null);
    setLockedPhoto(null);
    onPreviewRef.current?.(null);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const choose = (next: Record<string, string>) => {
    setSelected(next);
    const hit = matchVariant(variants, next);
    const image = hit?.image_url || null;
    setLockedPhoto(image);
    onPreview?.(image);
  };

  const choosePhoto = (url: string) => {
    const matching = variants.filter(
      (variant) => variant.image_url === url && variant.quantity_available > 0,
    );
    const pool = matching.length
      ? matching
      : variants.filter((variant) => variant.image_url === url);
    const next = { ...selected };
    for (const axis of axes) {
      const values = new Set(pool.map((variant) => variant.attributes[axis.key]).filter(Boolean));
      if (values.size === 1) next[axis.key] = Array.from(values)[0];
    }
    setSelected(next);
    setLockedPhoto(url);
    onPreview?.(matchVariant(variants, next)?.image_url || url);
  };

  const confirm = () => {
    if (!ready) return;
    const variant =
      matched && matched.quantity_available > 0
        ? matched
        : variants.find((row) => row.quantity_available > 0) || null;
    if (axes.length > 0 && !variant) return;
    const labelParts = Object.entries(selected).map(([key, value]) => `${key}: ${value}`);
    if (!colourOnVariant && colour) labelParts.unshift(`colour: ${colour}`);
    const label = labelParts.join(' · ');
    onConfirm({
      variant: variant ||
        matched ||
        variants[0] || {
          id: '',
          attributes: colour ? { colour } : {},
          quantity_available: 0,
          is_active: true,
        },
      selected: colour && !colourOnVariant ? { ...selected, colour } : selected,
      label,
      price: String(displayPrice),
    });
  };

  return (
    <AnimatePresence>
      {open && (
        <MotionDiv
          className="absolute inset-0 z-50"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
        >
          <button
            type="button"
            aria-label="Close options"
            className="absolute inset-0 bg-black/40"
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              onClose();
            }}
          />
          <MotionDiv
            role="dialog"
            aria-label="Choose options"
            initial={{ y: '110%', opacity: 0.6 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: '110%', opacity: 0 }}
            transition={{ type: 'spring', stiffness: 380, damping: 34, mass: 0.7 }}
            className="absolute inset-x-2 bottom-2 flex max-h-[86%] flex-col overflow-hidden rounded-[1.25rem] bg-white/95 shadow-lg ring-1 ring-black/5 dark:bg-neutral-950/95 dark:ring-white/10"
            onClick={(event: React.MouseEvent) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 px-3 pb-1 pt-2.5">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
                Choose
                <span className="ml-2 tabular-nums text-neutral-900 dark:text-white">
                  {currency}
                  {Number(displayPrice).toLocaleString()}
                </span>
              </p>
              <button
                type="button"
                aria-label="Close"
                onClick={onClose}
                className="flex h-6 w-6 items-center justify-center rounded-full bg-neutral-100 text-neutral-600 dark:bg-white/10 dark:text-white"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
            <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto px-3 pb-2">
              {photos.length > 0 && (
                <div>
                  <p className="mb-1.5 text-[10px] uppercase tracking-wider text-neutral-500">
                    Photos
                  </p>
                  <div className="flex gap-1.5 overflow-x-auto pb-0.5">
                    {photos.map((photo) => {
                      const active = (matched?.image_url || lockedPhoto) === photo.url;
                      return (
                        <MotionButton
                          key={photo.url}
                          type="button"
                          aria-label={`Photo ${photo.label}`}
                          onClick={() => choosePhoto(photo.url)}
                          whileTap={{ scale: 0.94 }}
                          className={`relative h-11 w-11 shrink-0 overflow-hidden rounded-xl ring-2 ring-offset-1 ring-offset-white transition dark:ring-offset-neutral-950 ${
                            active ? 'ring-neutral-900 dark:ring-white' : 'ring-transparent'
                          }`}
                        >
                          <img
                            src={photo.url}
                            alt=""
                            className="bg-surface h-full w-full object-contain object-center p-0.5"
                          />
                        </MotionButton>
                      );
                    })}
                  </div>
                </div>
              )}
              {colours.length > 1 && (
                <ColourSwatches
                  colours={colours}
                  selected={colourOnVariant ? selected[colourKey] : colour}
                  onSelect={(next) => {
                    if (colourOnVariant) choose({ ...selected, [colourKey]: next });
                    else setColour(next);
                  }}
                />
              )}
              <VariantPicker
                compact
                hideAxes={colours.length > 1 ? ['colour', 'color'] : []}
                variants={variants}
                selected={selected}
                onChange={choose}
              />
            </div>
            <div className="px-3 pb-3">
              <MotionButton
                type="button"
                disabled={!ready}
                onClick={confirm}
                whileTap={ready ? { scale: 0.98 } : undefined}
                className="flex h-9 w-full items-center justify-center gap-1.5 rounded-full bg-neutral-950 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40 dark:bg-white dark:text-neutral-950"
              >
                {ready && <Check className="h-3.5 w-3.5" />}
                {ready ? 'Add to cart' : 'Select an option'}
              </MotionButton>
            </div>
          </MotionDiv>
        </MotionDiv>
      )}
    </AnimatePresence>
  );
}
