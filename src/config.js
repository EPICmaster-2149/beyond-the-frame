// Central frontend configuration (also supports Vite env variables for Cloudflare Pages)
export const CLOUDINARY_CLOUD_NAME =
  (import.meta.env.VITE_CLOUDINARY_CLOUD_NAME || 'YOUR_CLOUDINARY_CLOUD_NAME').trim();

export const CLOUDINARY_UPLOAD_PRESET =
  (import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET || 'm1at1qk3').trim();

export const ADMIN_SUPPORT_EMAIL = 'epicmaster2149@gmail.com';
