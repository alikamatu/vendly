import imageCompression from 'browser-image-compression';

const IMAGE_EXTENSION_RE = /\.(jpe?g|png|webp|gif|avif|heic|heif)$/i;
const HEIC_EXTENSION_RE = /\.(heic|heif)$/i;

/** Hard upper bound for a single photo after fallback so proxies never reject with 413. */
export const MAX_FALLBACK_IMAGE_BYTES = 8 * 1024 * 1024;
/** Skip re-compression at publish time if the photo was already materialized and compact. */
export const ALREADY_COMPACT_IMAGE_BYTES = 1_200_000;

export function isSelectableImageFile(file: File): boolean {
  if (file.type && file.type.startsWith('image/')) return true;
  return IMAGE_EXTENSION_RE.test(file.name || '');
}

function isHeicFile(file: File): boolean {
  const type = (file.type || '').toLowerCase();
  return type === 'image/heic' || type === 'image/heif' || HEIC_EXTENSION_RE.test(file.name || '');
}

function normalizeImageFilename(name: string, mime: string): string {
  const base = (name || 'photo').replace(/\.[^/.]+$/, '');
  if (mime === 'image/webp') return `${base}.webp`;
  if (mime === 'image/png') return `${base}.png`;
  return `${base}.jpg`;
}

/**
 * Eagerly reads a picked `File` into an in-memory `ArrayBuffer` and compresses it.
 *
 * On Android Chrome, `File` objects from the photo picker are lazy handles backed
 * by temporary `content://` URIs. If a seller spends minutes editing 20 items,
 * takes a phone call, or switches apps, Android can revoke those URIs — causing
 * `fetch()` to fail later with `TypeError: Failed to fetch` before leaving the device.
 * Materializing bytes immediately on selection completely eliminates stale handles.
 */
export async function materializeImageFile(
  file: File,
  opts?: { maxSizeMB?: number; maxWidthOrHeight?: number; fileType?: string },
): Promise<File> {
  // 1. Detach from Android content:// URI by copying raw bytes into memory right away.
  let rawBytes: ArrayBuffer;
  try {
    rawBytes = await file.arrayBuffer();
  } catch (err) {
    const unreadable = new Error(
      'This photo could not be read from your device. Please select it again.',
    ) as Error & { code?: string; cause?: unknown };
    unreadable.code = 'ERR_FILE_UNREADABLE';
    unreadable.cause = err;
    throw unreadable;
  }

  if (rawBytes.byteLength === 0) {
    const emptyErr = new Error('Selected photo is empty. Please choose another image.') as Error & {
      code?: string;
    };
    emptyErr.code = 'ERR_FILE_UNREADABLE';
    throw emptyErr;
  }

  let workingFile = new File([rawBytes], file.name || 'photo.jpg', {
    type: file.type || 'image/jpeg',
    lastModified: file.lastModified || Date.now(),
  });

  // 2. Convert Apple / Samsung HEIC/HEIF photos to JPEG before compression.
  if (isHeicFile(workingFile)) {
    try {
      const heic2any = (await import('heic2any')).default;
      const converted = await heic2any({
        blob: workingFile,
        toType: 'image/jpeg',
        quality: 0.85,
      });
      const finalBlob = Array.isArray(converted) ? converted[0] : converted;
      const convertedBytes = await finalBlob.arrayBuffer();
      workingFile = new File(
        [convertedBytes],
        normalizeImageFilename(workingFile.name, 'image/jpeg'),
        { type: 'image/jpeg' },
      );
    } catch {
      // Fall through — browser-image-compression or Cloudinary may still handle it.
    }
  }

  // 3. Compress to a fast, mobile-friendly size while keeping crisp product detail.
  const targetMaxSizeMB = opts?.maxSizeMB ?? 0.9;
  const targetMaxDimension = opts?.maxWidthOrHeight ?? 1600;
  const targetMime = opts?.fileType ?? 'image/jpeg';

  try {
    const compressed = await imageCompression(workingFile, {
      maxSizeMB: targetMaxSizeMB,
      maxWidthOrHeight: targetMaxDimension,
      useWebWorker: false,
      fileType: targetMime,
      initialQuality: 0.84,
    });
    const compressedBytes = await compressed.arrayBuffer();
    const mime = compressed.type || targetMime;
    return new File([compressedBytes], normalizeImageFilename(workingFile.name, mime), {
      type: mime,
    });
  } catch {
    // Fallback to the already-materialized in-memory bytes (never the stale picker handle).
    if (workingFile.size > MAX_FALLBACK_IMAGE_BYTES) {
      const tooLarge = new Error(
        'This photo is too large to process on your device. Try a smaller photo or screenshot.',
      ) as Error & { code?: string };
      tooLarge.code = 'ERR_IMAGE_TOO_LARGE';
      throw tooLarge;
    }
    return workingFile;
  }
}

/**
 * Detaches a selected video file from Android's temporary content:// URI by copying
 * its bytes into an in-memory File immediately on selection.
 */
export async function materializeVideoFile(file: File): Promise<File> {
  try {
    const bytes = await file.arrayBuffer();
    if (bytes.byteLength === 0) {
      throw new Error('Selected video is empty.');
    }
    return new File([bytes], file.name || 'video.mp4', {
      type: file.type || 'video/mp4',
      lastModified: file.lastModified || Date.now(),
    });
  } catch (err) {
    const unreadable = new Error(
      'This video could not be read from your device. Please select it again.',
    ) as Error & { code?: string; cause?: unknown };
    unreadable.code = 'ERR_FILE_UNREADABLE';
    unreadable.cause = err;
    throw unreadable;
  }
}

export function isTransientUploadError(err: unknown): boolean {
  if (!err) return false;
  const e = err as { status?: number; code?: string; name?: string; message?: string };
  if (e.code === 'ERR_FILE_UNREADABLE' || e.code === 'ERR_IMAGE_TOO_LARGE') {
    return false;
  }
  if (typeof e.status === 'number') {
    return e.status === 0 || e.status === 408 || e.status === 429 || e.status >= 502;
  }
  const msg = (e.message || '').toLowerCase();
  if (
    e.name === 'TypeError' ||
    e.name === 'AbortError' ||
    msg.includes('failed to fetch') ||
    msg.includes('load failed') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('connection') ||
    msg.includes('timeout')
  ) {
    return true;
  }
  return false;
}

export function formatUploadErrorMessage(err: unknown): string {
  const e = err as { status?: number; code?: string; message?: string };
  if (e?.code === 'ERR_FILE_UNREADABLE' || e?.code === 'ERR_IMAGE_TOO_LARGE') {
    return e.message || 'One of your photos could not be read. Re-select it and try again.';
  }

  const raw = (e?.message || '').trim();
  const lower = raw.toLowerCase();

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return "You're offline. Reconnect to the internet and tap Retry failed.";
  }

  if (
    lower === 'failed to fetch' ||
    lower === 'load failed' ||
    lower.includes('networkerror') ||
    lower.includes('network request failed')
  ) {
    return 'Connection dropped while uploading. Check your signal and tap Retry failed.';
  }

  if (e?.status === 413) {
    return 'Photos or video are too large to upload. Try removing a photo or using a shorter video.';
  }

  if (e?.status === 401) {
    return 'Your session expired. Sign in again — your draft is saved.';
  }

  return raw || 'Failed to upload product. Please tap Retry failed.';
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function waitForOnline(timeoutMs = 5000): Promise<void> {
  if (typeof window === 'undefined' || typeof navigator === 'undefined' || navigator.onLine) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const onOnline = () => {
      clearTimeout(timer);
      window.removeEventListener('online', onOnline);
      resolve();
    };
    const timer = setTimeout(() => {
      window.removeEventListener('online', onOnline);
      resolve();
    }, timeoutMs);
    window.addEventListener('online', onOnline, { once: true });
  });
}

export interface RetryOutcome<T> {
  value: T;
  attempts: number;
  hadTransientFailure: boolean;
}

export async function uploadWithRetry<T>(
  fn: (attempt: number) => Promise<T>,
  opts?: {
    maxAttempts?: number;
    baseDelaysMs?: number[];
    onRetry?: (attempt: number, delayMs: number, err: unknown) => void;
  },
): Promise<RetryOutcome<T>> {
  const maxAttempts = opts?.maxAttempts ?? 3;
  const delays = opts?.baseDelaysMs ?? [1400, 3200];
  let hadTransientFailure = false;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const value = await fn(attempt);
      return { value, attempts: attempt, hadTransientFailure };
    } catch (err) {
      lastError = err;
      const transient = isTransientUploadError(err);
      if (transient) {
        hadTransientFailure = true;
      }
      if (!transient || attempt >= maxAttempts) {
        const enriched =
          err instanceof Error
            ? Object.assign(err, {
                uploadAttempts: attempt,
                hadTransientFailure,
              })
            : err;
        throw enriched;
      }
      const baseDelay = delays[attempt - 1] ?? 3200;
      const jitter = Math.round(Math.random() * 400);
      const delayMs = baseDelay + jitter;
      opts?.onRetry?.(attempt, delayMs, err);
      await waitForOnline(5000);
      await sleep(delayMs);
    }
  }

  throw lastError;
}

/**
 * Best-effort Screen Wake Lock so mobile devices don't dim/suspend Chrome
 * mid-batch while uploading multiple products over cellular data.
 */
export async function acquireUploadWakeLock(): Promise<() => void> {
  if (typeof navigator === 'undefined') return () => {};
  const wakeLockApi = (
    navigator as Navigator & {
      wakeLock?: { request?: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    }
  ).wakeLock;
  if (!wakeLockApi?.request) return () => {};

  try {
    const sentinel = await wakeLockApi.request('screen');
    return () => {
      sentinel.release().catch(() => {});
    };
  } catch {
    return () => {};
  }
}
