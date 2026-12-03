'use client';

import React, { useState, useEffect } from 'react';
import Header from '@/components/layout/Header';
import Container from '@/components/common/Container';
import ProductCard from '@/components/products/ProductCard';
import { favoriteApi } from '@/lib/api/favorite';
import { Heart, ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { motion, AnimatePresence } from 'framer-motion';
import Loading from '@/components/ui/PageSkeleton';
import RecentlyViewed from '@/components/home/RecentlyViewed';

export default function FavoritesPage() {
  const [favorites, setFavorites] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const loadFavorites = async () => {
      try {
        setIsLoading(true);
        const data = await favoriteApi.getFavorites();
        setFavorites(data as any[]);
      } catch (err) {
        console.error('Failed to load favorites', err);
      } finally {
        setIsLoading(false);
      }
    };
    void loadFavorites();
  }, []);

  if (isLoading) return <Loading />;

  return (
    <div className="bg-background min-h-screen">
      <Header />

      <main className="py-12 pb-32">
        <Container>
          <div className="mb-12 flex items-center justify-between">
            <div className="space-y-1">
              <h1 className="flex items-center gap-3 text-3xl font-medium uppercase tracking-tight md:text-4xl">
                <Heart className="fill-current text-rose-500" size={32} />
                My Wishlist
              </h1>
              <p className="text-muted text-sm font-normal uppercase tracking-wider opacity-60">
                {favorites.length} items saved
              </p>
            </div>
            <Link
              href="/"
              className="text-muted hover:text-foreground hidden items-center gap-2 text-[10px] font-medium uppercase tracking-wider transition-colors md:flex"
            >
              <ArrowLeft size={14} /> Back to market
            </Link>
          </div>

          <AnimatePresence mode="popLayout">
            {favorites.length > 0 ? (
              <div className="columns-2 gap-4 md:columns-3 lg:columns-4">
                {favorites.map((fav, idx) => (
                  <motion.div
                    key={fav.id}
                    layout
                    initial={{ opacity: 0, scale: 0.9 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.9 }}
                    transition={{ duration: 0.3 }}
                  >
                    {/* favorite object has .product nested */}
                    <ProductCard product={fav.product} index={idx} />
                  </motion.div>
                ))}
              </div>
            ) : (
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className="border-border bg-surface/30 space-y-8 rounded-[3rem] border-2 border-dashed py-32 text-center"
              >
                <div className="bg-surface mx-auto flex h-24 w-24 items-center justify-center rounded-full shadow-sm">
                  <Heart size={40} className="text-muted opacity-20" />
                </div>
                <div className="space-y-4">
                  <h2 className="text-2xl font-medium uppercase tracking-tight">
                    Your wishlist is empty
                  </h2>
                  <p className="text-muted mx-auto max-w-xs text-sm font-normal uppercase leading-relaxed tracking-wide opacity-60">
                    Find products you love and click the heart icon to save them for later.
                  </p>
                </div>
                <Link href="/">
                  <motion.button
                    whileHover={{ scale: 1.05 }}
                    whileTap={{ scale: 0.95 }}
                    className="bg-primary text-background shadow-primary/20 rounded-2xl px-8 py-4 text-[10px] font-medium uppercase tracking-wider shadow-xl"
                  >
                    Start Exploring
                  </motion.button>
                </Link>
                <div className="mt-12 text-left">
                  <RecentlyViewed limit={12} title="Or revisit something from earlier" />
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </Container>
      </main>
    </div>
  );
}
