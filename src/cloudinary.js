import { CLOUDINARY_CLOUD_NAME, CLOUDINARY_UPLOAD_PRESET } from './config.js';

const MAX_BYTES_BEFORE_COMPRESS = 9.5 * 1024 * 1024; // 9.5 MB
const CLOUDINARY_HARD_LIMIT = 10 * 1024 * 1024; // 10 MB Cloudinary free tier max

const TRANSFORMS = {
  thumb: 'w_700,c_limit,f_auto,q_auto:best',
  full: 'f_auto,q_auto:best',
  zoom: 'f_auto,q_100',
  blur: 'w_40,e_blur:400,f_auto,q_auto'
};

/**
 * Validates that the selected file is a supported static image and NOT a GIF.
 * @param {File} file
 */
export function validateImageFile(file) {
  if (!file) {
    throw new Error('No file selected.');
  }
  const lowerName = (file.name || '').toLowerCase();
  const mime = (file.type || '').toLowerCase();

  if (mime === 'image/gif' || lowerName.endsWith('.gif')) {
    const err = new Error('GIF files are disabled. Please upload a JPEG, PNG, or WebP photo.');
    err.code = 'GIF_DISABLED';
    throw err;
  }

  const hasImageMime = mime.startsWith('image/');
  const hasSupportedExt = /\.(jpe?g|png|webp|avif|heic|heif|bmp|tiff?)$/i.test(lowerName);
  if (!hasImageMime && !hasSupportedExt) {
    throw new Error('Unsupported file type. Please choose a JPEG, PNG, or WebP image.');
  }
}

async function decodeImageSource(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return {
        width: bitmap.width,
        height: bitmap.height,
        draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
        cleanup: () => bitmap.close?.()
      };
    } catch {
      // Fallback to HTMLImageElement below
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image file.'));
      el.src = objectUrl;
    });
    return {
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
      cleanup: () => URL.revokeObjectURL(objectUrl)
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

function canvasToBlob(canvas, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      blob => (blob ? resolve(blob) : reject(new Error('Canvas compression failed.'))),
      'image/jpeg',
      quality
    );
  });
}

/**
 * Preserves files <= 9.5 MB untouched. Files > 9.5 MB are gently compressed/downscaled
 * on an HTML5 <canvas> at high quality (0.92) to stay safely under Cloudinary's 10 MB limit.
 * @param {File} file
 * @returns {Promise<File>}
 */
export async function prepareFileForCloudinary(file) {
  validateImageFile(file);

  if (file.size <= MAX_BYTES_BEFORE_COMPRESS) {
    return file;
  }

  const source = await decodeImageSource(file);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    source.cleanup();
    throw new Error('Browser canvas unavailable for image compression.');
  }

  try {
    let scale = 1;
    let blob = null;

    // Pass 1..5: Keep 0.92 quality, only downscaling gently if still > 9.5 MB
    for (let attempt = 0; attempt < 6; attempt++) {
      const targetW = Math.max(1, Math.round(source.width * scale));
      const targetH = Math.max(1, Math.round(source.height * scale));
      canvas.width = targetW;
      canvas.height = targetH;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.clearRect(0, 0, targetW, targetH);
      source.draw(ctx, targetW, targetH);

      blob = await canvasToBlob(canvas, 0.92);
      if (blob.size <= MAX_BYTES_BEFORE_COMPRESS) {
        break;
      }
      scale *= 0.85;
    }

    if (!blob || blob.size >= CLOUDINARY_HARD_LIMIT) {
      const err = new Error('Image remains larger than 10 MB after compression. Please choose a smaller photo.');
      err.code = 'SIZE_LIMIT';
      throw err;
    }

    const baseName = (file.name || 'photo').replace(/\.[^.]+$/, '');
    return new File([blob], `${baseName}.jpg`, {
      type: 'image/jpeg',
      lastModified: Date.now()
    });
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    source.cleanup();
  }
}

/**
 * Uploads an image directly from the browser to Cloudinary using unsigned preset m1at1qk3.
 * @param {File} rawFile
 * @returns {Promise<{ secureUrl: string, publicId: string }>}
 */
export async function uploadToCloudinary(rawFile) {
  if (!CLOUDINARY_CLOUD_NAME || CLOUDINARY_CLOUD_NAME === 'YOUR_CLOUDINARY_CLOUD_NAME') {
    throw new Error('Cloudinary Cloud Name is not configured. Set VITE_CLOUDINARY_CLOUD_NAME in .env or src/config.js.');
  }

  const fileToUpload = await prepareFileForCloudinary(rawFile);

  const formData = new FormData();
  formData.append('file', fileToUpload);
  formData.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);

  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(CLOUDINARY_CLOUD_NAME)}/image/upload`;
  const response = await fetch(endpoint, {
    method: 'POST',
    body: formData
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data?.secure_url) {
    throw new Error(data?.error?.message || `Cloudinary upload failed (${response.status}).`);
  }

  return {
    secureUrl: data.secure_url,
    publicId: data.public_id || ''
  };
}

/**
 * Rewrites a Cloudinary delivery URL using standardized, cache-friendly transformation strings.
 * Leaves non-Cloudinary (e.g. legacy) or blob/data URLs untouched.
 * @param {string} url
 * @param {'thumb' | 'full' | 'zoom' | 'blur'} variant
 * @returns {string}
 */
export function getCloudinaryUrl(url, variant = 'full') {
  if (!url || typeof url !== 'string') return url;
  if (url.startsWith('blob:') || url.startsWith('data:')) return url;
  if (!url.includes('res.cloudinary.com') || !url.includes('/upload/')) return url;

  const transform = TRANSFORMS[variant] || TRANSFORMS.full;
  const marker = '/upload/';
  const idx = url.indexOf(marker);
  if (idx === -1) return url;

  const prefix = url.slice(0, idx + marker.length);
  let rest = url.slice(idx + marker.length);

  // If URL already starts with one of our transform strings or another single transform segment before v1234/, strip it
  const segments = rest.split('/');
  if (segments.length > 1 && !/^v\d+$/.test(segments[0]) && (segments[0].includes('f_auto') || segments[0].includes('w_') || segments[0].includes('q_'))) {
    rest = segments.slice(1).join('/');
  }

  return `${prefix}${transform}/${rest}`;
}

let progressiveToken = 0;

/**
 * Loads an image with blur-up placeholder / CSS skeleton shimmer and zero layout shift.
 * @param {HTMLImageElement} imgEl
 * @param {HTMLElement | null} containerEl
 * @param {string | null} rawUrl
 * @param {{ variant?: 'thumb' | 'full' | 'zoom', eager?: boolean }} [opts]
 */
export function applyProgressiveImage(imgEl, containerEl, rawUrl, opts = {}) {
  if (!imgEl) return;
  const { variant = 'thumb', eager = false } = opts;
  const token = String(++progressiveToken);
  imgEl.dataset.loadToken = token;

  if (!rawUrl) {
    imgEl.removeAttribute('src');
    imgEl.classList.remove('is-img-loaded');
    if (containerEl) {
      containerEl.classList.remove('is-img-loading');
      containerEl.style.backgroundImage = '';
    }
    return;
  }

  const targetSrc = getCloudinaryUrl(rawUrl, variant);
  const blurSrc = getCloudinaryUrl(rawUrl, 'blur');
  const isCloudinary = blurSrc !== rawUrl && rawUrl.includes('res.cloudinary.com');

  imgEl.decoding = 'async';
  imgEl.loading = eager ? 'eager' : 'lazy';
  imgEl.classList.remove('is-img-loaded');

  if (containerEl) {
    containerEl.classList.add('is-img-loading');
    if (isCloudinary) {
      containerEl.style.backgroundImage = `url("${blurSrc}")`;
      containerEl.style.backgroundSize = 'cover';
      containerEl.style.backgroundPosition = 'center';
    } else {
      containerEl.style.backgroundImage = '';
    }
  }

  const finishLoad = () => {
    if (imgEl.dataset.loadToken !== token) return;
    imgEl.classList.add('is-img-loaded');
    if (containerEl) {
      containerEl.classList.remove('is-img-loading');
      containerEl.style.backgroundImage = '';
    }
  };

  imgEl.onload = finishLoad;
  imgEl.onerror = () => {
    if (imgEl.dataset.loadToken !== token) return;
    imgEl.classList.add('is-img-loaded');
    if (containerEl) {
      containerEl.classList.remove('is-img-loading');
      containerEl.style.backgroundImage = '';
    }
  };

  imgEl.src = targetSrc;
  if (imgEl.complete && imgEl.naturalWidth > 0) {
    finishLoad();
  }
}
