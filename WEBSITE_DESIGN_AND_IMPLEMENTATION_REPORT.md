# Beyond The Frame — Design and Implementation Report

## 1. Executive summary

**Beyond The Frame** is a dark, photography-first contest web application. It is implemented as a client-rendered single-page application (SPA): the browser loads one HTML document, then JavaScript switches between the public home page, participant dashboard, administrator panel, password-reset page, and photo browser without a conventional multi-page router.

The visual concept is deliberately cinematic rather than corporate: a fixed full-screen photograph sits behind a dark semi-transparent “folder” sheet; strong white headings and a restrained yellow accent provide contrast; photographs are the central content. The participant journey is: discover contest → register or log in → optionally upload an avatar → prepare up to six photo entries → categorize and save them → appear in the public daily gallery. The administration journey supports participant review, enlarged image inspection, deletion, account-detail changes, reset-request handling, and IP bans.

The browser UI uses plain HTML, CSS, and ES modules, built by Vite. Supabase provides authentication, Postgres data, row-level access policies, RPC functions, and an Edge Function. Cloudinary is responsible for image upload, transformation, and delivery.

## 2. Technology and project structure

| Area | Implementation | Purpose |
| --- | --- | --- |
| Build/dev tooling | Vite 6 | Local development and production bundling to `dist/` |
| UI | Static `index.html`, `src/style.css`, `src/main.js` | Markup, responsive visual design, behavior/state |
| Fonts | Google Fonts: Outfit, Plus Jakarta Sans, JetBrains Mono | Display headings, normal text, technical/countdown/IP text |
| Authentication/database | Supabase JS v2 + Postgres | User accounts, profiles, submissions, likes, policies and RPC calls |
| Server-side privileged code | Supabase Edge Function (Deno) | Administrator-controlled account edits |
| Image service | Cloudinary unsigned upload API | Stores uploads and delivers resized/optimized image variants |
| Hosting guidance | Cloudflare Pages | Static deployment, headers, environment configuration |

### Source layout

* `index.html` is the complete semantic screen skeleton, including all views, popups, navigation, dashboard and footer.
* `src/main.js` (2,238 lines) is the application controller. It manages DOM state, API requests, form validation, gallery interaction and session events.
* `src/style.css` (2,608 lines) owns the theme, responsive rules, animation and component presentation.
* `src/config.js` contains public client configuration: Cloudinary cloud name environment variable, unsigned preset, support email, and optional Instagram URL.
* `src/supabase.js` creates the Supabase client and persists/refreshes sessions in `localStorage`.
* `src/cloudinary.js` validates/compresses uploads and standardizes delivered image URLs.
* `schema.sql` is the baseline database schema. `supabase/migrations/` layers later changes, including likes and the final daily-selection function.
* `supabase/functions/admin-update-profile/index.ts` is the deployed privileged administrative endpoint source.
* `public/_headers` sets security-related response headers and cache behavior for Cloudflare Pages.

There is no React, Vue, component library, CSS framework, or server-rendered template layer. UI components are represented by HTML elements plus CSS class names; dynamic pieces are created with DOM APIs in `main.js`.

## 3. Visual and interaction design

### 3.1 Design system

The CSS begins with reusable design tokens. The foundation is a navy-black palette: `#000814` (void), `#0f1622` (charcoal cards), navy/sapphire blues, white text, muted blue-gray secondary text, and yellow (`#ffc300`, brighter `#ffd60a`) as the sole high-attention accent. Border radii are standardized at 8, 14, 22, and fully rounded pill values.

Typography deliberately separates roles:

* **Outfit** is the heavy display face used for hero words, headings, and emphasis.
* **Plus Jakarta Sans** is the readable interface/body font.
* **JetBrains Mono** marks technical information such as the countdown, IP data, and labels.

The site uses flat matte surfaces, pale borders, drop shadows where depth is useful, and avoids neon/glass-heavy styling. `box-sizing: border-box`, font smoothing, clipped horizontal overflow, smooth scrolling, and a shared `.hidden { display: none !important; }` utility establish the base behavior.

### 3.2 Home page composition

The home view is layered rather than a sequence of ordinary blocks:

1. A fixed `<picture>` selects a dedicated mobile (`hero-bg-mobile.jpg`) or desktop (`hero-bg-desktop.jpg`) hero photograph. It loads eagerly at high priority because it is the first visual impression.
2. A dark vignette/shade is layered over it so text stays legible.
3. The fixed navigation bar sits above the image with a short slide-down entrance.
4. A fixed hero text layer presents “Welcome to the CONTEST”, then rotates the large word through **CONTEST**, **Photography**, and **Creativity** every three seconds.
5. A spacer establishes the initial hero-height scroll area. Once the user scrolls, a semi-transparent folder-like overlay visually covers the hero. Its curved tab is made from CSS elements plus a small inline SVG curve, not an image asset.

This layering creates a magazine/editorial feel: the opening image behaves like a cover, then the content appears as an organized dossier placed over it.

The hero’s primary button is intentionally context-sensitive. For anonymous visitors it says **Participate** and opens registration; for authenticated visitors it becomes **Dashboard**. The optional Instagram floating button is disabled by default because `CONTEST_INSTAGRAM_URL` is empty; it becomes a secure external link only when configured.

### 3.3 Navigation and section feedback

The navigation contains a brand logo, radio-backed Home/About/Rules/Dashboard controls, a moving pill indicator, and either a custom login control or the logged-in user avatar. Radio inputs hold selection state; JavaScript measures the active label at runtime and positions/scales the indicator to 65% of that label’s width. It recalculates after resize and after fonts finish loading, preventing a misaligned indicator caused by late font metrics.

The app does not change URLs for Home/About/Rules. Instead, it uses `scrollIntoView({ behavior: 'smooth' })`. An `IntersectionObserver` watches the About and Rules sections and updates the selected navigation item while the user scrolls. Dashboard access is protected at the UI level: attempting it while signed out opens the login modal.

### 3.4 Public content, gallery, and rules

The folder overlay includes, in order:

* **Submissions** — a daily ten-photo coverflow.
* **What is this?** — explanation of the one-month submission period and voting phase.
* **Submission clock** — days/hours/minutes/seconds display.
* **Rules and guidelines** — categories, the “three categories/two images each” requirement, profile photo note, content/editing/AI/account rules.
* **Contributors** — three outbound Instagram cards for the co-developer, developer and admin.
* A branded footer.

Large faint watermark words behind each section heading add depth without competing with the smaller foreground title. Contributor cards use staggered placement and reveal animation; an `IntersectionObserver` adds the reveal class only once the group enters view. Each image has real `alt` text and lazy decoding/loading.

The category explanation is progressively disclosed. The **Categories** button carries `aria-expanded`, controls a `hidden` panel, and toggles without injecting unsafe HTML. This keeps the rules compact on mobile while still exposing the detailed meanings of Nature, Astrophotography, Urban style, Miniature, Structure, and Portraits.

### 3.5 Motion and responsive behavior

Motion supports hierarchy rather than being purely decorative: navigation slides in, hero text enters then cycles, the CTA appears after the headline, cards and modal views use short translation/opacity transitions, and the countdown digits get a brief tick state only when values change. `prefers-reduced-motion: reduce` has a CSS override to suppress animations for users who request it.

Mobile is a first-class target. The stylesheet includes breakpoints around 640px, 599px, and 390px, uses `clamp()` for scalable text, responsive `svh` measurements, wrapping controls, stacked content, and touch-friendly hit targets. Touch/pen input triggers the same short button treatment that mouse users see on hover, so interactions do not depend on hover capability.

## 4. Public gallery and photo viewer logic

### Daily selection

On startup, `initMainPhotoGallery()` asks Supabase for `get_daily_random_photos()`. The final migration chooses up to ten submissions by sorting `md5(submission_id + Asia/Kolkata date)` and taking the first ten. This is deterministic for everyone on the same day, rotates tomorrow without a scheduler, avoids duplicated files, and does not expose submission owner IDs in the returned record.

If that RPC is unavailable—for example, when previewing against an older database—the browser has a functional fallback: it fetches up to 100 submissions, produces a day-salted JavaScript score, sorts them, and displays ten. The fallback keeps previews usable but is not the preferred production privacy boundary because it reads the submissions table directly.

### Coverflow

The gallery is built dynamically rather than present in the original HTML. Each record creates a button card containing an optimized Cloudinary thumbnail and photo title. The active index is circular. For each card, `cardTransform()` calculates an x/y/z offset, 3D rotation, scale and opacity based on its shortest distance from the focused card. This produces an arced coverflow, not a flat horizontal slider.

It supports arrow controls, keyboard left/right navigation when focused, horizontal swipe gestures, click-to-open, automatic movement every 4.8 seconds, hover/focus pause, user-interaction pause then seven-second resume, and document-visibility pause. Cards beyond five positions are hidden and lose pointer events, limiting visual clutter and accidental interaction.

### Full photo browser and likes

Opening a card switches to a dedicated photo-browser region. It preserves the origin (home/dashboard/admin) and home scroll position so closing returns the visitor where they started. Users can move through photos with arrows, swipe, keyboard arrows, and category filtering. The viewer uses a bottom drawer for title, category, description and a heart control.

The browser knows whether an image was declared landscape. Such files are rotated 90° in the displayed visual treatment, then `fitPostImage()` calculates dimensions against swapped axes so the rotated photograph stays inside the viewer frame. This is a presentation choice; the stored asset itself is not rewritten.

Likes are per user per submission. The heart prompts unauthenticated visitors to sign in; otherwise it inserts or deletes the `(submission_id, user_id)` pair. The primary key on `submission_likes` is the enforcement mechanism that prevents one account from liking the same image twice. Counts are fetched via a security-definer RPC for the owner dashboard and administrator view, while public daily gallery records omit totals.

## 5. Authentication, sessions, and recovery

### Registration and login

The authentication modal has Register, Login, and Forgot Password states. Registration checks username availability through `check_username_available`, requires at least three username characters, matching passwords, and a six-character minimum password. Email is optional. If absent, the app creates a synthetic `username@contest.local` email to satisfy Supabase Auth; metadata records whether a real recovery email was supplied.

Sign-up sends username and real-email metadata to Supabase. Database triggers confirm the new account and create/update the corresponding `profiles` row. If the sign-up response has no session, the UI tries a normal password sign-in before asking the user to log in manually.

Login accepts either an email or a username. A username is resolved to its email through `get_email_by_username`; the resolved email is then passed to `signInWithPassword`. The client persists sessions in local storage, refreshes tokens, detects recovery tokens in the URL, and responds to Supabase `onAuthStateChange` events. The UI swaps Login for a profile avatar/initial and resets transient six-slide state when the session ends.

### Password reset

The UI calls an Edge Function named `request-password-reset`, passing a redirect URL whose hash indicates the reset view. Deployment notes describe its intended behavior: real-email users get a branded recovery email; accounts without a real email create an administrator-handled request. If a recovery event/hash is detected, the SPA shows a New Password form; `supabase.auth.updateUser` submits the replacement password.

The repository contains the branded HTML recovery template and deployment instructions, but it does **not** contain the source for the referenced `request-password-reset` Edge Function or schema for `password_reset_requests`. Those are therefore external/deployed dependencies, not fully reproducible from this checkout alone.

## 6. Participant dashboard and submission rules

The dashboard is a six-slot submission workspace. The six slots represent the advertised maximum: three categories, two photographs in each. It is not a generic unlimited uploader.

Each slot maintains client state with the following concepts: local source file/object URL, persisted image URL/path/public ID, category, colour-graded flag, landscape/portrait selection, title, description, and saved status. Server rows are keyed by `(user_id, slot)`, so saving a slot performs an upsert rather than accidentally creating duplicates.

### Upload flow

1. User selects JPEG, PNG or WebP. GIF is rejected before uploading.
2. The app creates a local object URL for an immediate preview, so the UI does not wait for the network.
3. The user selects a category, states layout, marks colour grading if applicable, enters a required title and optional description.
4. Before saving/advancing, the browser validates: photo exists, category exists, layout was explicitly chosen, title is non-empty, no category has more than two photos, and no more than three distinct categories are chosen.
5. New images are uploaded to Cloudinary; metadata plus the returned secure URL/public ID are saved into Supabase.
6. Object URLs are revoked after use to avoid holding browser memory unnecessarily.

Moving to a next slot validates the current slot and triggers a background autosave when needed. Explicit Save provides feedback and disables itself during the operation; Delete removes the submission row for that user/slot and clears the local state. Existing submissions are read in slot order and repopulate the six client slots when the dashboard opens.

### Avatar flow

Avatar upload follows the same media policy and Cloudinary pipeline. It previews immediately, saves `avatar_url` and `cloudinary_public_id` in `profiles`, updates the dashboard header and the navigation avatar, and restores the old visual if the upload/database operation fails.

## 7. Image delivery and performance design

Cloudinary upload logic checks configuration, permits only image files, explicitly rejects GIF, and limits uploaded files to 10 MB. Files larger than 9.5 MB are client-compressed: a canvas progressively reduces width/height by 12% per attempt, up to twelve attempts, retaining JPEG at quality 0.92 or converting PNG to WebP. It returns a new `File` once it falls under the limit; otherwise it explains that a smaller source is needed.

Cloudinary display URLs are transformed at request time:

* **Thumbnail:** `w_700,c_limit,f_auto,q_auto:best`
* **Full:** `f_auto,q_auto:best`
* **Inspection:** `f_auto,q_100`

`applyProgressiveImage()` marks a wrapper loading, uses async image decoding, controls lazy/eager loading, and clears the loading state on either success or error. The result is lower transferred payload for galleries while preserving a high-quality inspection path. Hero/logo assets are local and eager; contributor and most gallery images are lazy.

The production build was run successfully: Vite transformed 50 modules and generated the HTML, CSS, JavaScript and hashed image assets in `dist/`. The generated JavaScript is about 282.54 kB before gzip (75.05 kB gzip); CSS is about 58.31 kB before gzip (11.63 kB gzip).

## 8. Data model and database logic

### Core tables

| Table | Key fields | Role |
| --- | --- | --- |
| `profiles` | Auth user ID, unique username/email, avatar fields, IP, timestamps | Public identity/profile record, one-to-one with `auth.users` |
| `submissions` | UUID, user ID, slot 1–6, image metadata, category, grading/layout, title/description | Contest photographs; unique `(user_id, slot)` preserves six-position dashboard model |
| `submission_likes` | `(submission_id, user_id)` primary key | One like per signed-in person per photo |
| `banned_ips` | Unique IP, who banned it, date, notes | IP-block list shown in administration |
| `daily_photo_batches` | Historical migration-only cache table | Created/changed/removed by migrations; final implementation removes it in favour of deterministic selection |

The schema also defines indexes for lowercased username/email lookups, user/submission access, category and recent-submission querying. Timestamp triggers update `updated_at` before profile/submission changes.

### Database functions and triggers

* A before-insert Auth trigger confirms new accounts for immediate access.
* An after-insert Auth trigger derives a username from metadata/email and creates the profile row.
* `get_email_by_username()` supports username-or-email login.
* `check_username_available()` validates the 3–30 character length before checking a case-insensitive duplicate.
* `get_daily_random_photos()` is the final daily public-gallery selector and uses Asia/Kolkata’s calendar date.
* `get_submission_like_counts(uuid[])` returns aggregate counts for requested IDs.

The `description` decoder in the client also recognizes an older JSON-packed metadata format, while newly saved entries use separate `title` and `description` columns. This backward-compatibility code allows legacy records to continue displaying correctly.

## 9. Administration and abuse controls

Admins are recognized in the browser by a fixed lowercase username allow-list: `epicmaster__`, `kimi_admin`, and `zenwarrior_admin`. Admin users are redirected from the normal dashboard to the Admin Panel, which has Participants, Abuse, and Notifications tabs.

The Participants tab queries submissions joined to profiles, also fetches profiles with no submissions, groups results by account, and renders user cards with avatars, copyable IP addresses, non-synthetic emails, photo thumbnails, titles/categories, like totals, a photo viewer, and deletion controls. The Notifications tab renders reset requests when the external table/function is available; reset links can be copied and requests dismissed.

The Abuse tab supports account edits, IP banning and unbanning. At login/page load the browser asks ipify for the visitor’s public IP, stores it on the profile after login, and checks it against `banned_ips`. A match creates a full-screen restriction overlay and disables/blurs main content. Unban history is client-local only (`localStorage`) after the actual database row is deleted.

The `admin-update-profile` Edge Function is stronger than a browser-only check: it requires POST, authenticates the caller from the Authorization header, loads the caller’s profile with a service-role client, checks the server-side allow-list, forbids editing admin/self accounts, validates inputs, checks username/email conflicts, updates Supabase Auth and the profile table, and attempts to restore the Auth record if profile persistence fails. CORS permits the app to call it from the frontend.

## 10. Security, privacy, and deployment configuration

Supabase Row Level Security is enabled for profiles, submissions, likes, and banned IPs. Individual users may create/update/delete only records tied to `auth.uid()` for profiles/submissions/likes. Public selection is deliberately anonymous: the final gallery RPC emits photo metadata, not `user_id` or profile information. The daily rotation uses Asia/Kolkata consistently in SQL and browser fallback logic.

Cloudflare response headers request no MIME sniffing, a strict-origin referrer policy, and disable camera/microphone/geolocation. HTML is configured not to cache; versioned `/assets/` files get long immutable caching. Vite production output has no source maps and CSS minification is enabled.

### Important implementation observations

This is a description of the code as supplied, not a certification that it is production-secure. A few source-level facts deserve attention before public deployment:

* The baseline `banned_ips` policies allow any authenticated user to insert/delete bans, although the UI exposes those controls only to admins. The database policies should independently check an administrator role/claim.
* The baseline `profiles` and `submissions` SELECT policies are public. The final gallery RPC minimizes public author data, but direct table access can still expose fields allowed by those policies. If privacy is required, restrict the direct policies and expose narrowly scoped RPCs/views.
* Admin recognition is hard-coded by username in both client and Edge Function. A dedicated server-enforced role/claim is more maintainable and less error-prone.
* IP collection depends on a third-party IP lookup and is personal data in some jurisdictions; it should be disclosed in a privacy notice, purpose-limited, and protected.
* Cloudinary uses an unsigned client-side preset by design. Its Cloudinary-side policy must stay narrowly restricted to JPEG/PNG/WebP, suitable size limits, and safe destination controls, as the deployment document notes.
* Migrations supersede parts of `schema.sql`; deployment should apply them in order so `get_daily_random_photos`, likes, and the final schema state match the frontend.

## 11. Accessibility and usability measures

The markup includes a language declaration, viewport setup, logical `<header>`, `<main>`, `<section>`, `<nav>`, `<footer>`, heading hierarchy, form labels/placeholder intent, image alt text, `aria-label`s on icon controls, `aria-live` on hero text/loaders, `aria-modal` on dialogs, keyboard Escape closing for modals/lightboxes/browser, and keyboard support for gallery navigation. Inputs use appropriate autocomplete attributes. Button disabled states and loading/toast/error messages provide operational feedback.

There are areas that could be strengthened: visible focus styles should be checked across all custom controls, modal focus trapping is not implemented, the login control is a styled `div` with a button role rather than a native `<button>`, and the initial submission countdown is per-browser local storage rather than a shared contest deadline. These are implementation characteristics worth addressing if the site moves from an event prototype to a public production service.

## 12. End-to-end logic map

```text
Visitor
  → fixed hero / navigation / contest information
  → Register or Login
      → Supabase Auth
      → auth trigger creates profile
      → session updates UI
  → Participant dashboard
      → client validates six-slot / 3-category / 2-per-category rules
      → Cloudinary uploads image or avatar
      → Supabase profiles/submissions upsert
  → Daily showcase
      → Supabase daily deterministic RPC (Asia/Kolkata date)
      → dynamic coverflow → photo browser → optional signed-in like

Administrator
  → server-checked admin username
  → participant/review data, reset notices, abuse controls
  → privileged account edits via Edge Function
```

## 13. How it is built and deployed

Run `npm run dev` for Vite development or `npm run build` for the production `dist/` output. Cloudflare Pages should use `npm run build` and publish `dist`. `VITE_CLOUDINARY_CLOUD_NAME` must be configured in the hosting environment. Supabase Auth must allow the deployed Pages URL and the local `http://localhost:5173/**` redirect URL, because recovery URLs return to the SPA hash route. The branded reset template in `supabase/templates/recovery.html` is intended to be pasted into Supabase Auth’s reset-password email configuration.

In short, the implementation uses a deliberately lightweight frontend architecture with most complexity concentrated in one well-commented controller file, while Supabase and Cloudinary handle the persistent/authenticated/media parts of the product.
