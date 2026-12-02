'use client';

import React from 'react';
import { cloudinaryImage } from '@/lib/cloudinary-url';

interface BrandLogoProps {
  name: string;
  src?: string | null;
  size?: 'sm' | 'md' | 'lg';
}

const sizeMap = {
  sm: 'w-10 h-10 text-[10px]',
  md: 'w-12 h-12 md:w-14 md:h-14 text-xs',
  lg: 'w-16 h-16 md:w-20 md:h-20 text-sm',
};

export default function BrandLogo({ name, src, size = 'md' }: BrandLogoProps) {
  const optimized = src ? cloudinaryImage(src, 112, 112) : null;
  return (
    <div
      className={`relative ${sizeMap[size]} border-border/80 bg-background shadow-primary/5 flex flex-shrink-0 items-center justify-center overflow-hidden rounded-2xl border shadow-md`}
    >
      {optimized ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={optimized}
          alt=""
          width={56}
          height={56}
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover"
        />
      ) : (
        <div className="bg-primary/10 text-primary flex h-full w-full items-center justify-center font-medium uppercase italic">
          {name.slice(0, 2)}
        </div>
      )}
    </div>
  );
}
