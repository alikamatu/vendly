'use client';

import React, { useState, useEffect, use } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import { ArrowLeft, Edit3, AlertCircle, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/lib/contexts/auth-context';
import { productApi } from '@/lib/api/product';
import ProductForm, { ProductFormData } from '@/components/products/ProductForm';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';

export default function EditProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { token, isLoading: authLoading } = useAuth();

  const [product, setProduct] = useState<any>(null);
  const [isFetching, setIsFetching] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Fetch product data
  useEffect(() => {
    let isMounted = true;

    async function loadProduct() {
      setIsFetching(true);
      setFetchError(null);
      try {
        const prod = await productApi.getProductById(id);
        if (isMounted) {
          setProduct(prod);
        }
      } catch (err: any) {
        if (isMounted) {
          setFetchError(err?.message || 'Failed to load product details.');
        }
      } finally {
        if (isMounted) {
          setIsFetching(false);
        }
      }
    }

    if (id) {
      loadProduct();
    }

    return () => {
      isMounted = false;
    };
  }, [id]);

  // Verify Hot Sales boost payment callback if present in URL
  useEffect(() => {
    const verifyHotSale = async () => {
      const isHotSale = searchParams.get('hot_sale_payment');
      const reference = searchParams.get('reference');
      const paramProductId = searchParams.get('product_id');

      if (!token || isHotSale !== '1' || !reference || !paramProductId) return;
      if (String(paramProductId) !== String(id)) return;

      toast.info('Verifying your Hot Sales boost payment...');
      try {
        const result = await productApi.verifyHotSalesPayment(token, reference, paramProductId);
        if (result.verified) {
          toast.success('Payment confirmed! Hot Sales boost is now active.');
          setProduct((prev: any) => (prev ? { ...prev, is_featured: true } : prev));
        } else {
          toast.warning('Payment verification is still processing.');
        }
      } catch (verifyErr: any) {
        toast.error(verifyErr?.message || 'Failed to verify boost payment.');
      } finally {
        router.replace(pathname);
      }
    };

    verifyHotSale();
  }, [searchParams, token, id, pathname, router]);

  const handleSubmit = async ({
    data,
    images,
    video,
    existingImages,
  }: {
    data: ProductFormData;
    images: File[];
    video: File | null;
    existingImages: string[];
  }) => {
    if (!token) {
      toast.error('You must be logged in to update a product');
      return;
    }

    setIsSubmitting(true);
    try {
      await productApi.updateProduct(
        token,
        id,
        {
          title: data.title.trim(),
          description: data.description.trim(),
          price: data.price,
          original_price: data.original_price || undefined,
          currency: data.currency,
          condition: data.condition,
          quantity_available: data.quantity_available,
          status: data.status,
          category: data.category,
          category_id: data.category_id,
          brand: data.brand || undefined,
          tags: data.tags,
          attributes: data.attributes,
          variants: data.variants,
        },
        images,
        video,
        existingImages,
      );

      // Check if user turned on Hot Sales and it wasn't already featured
      if (data.is_featured && !product?.is_featured) {
        try {
          const init = await productApi.initializeHotSalesPayment(token, id);
          if (init?.checkout_url) {
            toast.success('Product updated! Redirecting to boost checkout...');
            window.location.href = init.checkout_url;
            return;
          }
        } catch (paymentErr: any) {
          console.error('Hot sales payment initialization error:', paymentErr);
          toast.warning(
            'Product updated, but boost payment could not be started. You can activate it from the product hub.',
          );
        }
      }

      toast.success('Product updated successfully!');
      router.push(`/dashboard/products/${id}`);
    } catch (err: any) {
      console.error('Error updating product:', err);
      toast.error(err?.message || 'Failed to update product.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Loading skeleton
  if (isFetching || authLoading) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6">
        <div className="mb-8 flex items-center gap-3">
          <div className="h-8 w-8 animate-pulse rounded-xl bg-[var(--color-surface)]" />
          <div className="h-6 w-48 animate-pulse rounded-lg bg-[var(--color-surface)]" />
        </div>
        <div className="space-y-6">
          <Card className="space-y-4 p-8">
            <div className="h-7 w-64 animate-pulse rounded-lg bg-[var(--color-surface)]" />
            <div className="h-4 w-96 animate-pulse rounded-lg bg-[var(--color-surface)]" />
            <div className="grid grid-cols-3 gap-4 pt-4">
              <div className="aspect-square animate-pulse rounded-2xl bg-[var(--color-surface)]" />
              <div className="aspect-square animate-pulse rounded-2xl bg-[var(--color-surface)]" />
              <div className="aspect-square animate-pulse rounded-2xl bg-[var(--color-surface)]" />
            </div>
          </Card>
          <Card className="space-y-4 p-8">
            <div className="h-6 w-40 animate-pulse rounded-lg bg-[var(--color-surface)]" />
            <div className="h-10 w-full animate-pulse rounded-xl bg-[var(--color-surface)]" />
            <div className="h-24 w-full animate-pulse rounded-xl bg-[var(--color-surface)]" />
          </Card>
        </div>
      </div>
    );
  }

  // Error state
  if (fetchError || !product) {
    return (
      <div className="mx-auto max-w-md px-4 py-20 text-center">
        <div className="bg-[var(--color-danger)]/10 border-[var(--color-danger)]/20 mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-3xl border text-[var(--color-danger)]">
          <AlertCircle className="h-7 w-7" />
        </div>
        <h2 className="mb-2 text-xl font-bold text-[var(--color-foreground)]">Product Not Found</h2>
        <p className="mb-6 text-sm text-[var(--color-muted)]">
          {fetchError || "The product you're trying to edit does not exist or has been removed."}
        </p>
        <Link href="/dashboard/products">
          <Button variant="secondary" className="rounded-xl">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Back to Products
          </Button>
        </Link>
      </div>
    );
  }

  // Prepare initial data
  const initialData: Partial<ProductFormData> = {
    title: product.title || '',
    description: product.description || '',
    price: product.price != null ? String(product.price) : '',
    original_price: product.original_price != null ? String(product.original_price) : '',
    currency: product.currency || 'GHS',
    condition: product.condition || 'new',
    quantity_available:
      product.quantity_available != null ? String(product.quantity_available) : '1',
    status: product.status === 'active' ? 'active' : 'draft',
    category: product.category || '',
    brand: product.brand || '',
    tags: Array.isArray(product.tags) ? product.tags : [],
    attributes: product.attributes || {},
    is_featured: Boolean(product.is_featured),
    sizeRows: Array.isArray(product.variants)
      ? product.variants
          .filter((variant: { size_label?: string | null }) => variant.size_label)
          .map((variant: { size_label: string; quantity_available?: number }) => ({
            size_label: variant.size_label,
            quantity: String(variant.quantity_available ?? 0),
          }))
      : [],
  };

  return (
    <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6 sm:py-10">
      {/* Header */}
      <div className="mb-8">
        <Link
          href={`/dashboard/products/${id}`}
          className="group mb-4 inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--color-muted)] transition-colors hover:text-[var(--color-foreground)]"
        >
          <div className="group-hover:border-[var(--color-foreground)]/30 flex h-7 w-7 items-center justify-center rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] transition-all">
            <ArrowLeft className="h-3.5 w-3.5" />
          </div>
          Back to product hub
        </Link>

        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1 text-xs font-semibold uppercase tracking-wider text-[var(--color-muted)]">
              <Edit3 className="h-3 w-3 text-[var(--color-accent)]" />
              Editing Product #{id.slice(0, 8)}
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-[var(--color-foreground)] sm:text-3xl">
              {product.title}
            </h1>
            <p className="mt-1 text-sm text-[var(--color-muted)]">
              Update photos, pricing, stock levels, and technical attributes.
            </p>
          </div>
        </div>
      </div>

      {/* Unified Product Form with Variants */}
      <ProductForm
        initialData={initialData}
        isEdit={true}
        productId={id}
        existingImages={product.image_urls || []}
        existingVideo={product.video_url || null}
        onSubmit={handleSubmit}
        isLoading={isSubmitting}
        onCancel={() => router.push(`/dashboard/products/${id}`)}
      />
    </div>
  );
}
