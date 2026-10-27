// Uploaded images become data URLs on the element itself. Designs are kept
// in sessionStorage (~5 MB per tab) until server-side asset storage lands
// (Phase 4), so images are downscaled and re-encoded first.

const MAX_SIDE = 1600;
const QUALITY = 0.85;
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml'];

function readAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('This file could not be read as an image.'));
    img.src = src;
  });
}

// → { src, width, height, name }
export async function fileToImage(file) {
  if (!IMAGE_TYPES.includes(file.type)) throw new Error(`${file.name} isn't a supported image (PNG, JPG, WebP, GIF or SVG).`);
  const original = await readAsDataURL(file);
  const img = await loadImage(original);
  const w = img.naturalWidth || 800;
  const h = img.naturalHeight || 600;
  // SVG and GIF keep their original data (vector / animation).
  if (file.type === 'image/svg+xml' || file.type === 'image/gif') return { src: original, width: w, height: h, name: file.name };
  const scale = Math.min(1, MAX_SIDE / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  const type = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
  let src = canvas.toDataURL(type, QUALITY);
  // A PNG photo can still be huge; fall back to JPEG when that's much smaller.
  if (type === 'image/png' && src.length > 1_500_000) src = canvas.toDataURL('image/jpeg', QUALITY);
  return { src, width: canvas.width, height: canvas.height, name: file.name };
}

// Size an image to fit a box while keeping its aspect ratio.
export function fitSize(width, height, max = 480) {
  const s = Math.min(1, max / Math.max(width, height));
  return { width: Math.round(width * s), height: Math.round(height * s) };
}
