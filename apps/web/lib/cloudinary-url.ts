/**
 * Lightweight Cloudinary URL optimizer that injects automatic format (`f_auto`),
 * quality (`q_auto:good`), and responsive width transforms into `res.cloudinary.com`
 * asset URLs without affecting non-Cloudinary or already-transformed URLs.
 */
export function cloudinaryImage(
  url: string | null | undefined,
  width: number,
  height?: number,
): string {
  if (!url) return '';
  const marker = '/image/upload/';
  const idx = url.indexOf(marker);
  if (idx === -1 || !url.includes('res.cloudinary.com')) return url;

  const prefix = url.slice(0, idx + marker.length);
  const rest = url.slice(idx + marker.length);

  // Skip if URL already carries explicit Cloudinary transformations before `v<digits>/` or asset path
  const firstSeg = rest.split('/')[0] || '';
  if (/(^|,)(w_|h_|f_|q_|c_)/.test(firstSeg)) {
    return url;
  }

  const transforms = height
    ? `f_auto,q_auto:good,w_${width},h_${height},c_fill,g_auto`
    : `f_auto,q_auto:good,w_${width},c_limit`;

  return `${prefix}${transforms}/${rest}`;
}

/**
 * Generates a lightweight first-frame poster image from a Cloudinary video URL
 * (`.../video/upload/v123/products/abc.mp4` -> `.../video/upload/so_0,f_auto,q_auto:good,w_480,c_limit/v123/products/abc.jpg`)
 * so cards never download multi-megabyte MP4 files on initial page load.
 */
export function cloudinaryVideoPoster(videoUrl: string | null | undefined, width = 480): string {
  if (!videoUrl) return '';
  const marker = '/video/upload/';
  const idx = videoUrl.indexOf(marker);
  if (idx === -1 || !videoUrl.includes('res.cloudinary.com')) return '';

  const prefix = videoUrl.slice(0, idx + marker.length);
  const rest = videoUrl.slice(idx + marker.length).replace(/\.(mp4|webm|mov|m4v)(\?.*)?$/i, '.jpg');

  return `${prefix}so_0,f_auto,q_auto:good,w_${width},c_limit/${rest}`;
}
