# Cloudflare Pages setup

- Build command: `npm run build`
- Build output directory: `dist`
- Framework preset: Vite
- Environment variable: `VITE_CLOUDINARY_CLOUD_NAME` (use the Cloudinary cloud name, not the placeholder)

The Cloudinary unsigned upload preset `m1at1qk3` is configured in the client. Keep its allowed formats restricted to JPEG, PNG, and WebP, and keep unique filenames enabled.

In Supabase Authentication URL Configuration, set the Site URL to `https://<project>.pages.dev` and add `https://<project>.pages.dev/**` plus local development (`http://localhost:5173/**`) to the redirect URL allow list. The password reset screen reads Supabase recovery tokens from the URL fragment.

The existing `request-password-reset` Edge Function sends branded recovery emails through Resend when its secrets are configured. Configure `RESEND_API_KEY`, `FROM_EMAIL` (a sender/domain verified with Resend), and `ADMIN_EMAIL`. For no-email accounts it sends the generated recovery link to the admin and keeps the request in the admin dashboard.

The branded Supabase Auth recovery template source is `supabase/templates/recovery.html`. Paste it into **Supabase Dashboard → Authentication → Email Templates → Reset Password** so Supabase's fallback email also uses the site branding.
