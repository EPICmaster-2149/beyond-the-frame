import { CLOUDINARY_CLOUD_NAME, CLOUDINARY_UPLOAD_PRESET } from './config.js';

const MAX_UPLOAD_BYTES = 9.5 * 1024 * 1024;
const CLOUDINARY_UPLOAD_LIMIT = 10 * 1024 * 1024;

export function getCloudinaryUrl(url, variant = 'full') {
  if (!url || typeof url !== 'string') return url;
  const match = url.match(/^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(.*)$/i);
  if (!match) return url;
  const transforms = variant === 'thumb'
    ? 'w_700,c_limit,f_auto,q_auto:best'
    : variant === 'inspect'
      ? 'f_auto,q_100'
      : 'w_1600,c_limit,f_auto,q_auto:best';
  const tail = match[2].replace(/^(?:(?:w_\d+|h_\d+|c_[^,/]+|f_[^,/]+|q_[^,/]+|e_[^,/]+),?)+\//, '');
  return `${match[1]}${transforms}/${tail}`;
}

function fileToImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => { URL.revokeObjectURL(url); resolve(image); };
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('This image could not be opened.')); };
    image.src = url;
  });
}

function canvasBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Image compression failed.')), type, quality));
}

export async function prepareUploadFile(file, maxBytes = MAX_UPLOAD_BYTES) {
  if (file.size <= maxBytes) return file;
  const image = globalThis.createImageBitmap ? await createImageBitmap(file) : await fileToImage(file);
  let width = image.width;
  let height = image.height;
  const canvas = document.createElement('canvas');
  const type = file.type === 'image/png' ? 'image/webp' : 'image/jpeg';
  for (let attempt = 0; attempt < 12; attempt++) {
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Your browser could not prepare this image.');
    context.drawImage(image, 0, 0, width, height);
    const blob = await canvasBlob(canvas, type, 0.92);
    if (blob.size <= maxBytes) {
      if ('close' in image) image.close();
      return new File([blob], file.name.replace(/\.[^.]+$/, '') + (type === 'image/webp' ? '.webp' : '.jpg'), { type, lastModified: Date.now() });
    }
    width = Math.max(1, Math.floor(width * 0.88));
    height = Math.max(1, Math.floor(height * 0.88));
  }
  if ('close' in image) image.close();
  throw new Error('This photo is too large to prepare for upload. Please choose a smaller image.');
}

export async function uploadToCloudinary(file) {
  if (!CLOUDINARY_CLOUD_NAME || CLOUDINARY_CLOUD_NAME === 'YOUR_CLOUDINARY_CLOUD_NAME') {
    throw new Error('Cloudinary is not configured. Set VITE_CLOUDINARY_CLOUD_NAME in .env.local first.');
  }
  if (!file?.type?.startsWith('image/')) throw new Error('Choose a supported image file. GIF uploads are disabled.');
  if (file.type === 'image/gif') throw new Error('GIF uploads are disabled. Choose a JPEG, PNG, or WebP image.');

  const uploadFile = await prepareUploadFile(file);
  if (uploadFile.size > CLOUDINARY_UPLOAD_LIMIT) throw new Error('This photo exceeds the 10 MB upload limit.');
  const form = new FormData();
  form.append('file', uploadFile);
  form.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);
  const response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(CLOUDINARY_CLOUD_NAME)}/image/upload`, { method: 'POST', body: form });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.error?.message || `Cloudinary upload failed (${response.status}).`);
  if (!payload.secure_url || !payload.public_id) throw new Error('Cloudinary returned an incomplete upload result.');
  return { secureUrl: payload.secure_url, publicId: payload.public_id };
}

export function applyProgressiveImage(img, wrapper, url, { variant = 'full', eager = false } = {}) {
  if (!img || !url) return;
  img.decoding = 'async';
  img.loading = eager ? 'eager' : 'lazy';
  if (eager) img.fetchPriority = 'high';
  const fullSrc = getCloudinaryUrl(url, variant);
  const done = () => wrapper?.classList.remove('is-img-loading');
  if (img.src === fullSrc && img.complete && img.naturalWidth > 0) {
    done();
    return;
  }
  wrapper?.classList.add('is-img-loading');
  img.addEventListener('load', done, { once: true });
  img.addEventListener('error', done, { once: true });
  // Request the final standardized variant directly; a separate blur-up request
  // adds another network round trip and another Cloudinary transformation.
  img.src = fullSrc;
  if (img.complete && img.naturalWidth > 0) done();
}
