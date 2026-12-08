import { supabase } from './supabase.js';
import { ADMIN_SUPPORT_EMAIL, CLOUDINARY_CLOUD_NAME, CLOUDINARY_UPLOAD_PRESET, CONTEST_INSTAGRAM_URL } from './config.js';
import { uploadToCloudinary, prepareUploadFile, applyProgressiveImage } from './cloudinary.js';

/* ==========================================================================
   APP STATE
   ========================================================================== */
let currentUser    = null;
let currentProfile = null;
const SUBMISSION_BACKUP_BUCKET = 'submission-backups';

// 6-slot submission state (3 categories x 2 photos each)
// imagePath/avatarPath remain available only for legacy Supabase objects.
// cloudinaryPublicId is used for newly uploaded assets.
const SLIDE_COUNT = 6;
let slides        = Array.from({ length: SLIDE_COUNT }, () => createEmptySlide());
let currentSlide  = 0;  // 0-indexed

function createEmptySlide() {
  return { file: null, localUrl: null, imageUrl: null, imagePath: null, cloudinaryPublicId: null, category: null, isColorGraded: false, isLandscape: false, layoutSelected: false, title: '', description: '', saved: false };
}

function decodeSubmissionMeta(raw, explicitTitle = '') {
  const savedTitle = (explicitTitle || '').trim();
  if (!raw) return { title: savedTitle, description: '' };
  if (raw.startsWith('TITLE:')) {
    const rest = raw.slice(6);
    const sepIdx = rest.indexOf('\n---\n');
    if (sepIdx !== -1) {
      return { title: savedTitle || rest.slice(0, sepIdx).trim(), description: rest.slice(sepIdx + 5).trim() };
    }
    return { title: savedTitle || rest.trim(), description: '' };
  }
  return { title: savedTitle, description: raw };
}

/* ==========================================================================
   DOM REFERENCES
   ========================================================================== */
const homeView      = document.getElementById('home-view');
const dashboardView = document.getElementById('dashboard-view');
const adminView     = document.getElementById('admin-view');
const resetView     = document.getElementById('reset-view');

const navLogoLink       = document.getElementById('nav-logo-link');
const navPillContainer  = document.getElementById('nav-pill-container');
const navPillIndicator  = document.getElementById('nav-pill-indicator');
const navRadioHome      = document.getElementById('nav-radio-home');
const navRadioAbout     = document.getElementById('nav-radio-about');
const navRadioRules     = document.getElementById('nav-radio-rules');
const navRadioDashboard = document.getElementById('nav-radio-dashboard');

const btnOpenLogin      = document.getElementById('btn-open-login');
const userAvatarPill    = document.getElementById('user-avatar-pill');
const userAvatarInitial = document.getElementById('user-avatar-initial');
const navPfpImg         = document.getElementById('nav-pfp-img');

const heroFixedLayer   = document.getElementById('hero-fixed-layer');
const heroTopLine      = document.getElementById('hero-top-line');
const heroBigStage     = document.getElementById('hero-big-stage');
const btnHeroAction    = document.getElementById('btn-hero-action');
const heroCtaText      = document.getElementById('hero-cta-text');
const heroRotator      = document.getElementById('hero-rotator');
const heroScrollAction = document.getElementById('hero-scroll-action');
const btnHeroScroll    = document.getElementById('btn-hero-scroll');

// Dashboard DOM
const dashProfileHeader  = document.getElementById('dash-profile-header');
const dashPfpWrap        = document.getElementById('dash-pfp-wrap');
const dashPfpImg         = document.getElementById('dash-pfp-img');
const dashPfpPlaceholder = document.getElementById('dash-pfp-placeholder');
const dashPfpInput       = document.getElementById('dash-pfp-input');
const dashPfpTooltip     = document.getElementById('dash-pfp-tooltip');
const dashUsernameDisplay = document.getElementById('dash-username-display');
const slideNav     = document.getElementById('slide-nav');
const slidePrev    = document.getElementById('slide-prev');
const slideNext    = document.getElementById('slide-next');
const slideCount   = document.getElementById('slide-count');
const photoSlot    = document.getElementById('photo-slot');
const photoEmpty   = document.getElementById('photo-empty');
const photoPreview = document.getElementById('photo-preview');
const photoInput   = document.getElementById('photo-input');
const photoSettings = document.getElementById('photo-settings');
const tagSelector  = document.getElementById('tags-selector');
const cgCheck      = document.getElementById('cg-check');
const layoutRadios = [...document.querySelectorAll('input[name="photo-layout"]')];
const photoTitle   = document.getElementById('photo-title');
const photoDesc    = document.getElementById('photo-desc');
const savePhotoBtn     = document.getElementById('save-photo-btn');
const savePhotoLabel   = document.getElementById('save-photo-label');
const deletePhotoBtn   = document.getElementById('delete-photo-btn');
const deletePhotoLabel = document.getElementById('delete-photo-label');
const dashLoading      = document.getElementById('dash-loading');
const btnDashLogout    = document.getElementById('btn-dash-logout');
const dashAdminInspectBanner = document.getElementById('dash-admin-inspect-banner');
const dashAdminInspectText   = document.getElementById('dash-admin-inspect-text');
const btnDashBackAdmin       = document.getElementById('btn-dash-back-admin');
const photoEmptyLabel        = photoEmpty?.querySelector('.photo-empty-label');

// Submission Window Clock & Contributors DOM
const clockDays        = document.getElementById('clock-days');
const clockHours       = document.getElementById('clock-hours');
const clockMinutes     = document.getElementById('clock-minutes');
const clockSeconds     = document.getElementById('clock-seconds');
const contributorsGrid = document.getElementById('contributors-grid');
const instagramFab     = document.getElementById('instagram-fab');

// Admin DOM
const btnAdminLogout       = document.getElementById('btn-admin-logout');
const adminResetRequests   = document.getElementById('admin-reset-requests');
const adminSystemAlerts    = document.getElementById('admin-system-alerts');
const adminUsersSummary    = document.getElementById('admin-users-summary');
const adminSubmissionsGrid = document.getElementById('admin-submissions-grid');
const adminStorageReport   = document.getElementById('admin-storage-report');
const adminNotifBadge      = document.getElementById('admin-notif-badge');
const adminRadioParticipants = document.getElementById('admin-radio-participants');
const adminRadioAbuse        = document.getElementById('admin-radio-abuse');
const adminRadioNotifications = document.getElementById('admin-radio-notifications');
const adminRadioStorage      = document.getElementById('admin-radio-storage');
const adminTabIndicator      = document.getElementById('admin-tab-indicator');
const adminTabParticipants   = document.getElementById('admin-tab-participants');
const adminTabAbuse          = document.getElementById('admin-tab-abuse');
const adminTabNotifications  = document.getElementById('admin-tab-notifications');
const adminTabStorage        = document.getElementById('admin-tab-storage');
const banIpInput             = document.getElementById('ban-ip-input');
const btnBanIp               = document.getElementById('btn-ban-ip');
const unbanIpInput           = document.getElementById('unban-ip-input');
const btnUnbanIp             = document.getElementById('btn-unban-ip');
const adminBannedList        = document.getElementById('admin-banned-list');
const adminUnbannedList      = document.getElementById('admin-unbanned-list');
const adminProfileEditForm   = document.getElementById('admin-profile-edit-form');
const adminProfileEditStatus = document.getElementById('admin-profile-edit-status');
const adminProfileEditSubmit = document.getElementById('admin-profile-edit-submit');
const adminProfileDeleteBtn  = document.getElementById('admin-profile-delete-btn');
const adminProfileTarget = document.getElementById('admin-profile-target');
const adminProfileNewUsername = document.getElementById('admin-profile-new-username');
const adminProfileNewEmail = document.getElementById('admin-profile-new-email');
const adminDeleteConfirmModal  = document.getElementById('admin-delete-confirm-modal');
const adminDeleteConfirmMsg    = document.getElementById('admin-delete-confirm-msg');
const btnAdminDeleteCancel     = document.getElementById('btn-admin-delete-cancel');
const btnAdminDeleteConfirm    = document.getElementById('btn-admin-delete-confirm');

// Admin usernames (checked after resolving profile)
const ADMIN_USERNAMES = new Set(['epicmaster__', 'kimi_admin', 'zenwarrior_admin', 'darkknight_admin']);
let adminInspectProfile = null;

function isAdminInspecting() {
  return Boolean(
    adminInspectProfile?.id &&
    ADMIN_USERNAMES.has((currentProfile?.username || '').toLowerCase())
  );
}

function getDashboardTargetUserId() {
  return isAdminInspecting() ? adminInspectProfile.id : currentUser?.id;
}

function getDashboardTargetProfile() {
  return isAdminInspecting() ? adminInspectProfile : currentProfile;
}

function openAdminInspectDashboard(profile) {
  if (!profile?.id || !ADMIN_USERNAMES.has((currentProfile?.username || '').toLowerCase())) return;
  slides = Array.from({ length: SLIDE_COUNT }, () => createEmptySlide());
  currentSlide = 0;
  showView('dashboard', {
    inspectProfile: {
      id: profile.id,
      username: profile.username || 'Participant',
      avatar_url: profile.avatar_url || null
    }
  });
}

async function extractFunctionErrorMessage(error, data, fallback) {
  if (data?.error) return data.error;
  if (error?.context && typeof error.context.json === 'function') {
    try {
      const ctxBody = await error.context.json();
      if (ctxBody?.error) return ctxBody.error;
    } catch {}
  }
  return error?.message || fallback;
}

adminProfileEditForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!ADMIN_USERNAMES.has((currentProfile?.username || '').toLowerCase())) {
    adminProfileEditStatus.textContent = 'Only an administrator can edit account details.';
    return;
  }
  adminProfileEditSubmit.disabled = true;
  if (adminProfileDeleteBtn) adminProfileDeleteBtn.disabled = true;
  adminProfileEditSubmit.textContent = 'Saving...';
  adminProfileEditStatus.textContent = '';
  try {
    const { data, error } = await supabase.functions.invoke('admin-update-profile', {
      body: {
        currentUsername: adminProfileTarget.value.trim(),
        newUsername: adminProfileNewUsername.value.trim(),
        email: adminProfileNewEmail.value.trim()
      }
    });
    if (error || data?.error) {
      throw new Error(await extractFunctionErrorMessage(error, data, 'Could not update account.'));
    }
    adminProfileEditStatus.textContent = `Updated ${data.username}.`;
    adminProfileEditForm.reset();
    loadAdminData();
  } catch (error) {
    adminProfileEditStatus.textContent = error.message || 'Could not update account.';
  } finally {
    adminProfileEditSubmit.disabled = false;
    if (adminProfileDeleteBtn) adminProfileDeleteBtn.disabled = false;
    adminProfileEditSubmit.textContent = 'Save Account Details';
  }
});

let pendingDeleteUsername = '';

function closeAdminDeleteConfirmModal() {
  pendingDeleteUsername = '';
  adminDeleteConfirmModal?.classList.add('hidden');
  if (btnAdminDeleteConfirm) {
    btnAdminDeleteConfirm.disabled = false;
    btnAdminDeleteConfirm.textContent = 'Confirm Delete';
  }
  if (btnAdminDeleteCancel) btnAdminDeleteCancel.disabled = false;
}

adminProfileDeleteBtn?.addEventListener('click', () => {
  if (!ADMIN_USERNAMES.has((currentProfile?.username || '').toLowerCase())) {
    adminProfileEditStatus.textContent = 'Only an administrator can delete accounts.';
    return;
  }
  const targetUsername = adminProfileTarget?.value.trim() || '';
  if (targetUsername.length < 3) {
    adminProfileEditStatus.textContent = 'Enter a valid username (at least 3 characters) to delete.';
    adminProfileTarget?.focus();
    return;
  }
  if (ADMIN_USERNAMES.has(targetUsername.toLowerCase())) {
    adminProfileEditStatus.textContent = 'Administrator accounts cannot be deleted here.';
    adminProfileTarget?.focus();
    return;
  }

  pendingDeleteUsername = targetUsername;
  if (adminDeleteConfirmMsg) {
    adminDeleteConfirmMsg.textContent = `Permanently delete @${targetUsername} and all of their photos, likes, profile data, Supabase files, and Cloudinary images? This action cannot be undone.`;
  }
  adminDeleteConfirmModal?.classList.remove('hidden');
});

btnAdminDeleteCancel?.addEventListener('click', closeAdminDeleteConfirmModal);
adminDeleteConfirmModal?.addEventListener('click', (event) => {
  if (event.target === adminDeleteConfirmModal && !btnAdminDeleteConfirm?.disabled) {
    closeAdminDeleteConfirmModal();
  }
});
window.addEventListener('keydown', (event) => {
  if (
    event.key === 'Escape' &&
    adminDeleteConfirmModal &&
    !adminDeleteConfirmModal.classList.contains('hidden') &&
    !btnAdminDeleteConfirm?.disabled
  ) {
    closeAdminDeleteConfirmModal();
  }
});

btnAdminDeleteConfirm?.addEventListener('click', async () => {
  const targetUsername = pendingDeleteUsername;
  if (!targetUsername) return;

  btnAdminDeleteConfirm.disabled = true;
  if (btnAdminDeleteCancel) btnAdminDeleteCancel.disabled = true;
  btnAdminDeleteConfirm.textContent = 'Deleting...';
  if (adminProfileEditSubmit) adminProfileEditSubmit.disabled = true;
  if (adminProfileDeleteBtn) adminProfileDeleteBtn.disabled = true;
  adminProfileEditStatus.textContent = `Deleting @${targetUsername} and all associated content...`;

  try {
    const { data, error } = await supabase.functions.invoke('admin-delete-user', {
      body: { username: targetUsername }
    });
    if (error || data?.error) {
      throw new Error(await extractFunctionErrorMessage(error, data, 'Could not delete user.'));
    }

    const deletedName = data?.deletedUsername || targetUsername;
    adminProfileEditStatus.textContent = `Deleted @${deletedName} and all Supabase & Cloudinary content.`;
    adminProfileEditForm?.reset();
    closeAdminDeleteConfirmModal();
    showToast(`Deleted user @${deletedName}.`);
    showcaseLoaded = false;
    initMainPhotoGallery();
    loadAdminData();
  } catch (error) {
    const msg = error.message || 'Could not delete user.';
    adminProfileEditStatus.textContent = msg;
    showToast(msg, true);
    closeAdminDeleteConfirmModal();
  } finally {
    if (adminProfileEditSubmit) adminProfileEditSubmit.disabled = false;
    if (adminProfileDeleteBtn) adminProfileDeleteBtn.disabled = false;
  }
});

// Auth modal
const authModal     = document.getElementById('auth-modal');
const modalAlert    = document.getElementById('modal-alert');
const tabRegisterBtn = document.getElementById('tab-register-btn');
const tabLoginBtn   = document.getElementById('tab-login-btn');
const registerForm  = document.getElementById('register-form');
const loginForm     = document.getElementById('login-form');
const btnRegCancel  = document.getElementById('btn-reg-cancel');
const btnLoginCancel = document.getElementById('btn-login-cancel');
const forgotPanel   = document.getElementById('forgot-panel');
const btnForgotPassword = document.getElementById('btn-forgot-password');
const btnForgotBack = document.getElementById('btn-forgot-back');
const btnForgotSend = document.getElementById('btn-forgot-send');

// Password reset form
const resetForm       = document.getElementById('reset-form');
const resetAlert      = document.getElementById('reset-alert');
const newPassword     = document.getElementById('new-password');
const confirmNewPass  = document.getElementById('confirm-new-password');
const btnResetSubmit  = document.getElementById('btn-reset-submit');

// Toast & size error
const toastEl       = document.getElementById('toast-notification');
const sizeErrorModal = document.getElementById('size-error-modal');
const sizeErrorMsg  = document.getElementById('size-error-msg');
const btnSizeErrorOk = document.getElementById('btn-size-error-ok');

// Daily anonymous showcase and public post browser
const coverflowFilters = document.getElementById('coverflow-filters');
const coverflowStage = document.getElementById('coverflow-stage');
const coverflowPrev = document.getElementById('coverflow-prev');
const coverflowNext = document.getElementById('coverflow-next');
const showcaseEmpty = document.getElementById('showcase-empty');
const postBrowser = document.getElementById('post-browser');
const postImage = document.getElementById('post-image');
const postImageFrame = document.getElementById('post-image-frame');
const postMedia = document.getElementById('post-media');
const postTitle = document.getElementById('post-title');
const postCategory = document.getElementById('post-category');
const postDescription = document.getElementById('post-description');
const postLike = document.getElementById('post-like');
const postLikeMobile = document.getElementById('post-like-mobile');
const postDrawer = document.getElementById('post-description-drawer');
const postDrawerGrab = document.getElementById('post-drawer-grab');
const postFilterPopover = document.getElementById('post-filter-popover');
const postMenu = document.getElementById('post-menu');
const dashLikedSubmissions = document.getElementById('dash-liked-submissions');

// (Doomsday submission window clock below)

/* ==========================================================================
   TOAST & SIZE ERROR
   ========================================================================== */
let toastTimer = null;
function showToast(msg, isError = false) {
  if (toastTimer) clearTimeout(toastTimer);
  toastEl.textContent = msg;
  toastEl.className   = isError ? 'toast toast-error' : 'toast';
  toastEl.classList.remove('hidden');
  toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 3200);
}

function showSizeError(msg) {
  sizeErrorMsg.textContent = msg;
  sizeErrorModal.classList.remove('hidden');
}
btnSizeErrorOk.addEventListener('click', () => sizeErrorModal.classList.add('hidden'));

/* ==========================================================================
   HERO ROTATING TEXT & SCROLL VISIBILITY
   - Animates full hero entrance on first load
   - Iterates ONLY the second (big) line every 3s; first line stays stationary
   - Fixed behind rules overlay; stops showing once scrolled past threshold
   ========================================================================== */
let heroTimer = null;

function initHeroRotator() {
  if (!heroRotator || !heroBigStage) return;
  const bigSlides = heroBigStage.querySelectorAll('.hero-big-slide');
  if (bigSlides.length === 0) return;

  let currentIdx = 0;
  heroRotator.classList.toggle('is-logo-active', bigSlides[0].classList.contains('hero-logo-slide'));

  // Ensure initial paint registers opacity:0 / translateY before transitioning in
  setTimeout(() => {
    heroFixedLayer?.classList.add('is-ready');
    setTimeout(() => {
      bigSlides[0].classList.add('active');
    }, 140);
    // Lock top line stationary after initial entrance finishes
    setTimeout(() => {
      heroTopLine?.classList.add('is-settled');
    }, 900);
    // Fade in the scroll cue once hero entrance animation completes
    setTimeout(() => {
      heroFixedLayer?.classList.add('is-scroll-ready');
    }, 1350);
  }, 40);

  if (bigSlides.length < 2) return;

  heroTimer = setInterval(() => {
    if (document.hidden) return;
    const prev = bigSlides[currentIdx];
    const nextIdx = (currentIdx + 1) % bigSlides.length;
    const next = bigSlides[nextIdx];

    // Keep first line stationary; only update its text cleanly without sliding
    if (heroTopLine && next.dataset.top) {
      heroTopLine.textContent = next.dataset.top;
    }

    heroRotator.classList.toggle('is-logo-active', next.classList.contains('hero-logo-slide'));

    prev.classList.remove('active');
    prev.classList.add('exit');

    // Reset next big word below before animating in
    next.classList.remove('exit');
    next.style.transition = 'none';
    next.style.transform = 'translateY(34px)';
    next.style.opacity = '0';
    void next.offsetHeight;
    next.style.transition = '';
    next.style.transform = '';
    next.style.opacity = '';
    next.classList.add('active');

    setTimeout(() => prev.classList.remove('exit'), 800);
    currentIdx = nextIdx;
  }, 3000);
}

function updateHeroScrollVisibility() {
  if (!heroFixedLayer) return;
  if (homeView.classList.contains('hidden')) {
    heroFixedLayer.classList.add('hero-scroll-hidden');
    return;
  }
  heroScrollAction?.classList.toggle('is-scrolled', window.scrollY > 40);
  const threshold = window.innerHeight * 0.45;
  if (window.scrollY > threshold) {
    heroFixedLayer.classList.add('hero-scroll-hidden');
  } else {
    heroFixedLayer.classList.remove('hero-scroll-hidden');
  }
}

btnHeroScroll?.addEventListener('click', event => {
  event.preventDefault();
  const overlay = document.getElementById('contest-overlay');
  if (!overlay) return;
  const navHeight = document.getElementById('main-navbar')?.offsetHeight || 58;
  const top = Math.max(0, overlay.getBoundingClientRect().top + window.scrollY - navHeight + 16);
  window.scrollTo({ top, behavior: 'smooth' });
});

function initHeroScrollObserver() {
  window.addEventListener('scroll', updateHeroScrollVisibility, { passive: true });
  window.addEventListener('resize', updateHeroScrollVisibility, { passive: true });
  updateHeroScrollVisibility();
}

/* ==========================================================================
   DOOMSDAY SUBMISSION WINDOW CLOCK (DAYS : HOURS : MINUTES : SECONDS)
   ========================================================================== */
const SUBMISSION_DEADLINE_MS = Date.parse('2027-01-02T00:00:00+05:30');

function initSubmissionClock() {
  if (!clockDays || !clockHours || !clockMinutes || !clockSeconds) return;

  const targetTime = SUBMISSION_DEADLINE_MS;

  function animateUnit(el, valueStr) {
    if (el.textContent === valueStr) return;
    el.classList.add('is-ticking');
    setTimeout(() => {
      el.textContent = valueStr;
      el.classList.remove('is-ticking');
    }, 110);
  }

  function tickSubmissionClock() {
    const remainingMs = Math.max(0, targetTime - Date.now());
    const totalSeconds = Math.floor(remainingMs / 1000);
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    const pad = n => String(n).padStart(2, '0');

    animateUnit(clockDays, pad(days));
    animateUnit(clockHours, pad(hours));
    animateUnit(clockMinutes, pad(minutes));
    animateUnit(clockSeconds, pad(seconds));
  }

  tickSubmissionClock();
  setInterval(tickSubmissionClock, 1000);
}

/* ==========================================================================
   CONTRIBUTORS SCROLL ENTRANCE
   ========================================================================== */
function initContributorsSection() {
  if (contributorsGrid) {
    if ('IntersectionObserver' in window) {
      const obs = new IntersectionObserver(
        entries => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              contributorsGrid.classList.add('is-visible');
              obs.disconnect();
            }
          }
        },
        { threshold: 0.16 }
      );
      obs.observe(contributorsGrid);
    } else {
      contributorsGrid.classList.add('is-visible');
    }

  }
}

/* ==========================================================================
   NAV PILL INDICATOR & CENTRAL HISTORY / VIEW STATE MANAGER
   ========================================================================== */
if ('scrollRestoration' in window.history) {
  window.history.scrollRestoration = 'manual';
}

let lastActiveTab = 'home';
let activeView = 'home';
let activeHomeSection = 'home';
let activeAdminTab = 'participants';
let activeAuthModal = null; // 'login' | 'register' | 'forgot' | null
let isRestoringHistory = false;
let programmaticScrollUntil = 0;
let browseHistoryDepth = 0;
let authHistoryDepth = 0;
let pendingProtectedRoute = null;
let authSessionResolved = false;

const ADMIN_TAB_ALIASES = {
  participants: 'participants',
  review: 'participants',
  abuse: 'abuse',
  users: 'abuse',
  notifications: 'notifications',
  storage: 'storage'
};

function hasRecoveryHash(hash = window.location.hash) {
  return hash.includes('type=recovery') || hash.includes('type=password_reset') || hash.includes('access_token=');
}

function normaliseCategoryParam(raw) {
  if (!raw) return 'All';
  const clean = String(raw).trim().toLowerCase();
  if (clean === 'all') return 'All';
  const found = CANONICAL_CATEGORIES.find(c => c.toLowerCase() === clean);
  return found || 'All';
}

function parseLocationToRoute() {
  const params = new URLSearchParams(window.location.search);
  const category = normaliseCategoryParam(params.get('category'));
  const photoId = params.get('photo') || null;
  const postCategory = normaliseCategoryParam(params.get('postCategory'));

  if (hasRecoveryHash()) {
    return {
      view: 'reset',
      adminTab: 'participants',
      category,
      photoId: null,
      postCategory: 'All',
      authModal: null
    };
  }

  const rawHash = window.location.hash.replace(/^#/, '').trim().toLowerCase();
  let view = 'home';
  let adminTab = 'participants';
  let authModalMode = null;

  if (rawHash === 'gallery' || rawHash === 'submissions' || rawHash === 'main-photo-gallery') {
    view = 'gallery';
  } else if (rawHash === 'about') {
    view = 'about';
  } else if (rawHash === 'rules') {
    view = 'rules';
  } else if (rawHash === 'dashboard' || rawHash === 'submit') {
    view = 'dashboard';
  } else if (rawHash === 'admin' || rawHash.startsWith('admin/')) {
    view = 'admin';
    const sub = rawHash.split('/')[1] || 'participants';
    adminTab = ADMIN_TAB_ALIASES[sub] || 'participants';
  } else if (rawHash === 'login' || rawHash === 'register' || rawHash === 'forgot') {
    view = 'home';
    authModalMode = rawHash;
  }

  if (photoId) {
    view = 'browse';
  }

  return {
    view,
    adminTab,
    category,
    photoId,
    postCategory,
    authModal: authModalMode
  };
}

function buildStateSnapshot(overrides = {}) {
  const currentPostPhoto = typeof postPhotos !== 'undefined' && Array.isArray(postPhotos)
    ? postPhotos[postIndex]
    : null;
  const postFilterOpenNow = typeof postFilterPopover !== 'undefined' && postFilterPopover
    ? !postFilterPopover.classList.contains('hidden')
    : false;
  const postDrawerExpandedNow = typeof postDrawer !== 'undefined' && postDrawer
    ? postDrawer.classList.contains('is-expanded')
    : false;

  return {
    view: overrides.view ?? activeView,
    homeSection: overrides.homeSection ?? activeHomeSection,
    adminTab: overrides.adminTab ?? activeAdminTab,
    showcaseCategory: overrides.showcaseCategory ?? (typeof showcaseCategoryFilter !== 'undefined' ? showcaseCategoryFilter : 'All'),
    showcaseIndex: overrides.showcaseIndex ?? (typeof showcaseIndex !== 'undefined' ? showcaseIndex : 0),
    postPhotoId: overrides.postPhotoId !== undefined ? overrides.postPhotoId : (activeView === 'browse' ? (currentPostPhoto?.id || null) : null),
    postCategory: overrides.postCategory ?? (typeof postCategoryFilter !== 'undefined' ? postCategoryFilter : 'All'),
    postFilterOpen: overrides.postFilterOpen !== undefined ? overrides.postFilterOpen : postFilterOpenNow,
    postDrawerExpanded: overrides.postDrawerExpanded !== undefined ? overrides.postDrawerExpanded : postDrawerExpandedNow,
    postOrigin: overrides.postOrigin ?? (typeof postOrigin !== 'undefined' ? postOrigin : 'home'),
    postOriginScroll: overrides.postOriginScroll !== undefined ? overrides.postOriginScroll : (typeof postOriginScroll !== 'undefined' ? postOriginScroll : 0),
    authModal: overrides.authModal !== undefined ? overrides.authModal : activeAuthModal,
    inspectProfile: overrides.inspectProfile !== undefined ? overrides.inspectProfile : adminInspectProfile,
    scrollY: overrides.scrollY !== undefined ? overrides.scrollY : Math.round(window.scrollY)
  };
}

function buildUrlFromState(state) {
  if (state.view === 'reset' && hasRecoveryHash()) {
    return `${window.location.pathname}${window.location.search}${window.location.hash}`;
  }

  const params = new URLSearchParams();
  if (state.showcaseCategory && state.showcaseCategory !== 'All') {
    params.set('category', state.showcaseCategory);
  }
  if (state.view === 'browse' && state.postPhotoId) {
    params.set('photo', String(state.postPhotoId));
    if (state.postCategory && state.postCategory !== 'All') {
      params.set('postCategory', state.postCategory);
    }
  }
  const search = params.toString();
  const queryPart = search ? `?${search}` : '';

  let hash = '';
  if (state.authModal) {
    hash = `#${state.authModal}`;
  } else if (state.view === 'admin' || (state.view === 'dashboard' && state.inspectProfile)) {
    hash = state.adminTab && state.adminTab !== 'participants' ? `#admin/${state.adminTab}` : '#admin';
  } else if (state.view === 'dashboard') {
    hash = '#dashboard';
  } else if (state.view === 'reset') {
    hash = '#reset-password';
  } else if (state.view === 'browse') {
    hash = '#gallery';
  } else if (state.view === 'gallery') {
    hash = '#gallery';
  } else if (state.view === 'about') {
    hash = '#about';
  } else if (state.view === 'rules') {
    hash = '#rules';
  }

  return `${window.location.pathname}${queryPart}${hash}`;
}

function isSameNavigationState(a, b) {
  if (!a || !b) return false;
  return (
    a.view === b.view &&
    a.adminTab === b.adminTab &&
    (a.inspectProfile?.id || null) === (b.inspectProfile?.id || null) &&
    a.showcaseCategory === b.showcaseCategory &&
    a.postPhotoId === b.postPhotoId &&
    a.postCategory === b.postCategory &&
    Boolean(a.postFilterOpen) === Boolean(b.postFilterOpen) &&
    a.authModal === b.authModal
  );
}

function commitHistory(mode = 'push', overrides = {}) {
  if (isRestoringHistory) return;
  const nextState = buildStateSnapshot(overrides);
  const nextUrl = buildUrlFromState(nextState);
  const prevState = window.history.state;

  if (mode === 'push' && isSameNavigationState(prevState, nextState)) {
    window.history.replaceState(nextState, '', nextUrl);
    return;
  }

  if (mode === 'push') {
    // Save latest scrollY on the entry we are leaving so Back restores exact position
    if (prevState && typeof prevState === 'object' && !isRestoringHistory) {
      const updatedPrev = { ...prevState, scrollY: Math.round(window.scrollY) };
      window.history.replaceState(updatedPrev, '', buildUrlFromState(updatedPrev));
    }
    window.history.pushState({ ...nextState, _canPopBack: true }, '', nextUrl);
  } else {
    const keepPopFlag = Boolean(prevState?._canPopBack);
    window.history.replaceState(keepPopFlag ? { ...nextState, _canPopBack: true } : nextState, '', nextUrl);
  }
}

function syncNavPill(tabName) {
  const map = {
    home: navRadioHome,
    gallery: navRadioHome,
    about: navRadioAbout,
    rules: navRadioRules,
    dashboard: navRadioDashboard,
    admin: navRadioDashboard
  };
  const targetRadio = map[tabName];
  if (targetRadio) {
    targetRadio.checked = true;
    lastActiveTab = tabName === 'admin' ? 'dashboard' : tabName;
  }
  updateNavPillIndicator();
}

function updateNavPillIndicator() {
  if (!navPillContainer || !navPillIndicator) return;
  const checked = navPillContainer.querySelector('input[name="nav-tab"]:checked');
  const label = checked ? navPillContainer.querySelector(`label[for="${checked.id}"]`) : null;
  if (!label) return;
  const indicatorWidth = Math.round(label.offsetWidth * 0.65);
  const offsetX = Math.round(label.offsetLeft + (label.offsetWidth - indicatorWidth) / 2);
  navPillIndicator.style.width = `${indicatorWidth}px`;
  navPillIndicator.style.transform = `translateX(${offsetX}px)`;
}

function initNavIndicator() {
  updateNavPillIndicator();
  window.addEventListener('resize', updateNavPillIndicator);
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(updateNavPillIndicator);
  }
}

function initRulesScrollSpy() {
  const aboutSection = document.getElementById('about');
  const overlayAnchor = document.getElementById('contest-overlay');
  const gallerySection = document.getElementById('main-photo-gallery');
  const rulesSection  = document.getElementById('rules');
  if (!overlayAnchor || !('IntersectionObserver' in window)) return;

  let scrollReplaceTimer = null;
  const scheduleScrollStateSync = () => {
    if (isRestoringHistory || Date.now() < programmaticScrollUntil || homeView.classList.contains('hidden')) return;
    if (scrollReplaceTimer) clearTimeout(scrollReplaceTimer);
    scrollReplaceTimer = setTimeout(() => {
      if (isRestoringHistory || Date.now() < programmaticScrollUntil || homeView.classList.contains('hidden')) return;
      const y = window.scrollY;
      let nextSection = 'home';
      if (rulesSection && y >= rulesSection.offsetTop - 220) {
        nextSection = 'rules';
      } else if (aboutSection && y >= aboutSection.offsetTop - 220) {
        nextSection = 'about';
      } else if (gallerySection && y >= gallerySection.offsetTop - 220) {
        nextSection = 'gallery';
      }
      activeHomeSection = nextSection;
      if (activeView === 'home' || activeView === 'gallery' || activeView === 'about' || activeView === 'rules') {
        activeView = nextSection;
      }
      commitHistory('replace', { view: activeView, homeSection: nextSection, scrollY: Math.round(y) });
    }, 180);
  };

  window.addEventListener('scroll', scheduleScrollStateSync, { passive: true });

  const observer = new IntersectionObserver(
    entries => {
      if (homeView.classList.contains('hidden') || Date.now() < programmaticScrollUntil) return;
      for (const entry of entries) {
        if (entry.isIntersecting) {
          const radio = entry.target.id === 'rules' ? navRadioRules : navRadioAbout;
          if (radio) radio.checked = true;
        } else if (window.scrollY < (aboutSection?.offsetTop ?? overlayAnchor.offsetTop) - 180) {
          if (navRadioHome) navRadioHome.checked = true;
        }
        updateNavPillIndicator();
      }
    },
    { threshold: 0.15 }
  );
  if (aboutSection) observer.observe(aboutSection);
  if (rulesSection) observer.observe(rulesSection);
}

function showView(viewName, options = {}) {
  const {
    historyMode = 'push',
    instantScroll = false,
    restoreScrollY = null,
    adminTab = null,
    inspectProfile = null
  } = options;

  if ((viewName === 'dashboard' || viewName === 'admin') && !currentUser) {
    syncNavPill(lastActiveTab);
    if (!authSessionResolved) {
      pendingProtectedRoute = { view: viewName, adminTab: adminTab || activeAdminTab };
      return;
    }
    openAuthModal('login', { historyMode });
    return;
  }

  if (viewName !== 'dashboard') {
    adminInspectProfile = null;
  }

  homeView.classList.add('hidden');
  dashboardView.classList.add('hidden');
  hideProfilePicTooltip(true);
  adminView.classList.add('hidden');
  resetView.classList.add('hidden');
  postBrowser?.classList.add('hidden');
  document.body.classList.remove('post-browser-open');

  const scrollBehavior = instantScroll ? 'auto' : 'smooth';
  programmaticScrollUntil = Date.now() + 750;

  if (viewName === 'home') {
    activeView = 'home';
    activeHomeSection = 'home';
    homeView.classList.remove('hidden');
    syncNavPill('home');
    window.scrollTo({ top: typeof restoreScrollY === 'number' ? restoreScrollY : 0, behavior: scrollBehavior });
    updateHeroScrollVisibility();
    if (historyMode !== 'skip') commitHistory(historyMode, { view: 'home', homeSection: 'home', postPhotoId: null, authModal: null });
  } else if (viewName === 'gallery') {
    activeView = 'gallery';
    activeHomeSection = 'gallery';
    homeView.classList.remove('hidden');
    syncNavPill('home');
    if (typeof restoreScrollY === 'number') {
      window.scrollTo({ top: restoreScrollY, behavior: 'auto' });
    } else {
      setTimeout(() => document.getElementById('main-photo-gallery')?.scrollIntoView({ behavior: scrollBehavior }), 40);
    }
    updateHeroScrollVisibility();
    if (historyMode !== 'skip') commitHistory(historyMode, { view: 'gallery', homeSection: 'gallery', postPhotoId: null, authModal: null });
  } else if (viewName === 'about') {
    activeView = 'about';
    activeHomeSection = 'about';
    homeView.classList.remove('hidden');
    syncNavPill('about');
    if (typeof restoreScrollY === 'number') {
      window.scrollTo({ top: restoreScrollY, behavior: 'auto' });
    } else {
      setTimeout(() => document.getElementById('about')?.scrollIntoView({ behavior: scrollBehavior }), 60);
    }
    updateHeroScrollVisibility();
    if (historyMode !== 'skip') commitHistory(historyMode, { view: 'about', homeSection: 'about', postPhotoId: null, authModal: null });
  } else if (viewName === 'rules') {
    activeView = 'rules';
    activeHomeSection = 'rules';
    homeView.classList.remove('hidden');
    syncNavPill('rules');
    if (typeof restoreScrollY === 'number') {
      window.scrollTo({ top: restoreScrollY, behavior: 'auto' });
    } else {
      setTimeout(() => {
        document.getElementById('rules')?.scrollIntoView({ behavior: scrollBehavior });
      }, 60);
    }
    updateHeroScrollVisibility();
    if (historyMode !== 'skip') commitHistory(historyMode, { view: 'rules', homeSection: 'rules', postPhotoId: null, authModal: null });
  } else if (viewName === 'dashboard') {
    const uname = (currentProfile?.username || '').toLowerCase();
    const canInspect = Boolean(inspectProfile?.id && ADMIN_USERNAMES.has(uname));
    adminInspectProfile = canInspect ? inspectProfile : null;
    if (ADMIN_USERNAMES.has(uname) && !adminInspectProfile) {
      showView('admin', { historyMode: historyMode === 'skip' ? 'skip' : 'replace', instantScroll, adminTab });
      return;
    }
    activeView = 'dashboard';
    dashboardView.classList.toggle('is-admin-inspect', Boolean(adminInspectProfile));
    dashAdminInspectBanner?.classList.toggle('hidden', !adminInspectProfile);
    btnDashLogout?.classList.toggle('hidden', Boolean(adminInspectProfile));
    if (dashAdminInspectText && adminInspectProfile) {
      dashAdminInspectText.textContent = `Viewing @${adminInspectProfile.username}'s dashboard — uploads are disabled; you can edit tags and details of existing photos.`;
    }
    dashboardView.classList.remove('hidden');
    syncNavPill('dashboard');
    window.scrollTo({ top: typeof restoreScrollY === 'number' ? restoreScrollY : 0, behavior: scrollBehavior });
    animateDashProfile();
    renderCurrentSlide();
    if (historyMode !== 'skip') commitHistory(historyMode, { view: 'dashboard', inspectProfile: adminInspectProfile, postPhotoId: null, authModal: null });
  } else if (viewName === 'admin') {
    const uname = (currentProfile?.username || '').toLowerCase();
    if (currentProfile && !ADMIN_USERNAMES.has(uname)) {
      showView('dashboard', { historyMode: historyMode === 'skip' ? 'skip' : 'replace', instantScroll });
      return;
    }
    activeView = 'admin';
    if (adminTab) activeAdminTab = ADMIN_TAB_ALIASES[adminTab] || 'participants';
    adminView.classList.remove('hidden');
    syncNavPill('dashboard');
    window.scrollTo({ top: typeof restoreScrollY === 'number' ? restoreScrollY : 0, behavior: scrollBehavior });
    requestAnimationFrame(() => setAdminTab(activeAdminTab, { skipHistory: true }));
    loadAdminData();
    if (historyMode !== 'skip') commitHistory(historyMode, { view: 'admin', adminTab: activeAdminTab, postPhotoId: null, authModal: null });
  } else if (viewName === 'reset') {
    activeView = 'reset';
    resetView.classList.remove('hidden');
    window.scrollTo({ top: 0, behavior: scrollBehavior });
    if (historyMode !== 'skip') commitHistory(historyMode, { view: 'reset', postPhotoId: null, authModal: null });
  } else if (viewName === 'browse') {
    activeView = 'browse';
    postBrowser?.classList.remove('hidden');
    document.body.classList.add('post-browser-open');
    syncNavPill('rules');
    window.scrollTo({ top: 0, behavior: 'auto' });
  }
}

/* ==========================================================================
   NAVIGATION EVENTS
   ========================================================================== */
navLogoLink?.addEventListener('click', e => { e.preventDefault(); showView('home'); });
navRadioHome?.addEventListener('change', () => { if (navRadioHome.checked) showView('home'); });
navRadioAbout?.addEventListener('change', () => { if (navRadioAbout.checked) showView('about'); });
navRadioRules?.addEventListener('change', () => { if (navRadioRules.checked) showView('rules'); });
navRadioDashboard?.addEventListener('change', () => { if (navRadioDashboard.checked) showView('dashboard'); });
if (instagramFab) {
  if (CONTEST_INSTAGRAM_URL) {
    instagramFab.href = CONTEST_INSTAGRAM_URL;
    instagramFab.target = '_blank';
    instagramFab.rel = 'noopener noreferrer';
    instagramFab.removeAttribute('aria-disabled');
    instagramFab.removeAttribute('tabindex');
    instagramFab.title = 'Visit the contest on Instagram';
    instagramFab.classList.remove('is-unavailable');
  } else {
    instagramFab.addEventListener('click', event => event.preventDefault());
    instagramFab.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') event.preventDefault();
    });
  }
}
btnOpenLogin?.addEventListener('keydown', e => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    openAuthModal('login');
  }
});
userAvatarPill.addEventListener('click', () => showView('dashboard'));
btnHeroAction.addEventListener('click', () => currentUser ? showView('dashboard') : openAuthModal('register'));
btnDashLogout.addEventListener('click', async () => { await supabase.auth.signOut(); showView('home'); });
btnDashBackAdmin?.addEventListener('click', () => {
  adminInspectProfile = null;
  showView('admin');
});
btnAdminLogout?.addEventListener('click', async () => { await supabase.auth.signOut(); showView('home'); });

/* ==========================================================================
   ADMIN TAB BAR
   ========================================================================== */
function getActiveAdminTab() {
  const checked = document.querySelector('input[name="admin-tab"]:checked');
  return checked ? checked.value : 'participants';
}

function syncAdminPill(value = getActiveAdminTab()) {
  const track = document.getElementById('admin-tab-bar')?.querySelector('.admin-tab-pill-track');
  const labels = document.querySelectorAll('.admin-tab-label');
  const trackRect = track?.getBoundingClientRect();
  labels.forEach(lbl => {
    const radio = lbl.querySelector('input[type="radio"]');
    if (radio && radio.value === value && adminTabIndicator && trackRect && trackRect.width > 0) {
      const rect = lbl.getBoundingClientRect();
      adminTabIndicator.style.width = `${rect.width}px`;
      adminTabIndicator.style.left = `${rect.left - trackRect.left + track.scrollLeft}px`;
    }
  });
  adminTabParticipants?.classList.toggle('hidden', value !== 'participants');
  adminTabAbuse?.classList.toggle('hidden', value !== 'abuse');
  adminTabNotifications?.classList.toggle('hidden', value !== 'notifications');
  adminTabStorage?.classList.toggle('hidden', value !== 'storage');
}

function setAdminTab(value = 'participants', { skipHistory = false } = {}) {
  const resolved = ADMIN_TAB_ALIASES[value] || 'participants';
  activeAdminTab = resolved;
  const radioMap = {
    participants: adminRadioParticipants,
    abuse: adminRadioAbuse,
    notifications: adminRadioNotifications,
    storage: adminRadioStorage
  };
  if (radioMap[resolved]) radioMap[resolved].checked = true;
  syncAdminPill(resolved);

  if (resolved === 'abuse') {
    loadBannedList();
  } else if (resolved === 'notifications') {
    loadAdminResetRequests();
    renderAdminSystemAlerts();
  } else if (resolved === 'storage') {
    loadAdminStorageReport();
  }

  if (!skipHistory && activeView === 'admin') {
    commitHistory('push', { view: 'admin', adminTab: resolved });
  }
}

function initAdminTabs() {
  if (!adminRadioParticipants || !adminRadioAbuse) return;

  adminRadioParticipants.addEventListener('change', () => {
    if (adminRadioParticipants.checked) setAdminTab('participants');
  });
  adminRadioAbuse.addEventListener('change', () => {
    if (adminRadioAbuse.checked) setAdminTab('abuse');
  });
  adminRadioNotifications?.addEventListener('change', () => {
    if (adminRadioNotifications.checked) setAdminTab('notifications');
  });
  adminRadioStorage?.addEventListener('change', () => {
    if (adminRadioStorage.checked) setAdminTab('storage');
  });

  window.addEventListener('resize', () => {
    if (!adminView?.classList.contains('hidden')) syncAdminPill();
  });
  requestAnimationFrame(() => syncAdminPill('participants'));
}
initAdminTabs();

/* ==========================================================================
   AUTH MODAL
   ========================================================================== */
function openAuthModal(mode = 'login', { historyMode = 'push' } = {}) {
  const wasOpen = !authModal.classList.contains('hidden');
  clearAlert();
  authModal.classList.remove('hidden');
  if (mode === 'forgot') {
    activeAuthModal = 'forgot';
    tabLoginBtn.classList.add('active');
    tabRegisterBtn.classList.remove('active');
    registerForm.classList.add('hidden');
    loginForm.classList.add('hidden');
    forgotPanel.classList.remove('hidden');
    forgotUsername?.focus();
  } else {
    switchTab(mode, { skipHistory: true });
  }
  if (historyMode !== 'skip') {
    const targetMode = wasOpen && historyMode === 'push' ? 'replace' : historyMode;
    if (targetMode === 'push') authHistoryDepth++;
    commitHistory(targetMode, { authModal: activeAuthModal });
  }
}
function closeAuthModal({ skipHistory = false } = {}) {
  const wasOpen = !authModal.classList.contains('hidden');
  authModal.classList.add('hidden');
  activeAuthModal = null;
  clearAlert();
  registerForm.reset();
  loginForm.reset();
  forgotPanel.classList.add('hidden');
  loginForm.classList.remove('hidden');
  if (!skipHistory && wasOpen && !isRestoringHistory) {
    if (authHistoryDepth > 0 && window.history.state?.authModal) {
      authHistoryDepth = Math.max(0, authHistoryDepth - 1);
      window.history.back();
    } else {
      commitHistory('push', { authModal: null });
    }
  }
}
function switchTab(mode, { skipHistory = false } = {}) {
  clearAlert();
  forgotPanel.classList.add('hidden');
  if (mode === 'register') {
    activeAuthModal = 'register';
    tabRegisterBtn.classList.add('active');
    tabLoginBtn.classList.remove('active');
    registerForm.classList.remove('hidden');
    loginForm.classList.add('hidden');
    document.getElementById('reg-username')?.focus();
  } else {
    activeAuthModal = 'login';
    tabLoginBtn.classList.add('active');
    tabRegisterBtn.classList.remove('active');
    loginForm.classList.remove('hidden');
    registerForm.classList.add('hidden');
    document.getElementById('login-username')?.focus();
  }
  if (!skipHistory && !authModal.classList.contains('hidden')) {
    commitHistory('replace', { authModal: activeAuthModal });
  }
}

tabRegisterBtn.addEventListener('click', () => switchTab('register'));
tabLoginBtn.addEventListener('click', () => switchTab('login'));
btnOpenLogin.addEventListener('click', () => openAuthModal('login'));
btnRegCancel.addEventListener('click', () => closeAuthModal());
btnLoginCancel.addEventListener('click', () => closeAuthModal());
authModal.addEventListener('click', e => { if (e.target === authModal) closeAuthModal(); });
window.addEventListener('keydown', e => { if (e.key === 'Escape' && !authModal.classList.contains('hidden')) closeAuthModal(); });

function showAlert(message, type = 'error') {
  modalAlert.textContent = message;
  modalAlert.className   = `modal-alert ${type}`;
}
function clearAlert() {
  modalAlert.textContent = '';
  modalAlert.className   = 'modal-alert hidden';
}

// Forgot password panel
const forgotUsername = document.getElementById('forgot-username');

btnForgotPassword.addEventListener('click', () => {
  activeAuthModal = 'forgot';
  loginForm.classList.add('hidden');
  forgotPanel.classList.remove('hidden');
  if (forgotUsername) forgotUsername.value = '';
  clearAlert();
  authHistoryDepth++;
  commitHistory('push', { authModal: 'forgot' });
});
btnForgotBack.addEventListener('click', () => {
  if (authHistoryDepth > 1 && window.history.state?.authModal === 'forgot') {
    authHistoryDepth--;
    window.history.back();
  } else {
    activeAuthModal = 'login';
    forgotPanel.classList.add('hidden');
    loginForm.classList.remove('hidden');
    clearAlert();
    commitHistory('replace', { authModal: 'login' });
  }
});

btnForgotSend.addEventListener('click', async () => {
  const username = forgotUsername?.value.trim();
  if (!username) { showAlert('Please enter your username.'); return; }

  btnForgotSend.disabled = true;
  btnForgotSend.textContent = 'Sending...';

  try {
    const redirectTo = window.location.origin + window.location.pathname + '#reset-password';
    const { data: fnData, error: fnErr } = await supabase.functions.invoke('request-password-reset', {
      body: { username, redirectTo }
    });

    if (fnErr || fnData?.error) {
      let errMsg = fnData?.error || fnErr?.message || 'Unable to process reset request.';
      if (fnErr?.context && typeof fnErr.context.json === 'function') {
        try {
          const ctxBody = await fnErr.context.json();
          if (ctxBody?.error) errMsg = ctxBody.error;
        } catch {}
      }
      showAlert(errMsg);
      return;
    }

    if (fnData?.hasRealEmail && fnData?.email) {
      const { error: resetErr } = await supabase.auth.resetPasswordForEmail(fnData.email, { redirectTo });
      if (resetErr) {
        showAlert(resetErr.message);
        return;
      }
      showAlert(`Password reset link sent to your registered email${fnData.maskedEmail ? ` (${fnData.maskedEmail})` : ''}. Check your inbox and spam folder.`, 'success');
    } else if (fnData?.hasRealEmail && fnData?.emailSentByFunction) {
      showAlert(`Password reset link sent to your registered email${fnData.maskedEmail ? ` (${fnData.maskedEmail})` : ''}. Check your inbox and spam folder.`, 'success');
    } else {
      const contact = fnData?.adminEmail || ADMIN_SUPPORT_EMAIL;
      showAlert(fnData?.adminNotifiedByEmail
        ? `No email is linked to your account. We sent your reset request to the admin. Please contact ${contact} for help.`
        : `No email is linked to your account. Your request is recorded for the admin. Please contact ${contact} for help.`, 'success');
    }
  } catch (err) {
    showAlert(err.message || 'Something went wrong.');
  } finally {
    btnForgotSend.disabled = false;
    btnForgotSend.textContent = 'Send Link';
  }
});

/* ==========================================================================
   REGISTER
   ========================================================================== */
registerForm.addEventListener('submit', async e => {
  e.preventDefault();
  clearAlert();

  const username        = document.getElementById('reg-username').value.trim();
  const emailInput      = document.getElementById('reg-email').value.trim();
  const password        = document.getElementById('reg-password').value;
  const confirmPassword = document.getElementById('reg-confirm-password').value;
  const submitBtn       = document.getElementById('btn-reg-submit');

  if (username.length < 3)       { showAlert('Username must be at least 3 characters.'); return; }
  if (password !== confirmPassword) { showAlert('Passwords do not match.'); return; }
  if (password.length < 6)       { showAlert('Password must be at least 6 characters.'); return; }

  // Email: if blank, generate placeholder so Supabase is happy
  const emailToUse = emailInput || `${username.toLowerCase().replace(/[^a-z0-9]/g, '')}@contest.local`;
  const hasRealEmail = !!emailInput;

  submitBtn.disabled    = true;
  submitBtn.textContent = 'Registering...';

  try {
    // Check username availability
    const { data: isAvailable } = await supabase.rpc('check_username_available', { p_username: username });
    if (isAvailable === false) {
      showAlert('Username is already taken. Please choose another.');
      submitBtn.disabled = false; submitBtn.textContent = 'Register'; return;
    }

    const { data: authData, error: signUpError } = await supabase.auth.signUp({
      email: emailToUse,
      password,
      options: {
        data: { username, real_email: hasRealEmail ? emailInput : null }
      }
    });

    if (signUpError) {
      showAlert(signUpError.message);
      submitBtn.disabled = false; submitBtn.textContent = 'Register'; return;
    }

    // Auto-confirm handles it; if no session yet, sign in
    if (!authData.session) {
      const { error: loginErr } = await supabase.auth.signInWithPassword({ email: emailToUse, password });
      if (loginErr) { showAlert('Registration successful! Please log in.'); switchTab('login'); submitBtn.disabled = false; submitBtn.textContent = 'Register'; return; }
    } else if (authData.user) {
      currentUser = authData.user;
    }

    await storeIpAddress();
    await checkBanStatus();

    showAlert('Welcome! Account created.', 'success');
    setTimeout(() => {
      authHistoryDepth = 0;
      closeAuthModal({ skipHistory: true });
      showView('dashboard', { historyMode: 'replace' });
    }, 500);
  } catch (err) {
    showAlert(err.message || 'An unexpected error occurred.');
  } finally {
    submitBtn.disabled = false; submitBtn.textContent = 'Register';
  }
});

/* ==========================================================================
   LOGIN
   ========================================================================== */
loginForm.addEventListener('submit', async e => {
  e.preventDefault();
  clearAlert();

  const userInput = document.getElementById('login-username').value.trim();
  const password  = document.getElementById('login-password').value;
  const submitBtn = document.getElementById('btn-login-submit');

  submitBtn.disabled = true; submitBtn.textContent = 'Logging in...';

  try {
    let emailToUse = userInput;

    if (!userInput.includes('@')) {
      const { data: resolvedEmail, error: rpcErr } = await supabase.rpc('get_email_by_username', { p_username: userInput });
      if (rpcErr || !resolvedEmail) {
        showAlert('Username not found. Please check spelling or register.');
        submitBtn.disabled = false; submitBtn.textContent = 'Login'; return;
      }
      emailToUse = resolvedEmail;
    }

    const { data: signInData, error: signInErr } = await supabase.auth.signInWithPassword({ email: emailToUse, password });
    if (signInErr) {
      showAlert(signInErr.message || 'Invalid username or password.');
      submitBtn.disabled = false; submitBtn.textContent = 'Login'; return;
    }

    if (signInData?.user) {
      await loadUserProfile(signInData.user);
    }

    // Store IP address & check ban status
    await storeIpAddress();
    await checkBanStatus();

    showAlert('Logged in!', 'success');
    setTimeout(() => {
      authHistoryDepth = 0;
      closeAuthModal({ skipHistory: true });
      showView('dashboard', { historyMode: 'replace' });
    }, 400);
  } catch (err) {
    showAlert(err.message || 'Login failed.');
  } finally {
    submitBtn.disabled = false; submitBtn.textContent = 'Login';
  }
});

let cachedClientIpsPromise = null;

async function fetchClientIps(forceRefresh = false) {
  if (!forceRefresh && cachedClientIpsPromise) return cachedClientIpsPromise;

  const tryJsonIp = async (url, extract) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3500);
    try {
      const res = await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
      if (!res.ok) return null;
      const text = await res.text();
      return extract(text)?.trim() || null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };

  cachedClientIpsPromise = Promise.all([
    tryJsonIp('https://api.ipify.org?format=json', t => JSON.parse(t).ip),
    tryJsonIp('https://api64.ipify.org?format=json', t => JSON.parse(t).ip),
    tryJsonIp('https://ipapi.co/json/', t => JSON.parse(t).ip),
    tryJsonIp('https://www.cloudflare.com/cdn-cgi/trace', t => t.match(/^ip=(.+)$/m)?.[1])
  ]).then(results => [...new Set(results.filter(Boolean))]);

  return cachedClientIpsPromise;
}

async function storeIpAddress() {
  if (!currentUser) return null;
  try {
    const ips = await fetchClientIps();
    const primaryIp = ips[0];
    if (!primaryIp) return null;
    const { error } = await supabase
      .from('profiles')
      .update({ ip_address: primaryIp })
      .eq('id', currentUser.id);
    if (!error && currentProfile) currentProfile.ip_address = primaryIp;
    return primaryIp;
  } catch {
    return null;
  }
}

/* ==========================================================================
   PASSWORD RESET (hash-based SPA routing)
   ========================================================================== */
resetForm?.addEventListener('submit', async e => {
  e.preventDefault();
  const np = newPassword.value;
  const cp = confirmNewPass.value;

  function showResetAlert(msg, type = 'error') {
    resetAlert.textContent = msg;
    resetAlert.className   = `modal-alert ${type}`;
  }

  if (np !== cp)   { showResetAlert('Passwords do not match.'); return; }
  if (np.length < 6) { showResetAlert('Password must be at least 6 characters.'); return; }

  btnResetSubmit.disabled    = true;
  btnResetSubmit.textContent = 'Updating...';

  const { error } = await supabase.auth.updateUser({ password: np });
  if (error) {
    showResetAlert(error.message);
  } else {
    showResetAlert('Password updated! Redirecting...', 'success');
    setTimeout(() => { showView('home'); }, 2000);
  }
  btnResetSubmit.disabled    = false;
  btnResetSubmit.textContent = 'Update Password';
});

function checkResetPasswordHash() {
  // Supabase appends #access_token=... or type=recovery to the URL
  const hash = window.location.hash;
  if (hash.includes('type=recovery') || hash.includes('type=password_reset')) {
    showView('reset', { historyMode: 'replace' });
  }
}

/* ==========================================================================
   USER PROFILE & SESSION
   ========================================================================== */
async function loadUserProfile(user) {
  if (!user) {
    currentUser    = null;
    currentProfile = null;
    updateUIForAuth(null, null);
    return;
  }
  currentUser = user;

  try {
    const { data: profile, error } = await supabase
      .from('profiles')
      .select('id, username, email, ip_address, avatar_url, avatar_path, cloudinary_public_id')
      .eq('id', user.id)
      .single();

    currentProfile = (!error && profile) ? profile : {
      id: user.id,
      username: user.user_metadata?.username || user.email?.split('@')[0] || 'Contestant',
      email: user.email,
      ip_address: null,
      avatar_url: null,
      avatar_path: null,
      cloudinary_public_id: null
    };
  } catch {
    currentProfile = {
      id: user.id,
      username: user.user_metadata?.username || user.email?.split('@')[0] || 'Contestant',
      email: user.email,
      ip_address: null,
      avatar_url: null,
      avatar_path: null,
      cloudinary_public_id: null
    };
  }

  updateUIForAuth(currentUser, currentProfile);
  if (!currentProfile.ip_address) {
    storeIpAddress().then(() => checkBanStatus());
  } else {
    checkBanStatus();
  }
}

function updateUIForAuth(user, profile) {
  if (user && profile) {
    btnOpenLogin.classList.add('hidden');
    userAvatarPill.classList.remove('hidden');

    const initial = (profile.username || 'U').charAt(0).toUpperCase();
    if (userAvatarInitial) userAvatarInitial.textContent = initial;

    // Show pfp image in nav if available
    if (profile.avatar_url && navPfpImg) {
      applyProgressiveImage(navPfpImg, userAvatarPill, profile.avatar_url, { variant: 'thumb', eager: true });
      navPfpImg.classList.remove('hidden');
      if (userAvatarInitial) userAvatarInitial.classList.add('hidden');
    } else {
      navPfpImg?.classList.add('hidden');
      userAvatarInitial?.classList.remove('hidden');
    }

    if (heroCtaText) heroCtaText.textContent = 'Dashboard';
  } else {
    adminInspectProfile = null;
    btnOpenLogin.classList.remove('hidden');
    userAvatarPill.classList.add('hidden');
    if (heroCtaText) heroCtaText.textContent = 'Participate';
    slides = Array.from({ length: SLIDE_COUNT }, () => createEmptySlide());
    currentSlide = 0;
    if (!dashboardView.classList.contains('hidden') || !adminView.classList.contains('hidden')) {
      showView('home', { historyMode: 'replace' });
    }
  }
}

/* ==========================================================================
   DASHBOARD PROFILE HEADER ANIMATION & PROFILE PICTURE TOOLTIP
   ========================================================================== */
let dashPfpTipShowTimer = null;
let dashPfpTipFadeTimer = null;
let dashPfpTipHideTimer = null;
let dashHeaderAnimStartedAt = 0;

function getLocalDateKey() {
  return new Date().toLocaleDateString('en-CA');
}

function hideProfilePicTooltip(immediate = false) {
  clearTimeout(dashPfpTipShowTimer);
  clearTimeout(dashPfpTipFadeTimer);
  clearTimeout(dashPfpTipHideTimer);
  if (!dashPfpTooltip) return;
  if (immediate) {
    dashPfpTooltip.classList.remove('is-visible', 'is-fading');
    dashPfpTooltip.setAttribute('aria-hidden', 'true');
    return;
  }
  if (!dashPfpTooltip.classList.contains('is-visible')) return;
  dashPfpTooltip.classList.add('is-fading');
  dashPfpTipHideTimer = setTimeout(() => {
    dashPfpTooltip.classList.remove('is-visible', 'is-fading');
    dashPfpTooltip.setAttribute('aria-hidden', 'true');
  }, 620);
}

function maybeScheduleProfilePicTooltip() {
  if (!dashPfpTooltip || !currentUser || !currentProfile) return;
  if (isAdminInspecting()) return;
  if (currentProfile.avatar_url) return;
  if (dashboardView.classList.contains('hidden')) return;

  const storageKey = `btf_pfp_tip_date_${currentUser.id}`;
  const todayKey = getLocalDateKey();
  try {
    if (localStorage.getItem(storageKey) === todayKey) return;
  } catch {}

  clearTimeout(dashPfpTipShowTimer);
  clearTimeout(dashPfpTipFadeTimer);
  clearTimeout(dashPfpTipHideTimer);

  // Wait for dashboard header slide-in animation (0.65s) and loading to settle
  const waitMs = Math.max(120, 720 - (Date.now() - dashHeaderAnimStartedAt));
  dashPfpTipShowTimer = setTimeout(() => {
    if (!currentUser || !currentProfile || currentProfile.avatar_url) return;
    if (dashboardView.classList.contains('hidden')) return;
    try {
      localStorage.setItem(storageKey, todayKey);
    } catch {}

    dashPfpTooltip.classList.remove('is-fading');
    void dashPfpTooltip.offsetWidth;
    dashPfpTooltip.classList.add('is-visible');
    dashPfpTooltip.setAttribute('aria-hidden', 'false');

    // Fade away automatically after a few seconds
    dashPfpTipFadeTimer = setTimeout(() => {
      hideProfilePicTooltip(false);
    }, 4500);
  }, waitMs);
}

function animateDashProfile() {
  const targetProfile = getDashboardTargetProfile();
  if (!targetProfile) return;

  hideProfilePicTooltip(true);
  dashHeaderAnimStartedAt = Date.now();

  // Set username
  if (dashUsernameDisplay) dashUsernameDisplay.textContent = targetProfile.username || 'Contestant';

  // Set pfp
  if (targetProfile.avatar_url && dashPfpImg) {
    applyProgressiveImage(dashPfpImg, dashPfpWrap, targetProfile.avatar_url, { variant: 'thumb', eager: true });
    dashPfpImg.classList.remove('hidden');
    if (dashPfpPlaceholder) dashPfpPlaceholder.style.display = 'none';
  } else {
    if (dashPfpImg) dashPfpImg.classList.add('hidden');
    if (dashPfpPlaceholder) {
      dashPfpPlaceholder.style.display = 'flex';
      dashPfpPlaceholder.textContent = (targetProfile.username || 'U').charAt(0).toUpperCase();
    }
  }

  // Slide-in animation
  if (dashProfileHeader) {
    dashProfileHeader.classList.remove('anim-in');
    void dashProfileHeader.offsetWidth; // reflow
    dashProfileHeader.classList.add('anim-in');
  }

  // Load existing submissions
  loadExistingSubmissions();
}

/* ==========================================================================
   PROFILE PICTURE UPLOAD
   ========================================================================== */
dashPfpWrap?.addEventListener('click', () => {
  if (isAdminInspecting()) return;
  hideProfilePicTooltip(false);
  dashPfpInput?.click();
});
dashPfpTooltip?.addEventListener('click', () => {
  if (isAdminInspecting()) return;
  hideProfilePicTooltip(false);
  dashPfpInput?.click();
});

dashPfpInput?.addEventListener('change', async e => {
  const file = e.target.files?.[0];
  if (!file) return;

  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    showSizeError('Choose a JPEG, PNG, or WebP profile photo. GIF uploads are disabled.');
    dashPfpInput.value = '';
    return;
  }

  // Instant local preview
  const localUrl = URL.createObjectURL(file);
  if (dashPfpImg) { dashPfpImg.src = localUrl; dashPfpImg.classList.remove('hidden'); }
  if (dashPfpPlaceholder) dashPfpPlaceholder.style.display = 'none';

  try {
    const uploaded = await uploadToCloudinary(file);
    const { error: profileErr } = await supabase.from('profiles').update({
      avatar_url: uploaded.secureUrl,
      avatar_path: null,
      cloudinary_public_id: uploaded.publicId
    }).eq('id', currentUser.id);
    if (profileErr) throw profileErr;
    currentProfile.avatar_url = uploaded.secureUrl;
    currentProfile.avatar_path = null;
    currentProfile.cloudinary_public_id = uploaded.publicId;

    if (dashPfpImg) applyProgressiveImage(dashPfpImg, dashPfpWrap, uploaded.secureUrl, { variant: 'thumb', eager: true });
    // Update nav pfp too
    if (navPfpImg) { applyProgressiveImage(navPfpImg, userAvatarPill, uploaded.secureUrl, { variant: 'thumb', eager: true }); navPfpImg.classList.remove('hidden'); }
    if (userAvatarInitial) userAvatarInitial.classList.add('hidden');

    showToast('Profile photo updated!');
  } catch (err) {
    showToast('Upload failed: ' + (err.message || 'unknown error'), true);
    // Revert preview
    if (currentProfile?.avatar_url) {
      if (dashPfpImg) applyProgressiveImage(dashPfpImg, dashPfpWrap, currentProfile.avatar_url, { variant: 'thumb', eager: true });
    } else {
      if (dashPfpImg) dashPfpImg.classList.add('hidden');
      if (dashPfpPlaceholder) dashPfpPlaceholder.style.display = 'flex';
    }
  }
  URL.revokeObjectURL(localUrl);
  dashPfpInput.value = '';
});

/* ==========================================================================
   SLIDE NAVIGATION & LIVE LANDSCAPE PREVIEW FIT
   ========================================================================== */
function fitPreviewImage() {
  if (!photoPreview || !photoSlot) return;
  const isLandscape = photoPreview.classList.contains('is-landscape');
  if (!isLandscape || !photoPreview.naturalWidth || !photoPreview.naturalHeight) {
    photoSlot.style.height = '';
    photoPreview.style.width = '';
    photoPreview.style.height = '';
    return;
  }
  const stageWidth = photoSlot.clientWidth;
  if (stageWidth <= 0) {
    requestAnimationFrame(fitPreviewImage);
    return;
  }
  const maxStageHeight = Math.min(window.innerHeight * 0.7, 560);
  const scale = Math.min(stageWidth / photoPreview.naturalHeight, maxStageHeight / photoPreview.naturalWidth);
  const renderedWidth = Math.max(1, Math.floor(photoPreview.naturalWidth * scale));
  const renderedHeight = Math.max(1, Math.floor(photoPreview.naturalHeight * scale));
  photoPreview.style.width = `${renderedWidth}px`;
  photoPreview.style.height = `${renderedHeight}px`;
  // Visual height after 90deg rotation equals renderedWidth
  photoSlot.style.height = `${Math.max(240, renderedWidth)}px`;
}

photoPreview?.addEventListener('load', fitPreviewImage);

function renderCurrentSlide() {
  const slide = slides[currentSlide];

  // Update counter
  slideCount.textContent = `${currentSlide + 1} of ${SLIDE_COUNT}`;

  // Show/hide slide nav
  const anyHasPhoto = slides.some(s => s.localUrl || s.imageUrl);
  slideNav.classList.toggle('hidden', !anyHasPhoto);

  // Arrow states
  slidePrev.disabled = (currentSlide === 0);
  slideNext.disabled = (currentSlide === SLIDE_COUNT - 1);

  // Photo display
  if (slide.localUrl || slide.imageUrl) {
    photoEmpty.classList.add('hidden');
    if (slide.localUrl) photoPreview.src = slide.localUrl;
    else applyProgressiveImage(photoPreview, photoSlot, slide.imageUrl, { variant: 'full', eager: true });
    photoPreview.classList.remove('hidden');
    photoSlot.classList.add('has-photo');
    photoPreview.classList.toggle('is-landscape', !!slide.isLandscape);
    requestAnimationFrame(fitPreviewImage);

    // Settings
    photoSettings.classList.remove('hidden');
    renderTagSelection(slide.category);
    cgCheck.checked = slide.isColorGraded;
    layoutRadios.forEach(radio => { radio.checked = !!slide.layoutSelected && radio.value === (slide.isLandscape ? 'landscape' : 'portrait'); });
    if (photoTitle) photoTitle.value = slide.title || '';
    photoDesc.value = slide.description || '';
    photoSettings.style.animation = 'none';
    void photoSettings.offsetWidth;
    photoSettings.style.animation = '';
  } else {
    if (photoEmptyLabel) {
      photoEmptyLabel.textContent = isAdminInspecting()
        ? 'No photo in this slot (uploads disabled in admin view)'
        : 'Add photo here';
    }
    photoEmpty.classList.remove('hidden');
    photoPreview.classList.add('hidden');
    photoPreview.src = '';
    photoSlot.classList.remove('has-photo');
    photoSlot.style.height = '';
    photoPreview.style.width = '';
    photoPreview.style.height = '';
    photoPreview.classList.remove('is-landscape');
    photoSettings.classList.add('hidden');
  }
}

function renderTagSelection(selected) {
  tagSelector.querySelectorAll('.tag-btn').forEach(btn => {
    if (btn.dataset.tag === selected) {
      btn.classList.add('selected');
    } else {
      btn.classList.remove('selected');
    }
  });
}

slidePrev.addEventListener('click', () => {
  if (currentSlide > 0) { currentSlide--; renderCurrentSlide(); }
});

slideNext.addEventListener('click', () => {
  const slide = slides[currentSlide];
  // Validation: must have photo + tag + title before advancing
  if (slide.localUrl || slide.imageUrl) {
    if (!slide.category) {
      showToast('Please select a category tag for this photo.', true);
      return;
    }
    if (!slide.layoutSelected) { showToast('Please choose a photo layout.', true); return; }
    if (!slide.title || !slide.title.trim()) {
      showToast('Please enter a title for this photo.', true);
      photoTitle?.focus();
      return;
    }
    // Auto-save before advancing if not saved
    if (!slide.saved) autoSaveSlide(currentSlide);
  }
  if (currentSlide < SLIDE_COUNT - 1) {
    currentSlide++;
    renderCurrentSlide();
  }
});

/* ==========================================================================
   PHOTO UPLOAD
   ========================================================================== */
// Click empty area OR the slot itself → open file chooser (disabled in admin inspect mode)
photoEmpty.addEventListener('click', () => {
  if (isAdminInspecting()) return;
  photoInput.click();
});
photoSlot.addEventListener('click', e => {
  if (isAdminInspecting()) return;
  // Only trigger if clicking the empty state (not the preview image)
  if (!slides[currentSlide].localUrl && !slides[currentSlide].imageUrl) {
    photoInput.click();
  }
});

// Click preview image → replace photo (reset settings; disabled in admin inspect mode)
photoPreview.addEventListener('click', () => {
  if (isAdminInspecting()) return;
  photoInput.click();
});

photoInput.addEventListener('change', e => {
  if (isAdminInspecting()) {
    photoInput.value = '';
    return;
  }
  const file = e.target.files?.[0];
  if (!file) return;

  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    showSizeError('Choose a JPEG, PNG, or WebP photo. GIF uploads are disabled.');
    photoInput.value = '';
    return;
  }

  // Reset this slide's settings when replacing photo
  const oldLocalUrl = slides[currentSlide].localUrl;
  if (oldLocalUrl) URL.revokeObjectURL(oldLocalUrl);

  slides[currentSlide] = {
    ...createEmptySlide(),
    file,
    localUrl: URL.createObjectURL(file),
    // Keep imageUrl/imagePath from server if exists (will overwrite on save)
    imageUrl:  slides[currentSlide].imageUrl,
    imagePath: slides[currentSlide].imagePath
  };

  renderCurrentSlide();
  // Show slide nav once at least one photo added
  slideNav.classList.remove('hidden');
  photoInput.value = '';
});

function setDashLoading(isLoading) {
  if (!dashLoading) return;
  dashLoading.classList.toggle('hidden', !isLoading);
}

function createLoaderMarkup() {
  return `
    <div class="uiv-loader-wrap" aria-live="polite">
      <div class="uiv-loader">
        <span class="uiv-loader-text">loading</span>
        <span class="uiv-loader-bar"></span>
      </div>
    </div>
  `;
}

function initGuidelinesDropdown() {
  document.querySelectorAll('.guidelines-dropdown-btn').forEach(btn => {
    const panel = btn.closest('.rule-body')?.querySelector('.guidelines-dropdown-panel');
    if (!panel) return;
    btn.addEventListener('click', () => {
      const isExpanded = btn.getAttribute('aria-expanded') === 'true';
      const nextState = !isExpanded;
      btn.setAttribute('aria-expanded', String(nextState));
      panel.hidden = !nextState;
    });
  });
}
/* ==========================================================================
   TAG SELECTION (Max 3 categories total, max 2 photos per category)
   ========================================================================== */
function getOtherCategoryCounts(excludeIdx) {
  const counts = {};
  slides.forEach((s, i) => {
    if (i === excludeIdx) return;
    if ((s.localUrl || s.imageUrl) && s.category) {
      counts[s.category] = (counts[s.category] || 0) + 1;
    }
  });
  return counts;
}

tagSelector.addEventListener('click', e => {
  const btn = e.target.closest('.tag-btn');
  if (!btn) return;
  const tag = btn.dataset.tag;

  if (!isAdminInspecting()) {
    const counts = getOtherCategoryCounts(currentSlide);

    if ((counts[tag] || 0) >= 2) {
      showToast('Maximum 2 photos allowed per category.', true);
      return;
    }
    if (!counts[tag] && Object.keys(counts).length >= 3) {
      showToast('You can pick at most 3 categories.', true);
      return;
    }
  }

  slides[currentSlide].category = tag;
  slides[currentSlide].saved = false;
  renderTagSelection(tag);
});

cgCheck.addEventListener('change', () => {
  slides[currentSlide].isColorGraded = cgCheck.checked;
  slides[currentSlide].saved = false;
});

layoutRadios.forEach(radio => radio.addEventListener('change', () => {
  if (!radio.checked) return;
  slides[currentSlide].layoutSelected = true;
  slides[currentSlide].isLandscape = radio.value === 'landscape';
  slides[currentSlide].saved = false;
  photoPreview.classList.toggle('is-landscape', slides[currentSlide].isLandscape);
  requestAnimationFrame(fitPreviewImage);
}));

photoTitle?.addEventListener('input', () => {
  slides[currentSlide].title = photoTitle.value;
  slides[currentSlide].saved = false;
});

photoDesc.addEventListener('input', () => {
  slides[currentSlide].description = photoDesc.value;
  slides[currentSlide].saved = false;
});

/* ==========================================================================
   SAVE & DELETE PHOTO (Cloudinary + Supabase Storage Backup Sync)
   ========================================================================== */
function backupFileName(file) {
  const extension = (file.name.match(/\.[a-z0-9]+$/i)?.[0] || '.jpg').toLowerCase();
  return `${crypto.randomUUID()}${extension}`;
}

async function uploadSubmissionBackup(file) {
  if (!currentUser || !file) throw new Error('You must be signed in before uploading a backup.');
  const backupFile = file.size > 24 * 1024 * 1024 ? await prepareUploadFile(file, 24 * 1024 * 1024) : file;
  const path = `${currentUser.id}/submissions/${backupFileName(backupFile)}`;
  const { error } = await supabase.storage.from(SUBMISSION_BACKUP_BUCKET).upload(path, backupFile, {
    cacheControl: '31536000',
    contentType: backupFile.type,
    upsert: false
  });
  if (error) throw new Error(`Supabase backup failed: ${error.message}`);
  return path;
}

async function removeSubmissionBackup(path) {
  if (!path) return;
  const bucket = path.includes('/submissions/') ? SUBMISSION_BACKUP_BUCKET : 'contest-photos';
  const { error } = await supabase.storage.from(bucket).remove([path]);
  if (error) throw new Error(`Supabase backup cleanup failed: ${error.message}`);
}

async function refreshDashboardLikesAndShowcase() {
  showcaseLoaded = false;
  const targetUserId = getDashboardTargetUserId();
  if (targetUserId) {
    const { data } = await supabase
      .from('submissions')
      .select('id,image_url,image_layout,title,category,slot')
      .eq('user_id', targetUserId)
      .order('slot');
    renderDashboardLikeCards(data || []);
  }
  initMainPhotoGallery();
}

async function persistSlide(idx) {
  const slide = slides[idx];
  const targetUserId = getDashboardTargetUserId();
  if (!targetUserId) throw new Error('You must be signed in.');

  if (isAdminInspecting()) {
    if (slide.file || !slide.imageUrl) {
      throw new Error('Uploads are disabled when viewing a participant dashboard.');
    }
    const { error: dbErr } = await supabase
      .from('submissions')
      .update({
        category: slide.category,
        is_color_graded: slide.isColorGraded,
        image_layout: slide.isLandscape ? 'landscape' : 'portrait',
        title: slide.title.trim(),
        description: slide.description.trim()
      })
      .eq('user_id', targetUserId)
      .eq('slot', idx + 1);
    if (dbErr) throw dbErr;
    slide.saved = true;
    return;
  }

  let newBackupPath = null;
  try {
    let imageUrl = slide.imageUrl;
    let cloudinaryPublicId = slide.cloudinaryPublicId;
    let imagePath = slide.imagePath;

    // Upload to Cloudinary and store backup copy in Supabase Storage.
    if (slide.file) {
      newBackupPath = await uploadSubmissionBackup(slide.file);
      const uploaded = await uploadToCloudinary(slide.file);
      imageUrl = uploaded.secureUrl;
      cloudinaryPublicId = uploaded.publicId;
      imagePath = newBackupPath;
    }

    const { error: dbErr } = await supabase.from('submissions').upsert({
      user_id: targetUserId,
      slot: idx + 1,
      image_url: imageUrl,
      image_path: imagePath,
      cloudinary_public_id: cloudinaryPublicId,
      category: slide.category,
      is_color_graded: slide.isColorGraded,
      image_layout: slide.isLandscape ? 'landscape' : 'portrait',
      title: slide.title.trim(),
      description: slide.description.trim()
    }, { onConflict: 'user_id,slot' });

    if (dbErr) throw dbErr;

    if (newBackupPath && slide.imagePath && slide.imagePath !== newBackupPath) {
      await removeSubmissionBackup(slide.imagePath).catch(() => {});
    }

    slide.imageUrl = imageUrl;
    slide.imagePath = imagePath;
    slide.cloudinaryPublicId = cloudinaryPublicId;
    if (slide.localUrl) URL.revokeObjectURL(slide.localUrl);
    slide.localUrl = null;
    slide.file = null;
    slide.saved = true;
  } catch (err) {
    if (newBackupPath) await removeSubmissionBackup(newBackupPath).catch(() => {});
    throw err;
  }
}

savePhotoBtn.addEventListener('click', () => saveSlide(currentSlide));
deletePhotoBtn?.addEventListener('click', () => deleteSlide(currentSlide));

async function deleteSlide(idx) {
  const slide = slides[idx];
  const targetUserId = getDashboardTargetUserId();
  if (!targetUserId || (!slide.file && !slide.localUrl && !slide.imageUrl)) return;

  if (deletePhotoBtn) deletePhotoBtn.disabled = true;
  if (deletePhotoLabel) deletePhotoLabel.textContent = 'Deleting...';
  setDashLoading(true);

  try {
    if (slide.saved || slide.imageUrl) {
      const { error: dbErr } = await supabase
        .from('submissions')
        .delete()
        .eq('user_id', targetUserId)
        .eq('slot', idx + 1);
      if (dbErr) throw dbErr;
    }

    if (slide.imagePath) await removeSubmissionBackup(slide.imagePath).catch(() => {});

    if (slide.localUrl) URL.revokeObjectURL(slide.localUrl);
    slides[idx] = createEmptySlide();
    renderCurrentSlide();
    refreshDashboardLikesAndShowcase();
    showToast('Photo deleted.');
  } catch (err) {
    showToast('Delete failed: ' + (err.message || 'unknown error'), true);
  } finally {
    setDashLoading(false);
    if (deletePhotoBtn) deletePhotoBtn.disabled = false;
    if (deletePhotoLabel) deletePhotoLabel.textContent = 'Delete';
  }
}

async function saveSlide(idx) {
  const slide = slides[idx];
  if (!slide.file && !slide.imageUrl) { showToast('No photo to save.', true); return; }
  if (!slide.category) { showToast('Please select a category tag.', true); return; }
  if (!slide.layoutSelected) { showToast('Please choose a photo layout.', true); return; }
  if (!slide.title || !slide.title.trim()) {
    showToast('Please enter a title for this photo.', true);
    photoTitle?.focus();
    return;
  }

  if (!isAdminInspecting()) {
    const counts = getOtherCategoryCounts(idx);
    if ((counts[slide.category] || 0) >= 2) {
      showToast('Maximum 2 photos allowed per category.', true);
      return;
    }
    if (!counts[slide.category] && Object.keys(counts).length >= 3) {
      showToast('You can pick at most 3 categories.', true);
      return;
    }
  }

  savePhotoBtn.disabled = true;
  if (savePhotoLabel) savePhotoLabel.textContent = 'Saving...';
  setDashLoading(true);

  try {
    await persistSlide(idx);
    renderCurrentSlide();
    refreshDashboardLikesAndShowcase();
    showToast('Photo saved!');
  } catch (err) {
    showToast('Save failed: ' + (err.message || 'unknown error'), true);
  } finally {
    setDashLoading(false);
    savePhotoBtn.disabled = false;
    if (savePhotoLabel) savePhotoLabel.textContent = 'Save';
  }
}

async function autoSaveSlide(idx) {
  const slide = slides[idx];
  if (!slide.file && !slide.imageUrl) return;
  if (!slide.category || !slide.layoutSelected || !slide.title || !slide.title.trim()) return;
  try {
    await persistSlide(idx);
    refreshDashboardLikesAndShowcase();
  } catch {}
}

/* ==========================================================================
   LOAD EXISTING SUBMISSIONS
   ========================================================================== */
async function loadExistingSubmissions() {
  const targetUserId = getDashboardTargetUserId();
  if (!targetUserId) return;
  slides = Array.from({ length: SLIDE_COUNT }, () => createEmptySlide());
  dashLikedSubmissions?.classList.add('hidden');
  setDashLoading(true);
  try {
    const { data, error } = await supabase
      .from('submissions')
      .select('*')
      .eq('user_id', targetUserId)
      .order('slot');

    if (error || !data || data.length === 0) {
      currentSlide = 0;
      renderCurrentSlide();
      return;
    }

    for (const sub of data) {
      const idx = (sub.slot || 1) - 1;
      if (idx < 0 || idx >= SLIDE_COUNT) continue;
      const decoded = decodeSubmissionMeta(sub.description, sub.title);
      slides[idx] = {
        file:          null,
        localUrl:      null,
        imageUrl:      sub.image_url,
        imagePath:     sub.image_path,
        cloudinaryPublicId: sub.cloudinary_public_id || null,
        category:      sub.category,
        isColorGraded: sub.is_color_graded,
        isLandscape: sub.image_layout === 'landscape' || sub.is_landscape === true,
        layoutSelected: true,
        title:         decoded.title,
        description:   decoded.description,
        saved:         true
      };
    }

    if (isAdminInspecting() && !slides[currentSlide]?.imageUrl) {
      const firstPopulatedIdx = slides.findIndex(s => s.imageUrl);
      if (firstPopulatedIdx >= 0) currentSlide = firstPopulatedIdx;
    }

    renderCurrentSlide();

    // Show slide nav if any loaded
    if (slides.some(s => s.imageUrl)) slideNav.classList.remove('hidden');
    renderDashboardLikeCards(data);
  } catch {} finally {
    setDashLoading(false);
    maybeScheduleProfilePicTooltip();
  }
}

/* ===========================================================================
   DAILY PHOTO SHOWCASE + MULTI-STEP SWIPE + ANONYMOUS POST BROWSER
   =========================================================================== */
let dailyPhotos = [];
let showcasePhotos = [];
let showcaseCategoryFilter = 'All';
const showcaseCategoryCache = new Map();
let showcaseIndex = 0;
let showcaseLoaded = false;
let showcaseDrag = null;
let galleryAutoplayTimer = null;
let galleryAutoplayResume = null;
let galleryGestureSwiped = false;
let showcaseWheelLocked = false;
let postSourcePhotos = [];
let postPhotos = [];
let postIndex = 0;
let postCategoryFilter = 'All';
let postGesture = null;
let postLikeUpdateInFlight = false;
let postBrowseAllPublicPhotos = false;
let postPublicPhotoPosition = null;
let postPublicPhotoPositionPromise = null;
let postPublicPhotoLoadInFlight = false;
const postPublicPhotoCache = new Map();
let postOrigin = 'home';
let postOriginScroll = 0;
const CANONICAL_CATEGORIES = ['Nature', 'Astrophotography', 'Portraits', 'Urban style', 'Miniature', 'Structure'];
const CATEGORY_ALIASES = {
  'Urban style': ['Urban style', 'Urban Theme', 'Urban'],
  Structure: ['Structure', 'Structures'],
  Miniature: ['Miniature', 'Miniatures']
};
const PHOTO_CATEGORIES = ['Nature', 'Astrophotography', 'Portraits', 'Urban style', 'Miniature', 'Structure', 'Clouds', 'Urban Theme', 'Structures', 'Miniatures', 'Urban'];
const PUBLIC_PHOTO_FIELDS = 'id,image_url,category,is_color_graded,image_layout,title,description,created_at';

function matchesCategoryFilter(photoCategory, filter) {
  if (!filter || filter === 'All') return true;
  const aliases = CATEGORY_ALIASES[filter] || [filter];
  return aliases.some(alias => alias.toLowerCase() === String(photoCategory || '').toLowerCase());
}

function normalisePhoto(photo) {
  return { ...photo, image_layout: photo.image_layout || (photo.is_landscape ? 'landscape' : 'portrait') };
}

async function getBannedUserIds() {
  try {
    const { data: bannedRows } = await supabase.from('banned_ips').select('ip_address');
    const bannedIps = (bannedRows || []).map(r => r.ip_address).filter(Boolean);
    if (!bannedIps.length) return [];
    const { data: profs } = await supabase.from('profiles').select('id').in('ip_address', bannedIps);
    return (profs || []).map(p => p.id).filter(Boolean);
  } catch {
    return [];
  }
}

async function fetchDailyPhotos() {
  if (showcaseLoaded) return dailyPhotos;
  const bannedUserIds = await getBannedUserIds();
  try {
    if (bannedUserIds.length > 0) throw new Error('Filter banned IP submissions');
    // Deterministically chooses up to 10 photos daily without duplicating assets.
    const { data, error } = await supabase.rpc('get_daily_random_photos');
    if (error) throw error;
    dailyPhotos = Array.isArray(data) ? data.map(normalisePhoto) : [];
    showcaseLoaded = true;
  } catch (error) {
    let query = supabase.from('submissions')
      .select(PUBLIC_PHOTO_FIELDS)
      .limit(100);
    if (bannedUserIds.length > 0) {
      query = query.not('user_id', 'in', `(${bannedUserIds.map(id => `"${id}"`).join(',')})`);
    }
    const { data } = await query;
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    const score = photo => {
      let hash = 0; const value = `${photo.id}-${day}`;
      for (let i = 0; i < value.length; i++) hash = ((hash << 5) - hash + value.charCodeAt(i)) | 0;
      return hash;
    };
    dailyPhotos = (data || []).sort((a, b) => score(a) - score(b)).slice(0, 10).map(normalisePhoto);
    showcaseLoaded = true;
  }
  return dailyPhotos;
}

async function applyCoverflowCategoryFilter(category, { skipHistory = false, preserveIndex = 0 } = {}) {
  const prevCategory = showcaseCategoryFilter;
  showcaseCategoryFilter = category;
  renderCoverflowFilterBar();
  const nextIndex = Math.max(0, preserveIndex || 0);
  const finishFilter = () => {
    showcaseIndex = Math.min(nextIndex, Math.max(0, showcasePhotos.length - 1));
    renderCoverflow(true);
    if (!skipHistory && prevCategory !== category) {
      commitHistory('push', { showcaseCategory: category, showcaseIndex });
    }
  };

  if (category === 'All') {
    showcasePhotos = [...dailyPhotos];
    finishFilter();
    return;
  }
  const fromDaily = dailyPhotos.filter(p => matchesCategoryFilter(p.category, category));
  if (fromDaily.length > 0) {
    showcasePhotos = fromDaily;
    finishFilter();
    return;
  }
  if (showcaseCategoryCache.has(category)) {
    showcasePhotos = showcaseCategoryCache.get(category);
    finishFilter();
    return;
  }
  const aliases = CATEGORY_ALIASES[category] || [category];
  const bannedIds = await getBannedUserIds();
  let query = supabase
    .from('submissions')
    .select(PUBLIC_PHOTO_FIELDS)
    .in('category', aliases)
    .order('created_at', { ascending: false })
    .limit(10);
  if (bannedIds.length > 0) {
    query = query.not('user_id', 'in', `(${bannedIds.join(',')})`);
  }
  const { data } = await query;
  const loaded = (data || []).map(normalisePhoto);
  showcaseCategoryCache.set(category, loaded);
  showcasePhotos = loaded;
  finishFilter();
}

function renderCoverflowFilterBar() {
  if (!coverflowFilters) return;
  const items = ['All', ...CANONICAL_CATEGORIES];
  coverflowFilters.replaceChildren();
  items.forEach(cat => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `coverflow-filter-btn${cat === showcaseCategoryFilter ? ' is-selected' : ''}`;
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', String(cat === showcaseCategoryFilter));
    btn.textContent = cat;
    btn.addEventListener('click', () => {
      pauseGalleryAutoplay();
      applyCoverflowCategoryFilter(cat);
    });
    coverflowFilters.appendChild(btn);
  });
}

function cardTransform(offset) {
  const magnitude = Math.abs(offset);
  const direction = Math.sign(offset) || 1;
  const isMobileGallery = window.matchMedia('(max-width: 599px)').matches;
  const x = direction * (isMobileGallery ? 112 : 60) * Math.sin(Math.min(magnitude, 3) * 0.65);
  const y = Math.min(isMobileGallery ? 34 : 54, magnitude * magnitude * (isMobileGallery ? 5 : 8));
  const z = 120 - Math.min(320, magnitude * 92);
  const rotation = offset === 0 ? 0 : direction * Math.min(42, 35 + (magnitude - 1) * 4);
  const scale = offset === 0 ? 1.04 : Math.max(isMobileGallery ? 0.60 : 0.54, (isMobileGallery ? 0.78 : 0.82) - (magnitude - 1) * 0.08);
  return `translate(-50%, -50%) translateX(${x}%) translateY(${y}px) translateZ(${z}px) rotateY(${rotation}deg) scale(${scale})`;
}

function renderCoverflow(forceRebuild = false) {
  if (!coverflowStage) return;
  showcaseEmpty?.classList.toggle('hidden', showcasePhotos.length > 0);
  const existing = coverflowStage.querySelectorAll('.coverflow-card');
  if (forceRebuild || existing.length !== showcasePhotos.length) {
    coverflowStage.replaceChildren();
    showcasePhotos.forEach((photo, index) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'coverflow-card';
      card.dataset.index = String(index);
      const img = document.createElement('img');
      img.alt = photo.title || photo.category || 'Contest photograph';
      img.className = photo.image_layout === 'landscape' ? 'is-landscape' : '';
      applyProgressiveImage(img, card, photo.image_url, { variant: 'thumb', eager: Math.abs(index - showcaseIndex) < 2 });
      const title = document.createElement('span');
      title.className = 'coverflow-title';
      title.textContent = photo.title || photo.category || 'Untitled';
      card.append(img, title);
      card.addEventListener('click', () => {
        if (galleryGestureSwiped) { galleryGestureSwiped = false; return; }
        openPostBrowser(showcasePhotos, index, { browseAllPublicPhotos: showcaseCategoryFilter === 'All' });
      });
      coverflowStage.appendChild(card);
    });
  }

  coverflowStage.querySelectorAll('.coverflow-card').forEach((card, index) => {
    let offset = index - showcaseIndex;
    if (offset > showcasePhotos.length / 2) offset -= showcasePhotos.length;
    if (offset < -showcasePhotos.length / 2) offset += showcasePhotos.length;
    const visible = Math.abs(offset) <= (window.matchMedia('(max-width: 599px)').matches ? 2 : 5);
    card.classList.toggle('is-active', offset === 0);
    card.style.transform = cardTransform(offset);
    card.style.opacity = visible ? String(Math.max(0.62, 0.98 - Math.abs(offset) * 0.09)) : '0';
    card.style.filter = offset === 0 ? 'none' : `blur(${Math.min(1.8, Math.abs(offset) * 0.55)}px) brightness(${Math.max(0.68, 1 - Math.abs(offset) * 0.1)})`;
    card.style.zIndex = String(100 - Math.abs(offset));
    card.style.pointerEvents = visible ? 'auto' : 'none';
    card.style.visibility = visible ? 'visible' : 'hidden';
    card.setAttribute('aria-label', `${offset === 0 ? 'Open' : 'Browse'} ${showcasePhotos[index].title || showcasePhotos[index].category || 'photo'}`);
  });
}

function setShowcaseIndex(next, { skipHistory = false } = {}) {
  if (!showcasePhotos.length) return;
  showcaseIndex = (next + showcasePhotos.length) % showcasePhotos.length;
  renderCoverflow();
  if (!skipHistory && !isRestoringHistory && activeView !== 'browse') {
    commitHistory('replace', { showcaseIndex });
  }
}

function stopGalleryAutoplay() {
  if (galleryAutoplayTimer) clearInterval(galleryAutoplayTimer);
  galleryAutoplayTimer = null;
}

function startGalleryAutoplay() {
  stopGalleryAutoplay();
  if (showcasePhotos.length < 2 || document.hidden) return;
  galleryAutoplayTimer = setInterval(() => setShowcaseIndex(showcaseIndex + 1), 4800);
}

function pauseGalleryAutoplay() {
  stopGalleryAutoplay();
  if (galleryAutoplayResume) clearTimeout(galleryAutoplayResume);
  galleryAutoplayResume = setTimeout(startGalleryAutoplay, 7000);
}

async function initMainPhotoGallery(initialCategory = null, initialPhotoId = null, initialPostCategory = 'All') {
  await fetchDailyPhotos();
  showcaseCategoryCache.clear();
  if (initialCategory && initialCategory !== 'All') {
    await applyCoverflowCategoryFilter(initialCategory, { skipHistory: true });
  } else {
    renderCoverflowFilterBar();
    showcasePhotos = showcaseCategoryFilter === 'All'
      ? [...dailyPhotos]
      : dailyPhotos.filter(p => matchesCategoryFilter(p.category, showcaseCategoryFilter));
    showcaseIndex = Math.min(showcaseIndex, Math.max(0, showcasePhotos.length - 1));
    renderCoverflow(true);
  }
  startGalleryAutoplay();

  if (initialPhotoId) {
    await openPostById(initialPhotoId, { category: initialPostCategory, skipHistory: true });
  }
}

function createHeartMarkup(id, count, disabled = true, filled = true) {
  return `<div class="heart-container contest-heart ${disabled ? 'is-static' : ''}" title="Like"><input class="checkbox contest-heart-checkbox" id="${id}" type="checkbox" ${filled ? 'checked' : ''} ${disabled ? 'disabled' : ''} aria-label="Like"><div class="svg-container contest-heart-svg"><svg viewBox="0 0 24 24" class="svg-outline contest-heart-outline" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M17.5,1.917a6.4,6.4,0,0,0-5.5,3.3,6.4,6.4,0,0,0-5.5-3.3A6.8,6.8,0,0,0,0,8.967c0,4.547,4.786,9.513,8.8,12.88a4.974,4.974,0,0,0,6.4,0C19.214,18.48,24,13.514,24,8.967A6.8,6.8,0,0,0,17.5,1.917Zm-3.585,18.4a2.973,2.973,0,0,1-3.83,0C4.947,16.006,2,11.87,2,8.967a4.8,4.8,0,0,1,4.5-5.05A4.8,4.8,0,0,1,11,8.967a1,1,0,0,0,2,0,4.8,4.8,0,0,1,4.5-5.05A4.8,4.8,0,0,1,22,8.967C22,11.87,19.053,16.006,13.915,20.313Z"></path></svg><svg viewBox="0 0 24 24" class="svg-filled contest-heart-filled" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M17.5,1.917a6.4,6.4,0,0,0-5.5,3.3,6.4,6.4,0,0,0-5.5-3.3A6.8,6.8,0,0,0,0,8.967c0,4.547,4.786,9.513,8.8,12.88a4.974,4.974,0,0,0,6.4,0C19.214,18.48,24,13.514,24,8.967A6.8,6.8,0,0,0,17.5,1.917Z"></path></svg><svg class="svg-celebrate contest-heart-celebrate" width="100" height="100" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><polygon points="10,10 20,20"></polygon><polygon points="10,50 20,50"></polygon><polygon points="20,80 30,70"></polygon><polygon points="90,10 80,20"></polygon><polygon points="90,50 80,50"></polygon><polygon points="80,80 70,70"></polygon></svg></div></div><span class="like-count">${count}</span>`;
}

async function fetchLikeCounts(ids) {
  if (!ids.length) return {};
  try {
    const { data, error } = await supabase.from('likes').select('photo_id').in('photo_id', ids);
    if (!error && Array.isArray(data)) {
      const map = {};
      for (const row of data) map[row.photo_id] = (map[row.photo_id] || 0) + 1;
      return map;
    }
  } catch {}
  try {
    const { data, error } = await supabase.rpc('get_submission_like_counts', { p_submission_ids: ids });
    if (!error && Array.isArray(data)) {
      return Object.fromEntries(data.map(row => [row.submission_id, Number(row.like_count)]));
    }
  } catch {}
  return {};
}

async function renderDashboardLikeCards(submissions) {
  if (!dashLikedSubmissions) return;
  if (!submissions?.length) { dashLikedSubmissions.classList.add('hidden'); return; }
  const counts = await fetchLikeCounts(submissions.map(sub => sub.id));
  const ownerHeading = isAdminInspecting()
    ? `${adminInspectProfile?.username || 'Participant'}'s photos`
    : 'Your photos';
  dashLikedSubmissions.innerHTML = '';
  const headingEl = document.createElement('h3');
  headingEl.textContent = ownerHeading;
  dashLikedSubmissions.appendChild(headingEl);
  const grid = document.createElement('div');
  grid.className = 'dash-liked-grid';
  submissions.forEach(sub => {
    const card = document.createElement('article');
    card.className = 'dash-liked-card';
    const img = document.createElement('img');
    img.alt = sub.title || sub.category || 'Submitted photo';
    img.className = sub.image_layout === 'landscape' ? 'is-landscape' : '';
    applyProgressiveImage(img, card, sub.image_url, { variant: 'thumb' });
    const meta = document.createElement('div');
    meta.className = 'dash-liked-meta';
    meta.innerHTML = createHeartMarkup(`dash-like-${sub.id}`, counts[sub.id] || 0);
    card.append(img, meta); grid.appendChild(card);
  });
  dashLikedSubmissions.appendChild(grid);
  dashLikedSubmissions.classList.remove('hidden');
}

async function syncPostLike(photo) {
  const controls = [postLike, postLikeMobile].filter(Boolean);
  if (!controls.length) return;
  controls.forEach(control => { control.checked = false; });
  if (!photo?.id) return;

  try {
    const { data: userData } = await supabase.auth.getUser();
    const activeUser = userData?.user;
    if (!activeUser || postPhotos[postIndex]?.id !== photo.id) return;

    const { data: likedRow, error: likeErr } = await supabase
      .from('likes')
      .select('id')
      .eq('photo_id', photo.id)
      .eq('user_id', activeUser.id)
      .maybeSingle();

    if (!likeErr && postPhotos[postIndex]?.id === photo.id) {
      controls.forEach(control => { control.checked = !!likedRow; });
    }
  } catch {}
}

function renderPostTags(category) {
  if (!postCategory) return;
  postCategory.replaceChildren();
  const tags = String(category || '').split(/[,|/]/).map(tag => tag.trim()).filter(Boolean);
  tags.forEach(tag => {
    const chip = document.createElement('span');
    chip.className = 'post-tag';
    chip.textContent = tag;
    postCategory.appendChild(chip);
  });
}

function setPostDrawerExpanded(expanded) {
  if (!postDrawer) return;
  postDrawer.style.transform = '';
  postDrawer.classList.remove('is-dragging');
  postDrawer.classList.toggle('is-expanded', expanded);
  postDrawerGrab?.setAttribute('aria-expanded', String(expanded));
}

let postFilterHistoryOpen = false;

function setPostFilterPopoverOpen(open, { skipHistory = false } = {}) {
  if (!postFilterPopover) return;
  const wasOpen = !postFilterPopover.classList.contains('hidden');
  postFilterPopover.classList.toggle('hidden', !open);
  postMenu?.setAttribute('aria-expanded', String(open));
  if (skipHistory || isRestoringHistory || activeView !== 'browse' || wasOpen === open) return;
  if (open) {
    postFilterHistoryOpen = true;
    commitHistory('push', { view: 'browse', postFilterOpen: true });
  } else if (postFilterHistoryOpen && window.history.state?.postFilterOpen) {
    postFilterHistoryOpen = false;
    window.history.back();
  } else {
    postFilterHistoryOpen = false;
    commitHistory('replace', { view: 'browse', postFilterOpen: false });
  }
}

function renderPostFilters() {
  if (!postFilterPopover) return;
  const categories = ['All', ...new Set([...PHOTO_CATEGORIES, ...postSourcePhotos.map(p => p.category).filter(Boolean)])];
  postFilterPopover.innerHTML = '<p class="post-filter-title">Filter photos</p>';
  categories.forEach(category => {
    const button = document.createElement('button');
    button.type = 'button'; button.textContent = category;
    button.className = category === postCategoryFilter ? 'selected' : '';
    button.addEventListener('click', async () => {
      postCategoryFilter = category;
      postFilterHistoryOpen = false;
      postFilterPopover.classList.add('hidden');
      postMenu?.setAttribute('aria-expanded', 'false');
      if (postMenu) postMenu.title = category === 'All' ? 'Filter by category' : `Filter: ${category}`;
      if (postBrowseAllPublicPhotos) {
        postPublicPhotoPosition = 0;
        postPublicPhotoCache.clear();
        await setPublicBrowserPhoto(0, 0, { skipHistory: true });
      } else {
        postPhotos = category === 'All' ? [...postSourcePhotos] : postSourcePhotos.filter(p => matchesCategoryFilter(p.category, category));
        postIndex = 0;
        renderPost();
      }
      renderPostFilters();
      commitHistory('push', {
        view: 'browse',
        postCategory: category,
        postFilterOpen: false,
        postPhotoId: postPhotos[postIndex]?.id || null
      });
    });
    postFilterPopover.appendChild(button);
  });
}

function buildPublicPhotoQuery(bannedIds = []) {
  let query = supabase
    .from('submissions')
    .select(PUBLIC_PHOTO_FIELDS)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false });
  if (postCategoryFilter !== 'All') {
    const aliases = CATEGORY_ALIASES[postCategoryFilter];
    query = aliases ? query.in('category', aliases) : query.eq('category', postCategoryFilter);
  }
  if (bannedIds.length > 0) {
    query = query.not('user_id', 'in', `(${bannedIds.join(',')})`);
  }
  return query;
}

async function getPublicPhotoAt(position) {
  const cacheKey = `${postCategoryFilter}:${position}`;
  if (postPublicPhotoCache.has(cacheKey)) return postPublicPhotoCache.get(cacheKey);
  const bannedIds = await getBannedUserIds();
  const { data, error } = await buildPublicPhotoQuery(bannedIds)
    .range(position, position)
    .maybeSingle();
  if (error) throw error;
  const photo = data ? normalisePhoto(data) : null;
  postPublicPhotoCache.set(cacheKey, photo);
  return photo;
}

function preparePublicPhotoPosition(photo) {
  postPublicPhotoPosition = null;
  if (!photo?.created_at || !photo?.id) return;
  const isSameOrNewer = `created_at.gt.${photo.created_at},and(created_at.eq.${photo.created_at},id.gt.${photo.id})`;
  postPublicPhotoPositionPromise = getBannedUserIds()
    .then(bannedIds => {
      let query = supabase
        .from('submissions')
        .select('id', { count: 'exact', head: true })
        .or(isSameOrNewer);
      if (bannedIds.length > 0) {
        query = query.not('user_id', 'in', `(${bannedIds.join(',')})`);
      }
      return query;
    })
    .then(({ count, error }) => {
      if (error) throw error;
      if (postBrowseAllPublicPhotos && postPhotos[postIndex]?.id === photo.id && postCategoryFilter === 'All') {
        postPublicPhotoPosition = count || 0;
        postPublicPhotoCache.set(`All:${postPublicPhotoPosition}`, photo);
      }
    })
    .catch(() => { postPublicPhotoPosition = null; });
}

async function setPublicBrowserPhoto(position, direction = 0, { skipHistory = false } = {}) {
  if (postPublicPhotoLoadInFlight) return false;
  postPublicPhotoLoadInFlight = true;
  postMedia?.classList.add('is-photo-loading');
  try {
    const photo = await getPublicPhotoAt(position);
    if (!photo) {
      showToast(direction > 0 ? 'You have reached the last photo.' : 'You are viewing the newest photo.');
      return false;
    }
    postPublicPhotoPosition = position;
    postPhotos = [photo];
    postIndex = 0;
    renderPost(direction);
    if (!skipHistory) {
      commitHistory('replace', {
        view: 'browse',
        postPhotoId: photo.id || null,
        postCategory: postCategoryFilter
      });
    }
    return true;
  } catch (error) {
    showToast(`Could not load the next photo: ${error.message || 'database request failed.'}`, true);
    return false;
  } finally {
    postPublicPhotoLoadInFlight = false;
    postMedia?.classList.remove('is-photo-loading');
  }
}

function playPostTransition(direction = 0) {
  if (!postImageFrame) return;
  postImageFrame.classList.remove('is-entering-next', 'is-entering-previous');
  if (!direction) return;
  void postImageFrame.offsetWidth;
  postImageFrame.classList.add(direction > 0 ? 'is-entering-next' : 'is-entering-previous');
}

function renderPost(direction = 0) {
  const photo = postPhotos[postIndex];
  if (!photo) {
    postMedia?.classList.add('is-empty');
    postImage?.removeAttribute('src');
    postTitle.textContent = 'No photos in this category yet';
    renderPostTags(postCategoryFilter);
    postDescription.textContent = '';
    postDescription.classList.add('hidden');
    document.querySelectorAll('.post-like-row').forEach(row => row.classList.add('hidden'));
    return;
  }
  postMedia?.classList.remove('is-empty');
  document.querySelectorAll('.post-like-row').forEach(row => row.classList.remove('hidden'));
  setPostDrawerExpanded(false);
  playPostTransition(direction);
  const decoded = decodeSubmissionMeta(photo.description, photo.title);
  postTitle.textContent = decoded.title || photo.category || 'Untitled';
  renderPostTags(photo.category);
  postDescription.textContent = decoded.description || '';
  postDescription.classList.toggle('hidden', !decoded.description);
  const isLandscape = photo.image_layout === 'landscape';
  postImage.classList.toggle('is-landscape', isLandscape);
  postImageFrame?.classList.toggle('is-landscape', isLandscape);
  postImage.alt = decoded.title || photo.category || 'Contest photograph';
  postImage.style.width = '';
  postImage.style.height = '';
  if (postImageFrame) {
    postImageFrame.style.width = '';
    postImageFrame.style.height = '';
  }
  postImage.classList.remove('post-image-enter');
  postImage.addEventListener('load', fitPostImage, { once: true });
  applyProgressiveImage(postImage, postImageFrame || postMedia, photo.image_url, { variant: 'full', eager: true });
  requestAnimationFrame(() => {
    postImage.classList.add('post-image-enter');
    if (postImage.complete) fitPostImage();
  });
  syncPostLike(photo);
}

function fitPostImage() {
  if (!postImage || !postMedia || !postImage.naturalWidth || !postImage.naturalHeight) return;
  if (!postImage.classList.contains('is-landscape')) {
    if (postImageFrame) {
      postImageFrame.style.width = '';
      postImageFrame.style.height = '';
    }
    return;
  }
  const mediaStyle = getComputedStyle(postMedia);
  const stageWidth = postMedia.clientWidth - parseFloat(mediaStyle.paddingLeft) - parseFloat(mediaStyle.paddingRight);
  const stageHeight = postMedia.clientHeight - parseFloat(mediaStyle.paddingTop) - parseFloat(mediaStyle.paddingBottom);
  if (stageWidth <= 0 || stageHeight <= 0) {
    requestAnimationFrame(fitPostImage);
    return;
  }
  // A 90deg rotation swaps the rendered dimensions; fit against swapped bounds.
  const scale = Math.min(stageWidth / postImage.naturalHeight, stageHeight / postImage.naturalWidth);
  const renderedWidth = Math.max(1, Math.floor(postImage.naturalWidth * scale));
  const renderedHeight = Math.max(1, Math.floor(postImage.naturalHeight * scale));
  postImage.style.width = `${renderedWidth}px`;
  postImage.style.height = `${renderedHeight}px`;
  if (postImageFrame) {
    postImageFrame.style.width = `${renderedHeight}px`;
    postImageFrame.style.height = `${renderedWidth}px`;
  }
}

function openPostBrowser(photos, index = 0, { browseAllPublicPhotos = false, initialCategory = 'All', skipHistory = false, origin = null, originScroll = null } = {}) {
  postSourcePhotos = (photos || []).map(normalisePhoto);
  postCategoryFilter = initialCategory || 'All';
  postPhotos = postCategoryFilter === 'All'
    ? [...postSourcePhotos]
    : postSourcePhotos.filter(p => matchesCategoryFilter(p.category, postCategoryFilter));
  if (!postPhotos.length && postSourcePhotos.length) postPhotos = [...postSourcePhotos];
  postIndex = Math.max(0, Math.min(index, postPhotos.length - 1));
  if (!postPhotos.length) return;
  postBrowseAllPublicPhotos = browseAllPublicPhotos;
  postPublicPhotoCache.clear();
  postPublicPhotoPositionPromise = null;
  postPublicPhotoPosition = null;
  if (postBrowseAllPublicPhotos) preparePublicPhotoPosition(postPhotos[postIndex]);
  if (postMenu) postMenu.title = postCategoryFilter === 'All' ? 'Filter by category' : `Filter: ${postCategoryFilter}`;
  postFilterHistoryOpen = false;
  postFilterPopover?.classList.add('hidden');
  postMenu?.setAttribute('aria-expanded', 'false');
  postOrigin = origin || (!adminView.classList.contains('hidden') ? 'admin' : !dashboardView.classList.contains('hidden') ? 'dashboard' : 'home');
  postOriginScroll = typeof originScroll === 'number' ? originScroll : window.scrollY;
  showView('browse', { historyMode: 'skip' });
  renderPostFilters();
  renderPost();
  if (!skipHistory) {
    browseHistoryDepth++;
    commitHistory('push', {
      view: 'browse',
      postPhotoId: postPhotos[postIndex]?.id || null,
      postCategory: postCategoryFilter,
      postFilterOpen: false,
      postDrawerExpanded: false,
      postOrigin,
      postOriginScroll
    });
  }
}

async function openPostById(photoId, { category = 'All', skipHistory = true, origin = 'home', originScroll = null } = {}) {
  if (!photoId) return false;
  const fromShowcase = [...showcasePhotos, ...dailyPhotos];
  const existingIdx = fromShowcase.findIndex(p => String(p.id) === String(photoId));
  if (existingIdx >= 0) {
    openPostBrowser(fromShowcase, existingIdx, {
      browseAllPublicPhotos: category === 'All',
      initialCategory: category,
      skipHistory,
      origin,
      originScroll
    });
    return true;
  }

  try {
    const bannedIds = await getBannedUserIds();
    let query = supabase
      .from('submissions')
      .select(PUBLIC_PHOTO_FIELDS)
      .eq('id', photoId);
    if (bannedIds.length > 0) {
      query = query.not('user_id', 'in', `(${bannedIds.join(',')})`);
    }
    const { data, error } = await query.maybeSingle();
    if (error || !data) {
      if (skipHistory) {
        showView('gallery', { historyMode: 'replace' });
      }
      return false;
    }
    openPostBrowser([normalisePhoto(data)], 0, {
      browseAllPublicPhotos: true,
      initialCategory: category,
      skipHistory,
      origin,
      originScroll
    });
    return true;
  } catch {
    return false;
  }
}

function closePostBrowser({ skipHistory = false } = {}) {
  if (!skipHistory && !isRestoringHistory && browseHistoryDepth > 0 && window.history.state?.view === 'browse') {
    browseHistoryDepth = Math.max(0, browseHistoryDepth - 1);
    window.history.back();
    return;
  }

  document.body.classList.remove('post-browser-open');
  postFilterHistoryOpen = false;
  postFilterPopover?.classList.add('hidden');
  postMenu?.setAttribute('aria-expanded', 'false');

  if (postOrigin === 'home') {
    postBrowser?.classList.add('hidden');
    homeView.classList.remove('hidden');
    activeView = activeHomeSection || 'gallery';
    syncNavPill(activeView === 'about' ? 'about' : activeView === 'rules' ? 'rules' : 'home');
    window.scrollTo({ top: postOriginScroll, behavior: 'auto' });
    updateHeroScrollVisibility();
    if (!skipHistory) {
      commitHistory('push', { view: activeView, homeSection: activeHomeSection, postPhotoId: null, postFilterOpen: false, scrollY: postOriginScroll });
    }
  } else {
    showView(postOrigin, { historyMode: skipHistory ? 'skip' : 'push' });
  }
}
async function movePost(direction) {
  if (postBrowseAllPublicPhotos) {
    if (postPublicPhotoPosition === null && postPublicPhotoPositionPromise) await postPublicPhotoPositionPromise;
    if (postPublicPhotoPosition === null) {
      showToast('Preparing the photo browser. Please swipe again.');
      return;
    }
    await setPublicBrowserPhoto(postPublicPhotoPosition + direction, direction);
    return;
  }
  if (postPhotos.length) {
    postIndex = (postIndex + direction + postPhotos.length) % postPhotos.length;
    renderPost(direction);
    commitHistory('replace', {
      view: 'browse',
      postPhotoId: postPhotos[postIndex]?.id || null,
      postCategory: postCategoryFilter
    });
  }
}

coverflowStage?.addEventListener('pointerdown', event => {
  showcaseDrag = { x: event.clientX, y: event.clientY };
  coverflowStage.classList.add('is-dragging');
});
coverflowStage?.addEventListener('pointerup', event => {
  coverflowStage.classList.remove('is-dragging');
  if (!showcaseDrag) return;
  const dx = event.clientX - showcaseDrag.x; const dy = event.clientY - showcaseDrag.y; showcaseDrag = null;
  if (Math.abs(dx) > 34 && Math.abs(dx) > Math.abs(dy)) {
    galleryGestureSwiped = true;
    setShowcaseIndex(showcaseIndex + (dx < 0 ? 1 : -1));
  }
});
coverflowStage?.addEventListener('pointercancel', () => {
  showcaseDrag = null;
  coverflowStage.classList.remove('is-dragging');
});
coverflowStage?.addEventListener('wheel', event => {
  const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
  if (Math.abs(delta) < 12 || showcaseWheelLocked) return;
  event.preventDefault();
  showcaseWheelLocked = true;
  setShowcaseIndex(showcaseIndex + (delta > 0 ? 1 : -1));
  pauseGalleryAutoplay();
  setTimeout(() => { showcaseWheelLocked = false; }, 360);
}, { passive: false });
coverflowPrev?.addEventListener('click', () => { setShowcaseIndex(showcaseIndex - 1); pauseGalleryAutoplay(); });
coverflowNext?.addEventListener('click', () => { setShowcaseIndex(showcaseIndex + 1); pauseGalleryAutoplay(); });
coverflowStage?.addEventListener('pointerdown', pauseGalleryAutoplay);
coverflowStage?.addEventListener('mouseenter', stopGalleryAutoplay);
coverflowStage?.addEventListener('mouseleave', startGalleryAutoplay);
coverflowStage?.addEventListener('focusin', stopGalleryAutoplay);
coverflowStage?.addEventListener('focusout', startGalleryAutoplay);
document.addEventListener('visibilitychange', () => { if (document.hidden) stopGalleryAutoplay(); else startGalleryAutoplay(); });
postMenu?.addEventListener('click', event => {
  event.stopPropagation();
  const isOpen = !postFilterPopover?.classList.contains('hidden');
  setPostFilterPopoverOpen(!isOpen);
});
document.addEventListener('click', event => {
  if (!postFilterPopover || postFilterPopover.classList.contains('hidden')) return;
  if (!event.target.closest('.post-filter-wrap')) {
    setPostFilterPopoverOpen(false);
  }
});
document.getElementById('post-browser-close')?.addEventListener('click', () => closePostBrowser());
document.getElementById('post-prev')?.addEventListener('click', () => movePost(-1));
document.getElementById('post-next')?.addEventListener('click', () => movePost(1));

async function updatePostLike(event) {
  const photo = postPhotos[postIndex];
  const checked = event.currentTarget.checked;
  const controls = [postLike, postLikeMobile].filter(Boolean);
  if (postLikeUpdateInFlight || !photo?.id) {
    controls.forEach(control => { control.checked = !checked; });
    return;
  }

  postLikeUpdateInFlight = true;
  try {
    const { data: authData, error: authErr } = await supabase.auth.getUser();
    const user = authData?.user;
    if (authErr || !user) {
      controls.forEach(control => { control.checked = false; });
      showToast('Please log in to like photos.', true);
      openAuthModal('login');
      return;
    }

    // Optimistic UI update
    controls.forEach(control => { control.checked = checked; });

    let dbErr = null;
    if (checked) {
      const { error } = await supabase
        .from('likes')
        .insert({ photo_id: photo.id, user_id: user.id });
      if (error && error.code !== '23505') dbErr = error;
    } else {
      const { error } = await supabase
        .from('likes')
        .delete()
        .eq('photo_id', photo.id)
        .eq('user_id', user.id);
      if (error) dbErr = error;
    }

    if (dbErr) {
      // Rollback optimistic checkbox
      controls.forEach(control => { control.checked = !checked; });
      const isRls = dbErr.code === '42501' || /row-level security/i.test(dbErr.message || '');
      showToast(
        isRls
          ? 'Permission denied by database policy. Please sign in again.'
          : `Could not update like: ${dbErr.message || 'database request failed.'}`,
        true
      );
    }
  } catch (err) {
    controls.forEach(control => { control.checked = !checked; });
    showToast(`Could not update like: ${err.message || 'unexpected error.'}`, true);
  } finally {
    postLikeUpdateInFlight = false;
  }
}
postLike?.addEventListener('change', updatePostLike);
postLikeMobile?.addEventListener('change', updatePostLike);

function bindPostSwipe(element) {
  element?.addEventListener('pointerdown', event => {
    postGesture = { x: event.clientX, y: event.clientY };
  });
  element?.addEventListener('pointerup', event => {
    if (!postGesture) return;
    const dx = event.clientX - postGesture.x;
    const dy = event.clientY - postGesture.y;
    const isMobileBrowser = window.matchMedia('(max-width: 599px)').matches;
    if (isMobileBrowser && Math.abs(dy) > 42 && Math.abs(dy) > Math.abs(dx)) {
      setPostDrawerExpanded(dy < 0);
    } else if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy)) {
      movePost(dx < 0 ? 1 : -1);
    }
    postGesture = null;
  });
  element?.addEventListener('pointercancel', () => { postGesture = null; });
}
bindPostSwipe(postMedia);

function bindMobileDrawerDrag() {
  if (!postDrawer) return;
  let dragState = null;
  let touchState = null;

  const isMobile = () => window.matchMedia('(max-width: 599px)').matches;
  const getCollapsedOffset = () => Math.max(0, postDrawer.offsetHeight - 76);

  // Touch drag/scroll handling for mobile browsers so scrolling back down at top
  // of the expanded description cleanly collapses the drawer instead of being
  // swallowed by browser overscroll / pointercancel.
  postDrawer.addEventListener('touchstart', event => {
    if (!isMobile() || event.touches.length !== 1) return;
    if (event.target.closest('button:not(#post-drawer-grab), input, a')) return;
    const touch = event.touches[0];
    const expanded = postDrawer.classList.contains('is-expanded');
    touchState = {
      startY: touch.clientY,
      anchorY: touch.clientY,
      startX: touch.clientX,
      lastY: touch.clientY,
      lastX: touch.clientX,
      expanded,
      isGrab: Boolean(event.target.closest('#post-drawer-grab')),
      baseOffset: expanded ? 0 : getCollapsedOffset(),
      maxOffset: getCollapsedOffset(),
      dragging: false
    };
  }, { passive: true });

  postDrawer.addEventListener('touchmove', event => {
    if (!touchState || event.touches.length !== 1) return;
    const touch = event.touches[0];
    touchState.lastY = touch.clientY;
    touchState.lastX = touch.clientX;
    const dx = touch.clientX - touchState.startX;

    if (!touchState.dragging) {
      const dyFromStart = touch.clientY - touchState.startY;
      if (Math.abs(dx) > Math.abs(dyFromStart) && Math.abs(dx) > 10) {
        return;
      }

      if (!touchState.expanded) {
        if (Math.abs(dyFromStart) >= 6) {
          touchState.dragging = true;
          touchState.anchorY = touchState.startY;
        }
      } else if (touchState.isGrab) {
        if (Math.abs(dyFromStart) >= 4) {
          touchState.dragging = true;
          touchState.anchorY = touchState.startY;
        }
      } else if (postDrawer.scrollTop > 1) {
        // Still scrolling inside an overflowing description; update anchor so if
        // the user reaches scrollTop === 0 and keeps pulling down, it closes cleanly.
        touchState.anchorY = touch.clientY;
        return;
      } else {
        const dyFromAnchor = touch.clientY - touchState.anchorY;
        if (dyFromAnchor > 6) {
          touchState.dragging = true;
        } else if (dyFromAnchor < -6) {
          // User is scrolling down inside a long description from the top
          touchState = null;
          return;
        }
      }
    }

    if (!touchState.dragging) return;
    event.preventDefault();
    const dy = touch.clientY - touchState.anchorY;
    postDrawer.classList.add('is-dragging');
    const nextOffset = Math.min(touchState.maxOffset, Math.max(0, touchState.baseOffset + dy));
    postDrawer.style.transform = `translateY(${nextOffset}px)`;
  }, { passive: false });

  const endTouch = () => {
    if (!touchState) return;
    const dy = touchState.lastY - touchState.anchorY;
    const dx = touchState.lastX - touchState.startX;
    const wasDragging = touchState.dragging;
    const wasExpanded = touchState.expanded;
    touchState = null;

    postDrawer.classList.remove('is-dragging');
    postDrawer.style.transform = '';
    if (wasDragging) {
      if (wasExpanded && dy > 32) setPostDrawerExpanded(false);
      else if (!wasExpanded && dy < -32) setPostDrawerExpanded(true);
    } else if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy)) {
      movePost(dx < 0 ? 1 : -1);
    }
  };

  postDrawer.addEventListener('touchend', endTouch);
  postDrawer.addEventListener('touchcancel', () => {
    touchState = null;
    postDrawer.classList.remove('is-dragging');
    postDrawer.style.transform = '';
  });

  // Mouse / pen fallback for narrow viewports or dev emulation
  postDrawer.addEventListener('pointerdown', event => {
    if (event.pointerType === 'touch') return;
    if (!isMobile()) return;
    if (event.target.closest('button:not(#post-drawer-grab), input, a')) return;
    const expanded = postDrawer.classList.contains('is-expanded');
    if (expanded && postDrawer.scrollTop > 0 && !event.target.closest('#post-drawer-grab')) return;
    const collapsedOffset = getCollapsedOffset();
    dragState = {
      startY: event.clientY,
      startX: event.clientX,
      baseOffset: expanded ? 0 : collapsedOffset,
      maxOffset: collapsedOffset,
      moved: false
    };
  });

  postDrawer.addEventListener('pointermove', event => {
    if (!dragState) return;
    const dy = event.clientY - dragState.startY;
    const dx = event.clientX - dragState.startX;
    if (!dragState.moved && Math.abs(dy) < 6 && Math.abs(dx) < 6) return;
    if (Math.abs(dx) > Math.abs(dy) && !dragState.moved) {
      return;
    }
    dragState.moved = true;
    postDrawer.classList.add('is-dragging');
    const nextOffset = Math.min(dragState.maxOffset, Math.max(0, dragState.baseOffset + dy));
    postDrawer.style.transform = `translateY(${nextOffset}px)`;
  });

  const endDrag = event => {
    if (!dragState) return;
    const dy = event.clientY - dragState.startY;
    const dx = event.clientX - dragState.startX;
    postDrawer.classList.remove('is-dragging');
    postDrawer.style.transform = '';
    if (dragState.moved) {
      if (dy < -36) setPostDrawerExpanded(true);
      else if (dy > 36) setPostDrawerExpanded(false);
    } else if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy)) {
      movePost(dx < 0 ? 1 : -1);
    }
    dragState = null;
  };

  postDrawer.addEventListener('pointerup', endDrag);
  postDrawer.addEventListener('pointercancel', () => {
    dragState = null;
    postDrawer.classList.remove('is-dragging');
    postDrawer.style.transform = '';
  });
  postDrawerGrab?.addEventListener('click', () => {
    if (!isMobile()) return;
    setPostDrawerExpanded(!postDrawer.classList.contains('is-expanded'));
  });
}
bindMobileDrawerDrag();

window.addEventListener('keydown', event => {
  if (!postBrowser?.classList.contains('hidden')) {
    if (event.key === 'ArrowLeft') movePost(-1);
    if (event.key === 'ArrowRight') movePost(1);
    if (event.key === 'Escape') {
      if (postFilterPopover && !postFilterPopover.classList.contains('hidden')) {
        setPostFilterPopoverOpen(false);
      } else {
        closePostBrowser();
      }
    }
  } else if (document.activeElement === coverflowStage) {
    if (event.key === 'ArrowLeft') setShowcaseIndex(showcaseIndex - 1);
    if (event.key === 'ArrowRight') setShowcaseIndex(showcaseIndex + 1);
  }
});
window.addEventListener('resize', () => {
  renderCoverflow();
  if (!dashboardView?.classList.contains('hidden')) requestAnimationFrame(fitPreviewImage);
  if (!postBrowser?.classList.contains('hidden')) requestAnimationFrame(fitPostImage);
});

/* ==========================================================================
   ADMIN DASHBOARD
   ========================================================================== */
let adminSnapshot = { profiles: [], submissions: [], resetCount: 0, bannedCount: 0 };

function updateAdminNotifBadge() {
  if (!adminNotifBadge) return;
  const missingBackups = adminSnapshot.submissions.filter(s => !s.image_path).length;
  const total = (adminSnapshot.resetCount || 0) + (missingBackups > 0 ? 1 : 0);
  adminNotifBadge.textContent = String(total);
  adminNotifBadge.classList.toggle('hidden', total === 0);
}

async function renderAdminSystemAlerts() {
  if (!adminSystemAlerts) return;
  adminSystemAlerts.innerHTML = '<p class="admin-reset-heading">System Alerts</p>';

  const alerts = [];
  const totalSubs = adminSnapshot.submissions.length;
  const missingBackups = adminSnapshot.submissions.filter(s => !s.image_path).length;
  const cloudinaryConfigured = Boolean(CLOUDINARY_CLOUD_NAME && CLOUDINARY_CLOUD_NAME !== 'YOUR_CLOUDINARY_CLOUD_NAME');

  alerts.push({
    level: cloudinaryConfigured ? 'is-ok' : 'is-warn',
    title: cloudinaryConfigured ? 'Cloudinary Upload Pipeline Active' : 'Cloudinary Cloud Name Missing',
    detail: cloudinaryConfigured
      ? `Cloud "${CLOUDINARY_CLOUD_NAME}" using preset "${CLOUDINARY_UPLOAD_PRESET}" with f_auto/q_auto CDN delivery.`
      : 'Set VITE_CLOUDINARY_CLOUD_NAME in your environment before deploying.'
  });

  if (missingBackups > 0) {
    alerts.push({
      level: 'is-warn',
      title: `${missingBackups} Submission${missingBackups === 1 ? '' : 's'} Without Supabase Backup`,
      detail: `${totalSubs - missingBackups} of ${totalSubs} submissions have a synced backup path in Supabase Storage.`
    });
  } else if (totalSubs > 0) {
    alerts.push({
      level: 'is-ok',
      title: 'Dual-Storage Backup Sync Healthy',
      detail: `All ${totalSubs} submissions are synced between Cloudinary and Supabase Storage.`
    });
  }

  try {
    const { count } = await supabase.from('banned_ips').select('id', { count: 'exact', head: true });
    adminSnapshot.bannedCount = count || 0;
    if (adminSnapshot.bannedCount > 0) {
      alerts.push({
        level: 'is-warn',
        title: `${adminSnapshot.bannedCount} IP Address${adminSnapshot.bannedCount === 1 ? '' : 'es'} Currently Banned`,
        detail: 'Manage blocked IPs under the Admin Abuse tab.'
      });
    }
  } catch {}

  if ((adminSnapshot.resetCount || 0) > 0) {
    alerts.push({
      level: 'is-warn',
      title: `${adminSnapshot.resetCount} Pending Password Reset Request${adminSnapshot.resetCount === 1 ? '' : 's'}`,
      detail: 'Review and copy recovery links or dismiss completed requests below.'
    });
  }

  for (const alert of alerts) {
    const card = document.createElement('div');
    card.className = `admin-alert-card ${alert.level}`;
    const title = document.createElement('span');
    title.className = 'admin-alert-title';
    title.textContent = alert.title;
    const detail = document.createElement('span');
    detail.className = 'admin-alert-detail';
    detail.textContent = alert.detail;
    card.append(title, detail);
    adminSystemAlerts.appendChild(card);
  }
  updateAdminNotifBadge();
}

function formatBytes(bytes) {
  const num = Number(bytes) || 0;
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  if (num < 1024 * 1024 * 1024) return `${(num / (1024 * 1024)).toFixed(2)} MB`;
  return `${(num / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

async function loadAdminStorageReport() {
  if (!adminStorageReport) return;
  adminStorageReport.innerHTML = createLoaderMarkup();

  try {
    let report = null;
    let rpcMissing = false;
    const { data, error } = await supabase.rpc('get_admin_storage_report');
    if (!error && data) {
      report = data;
    } else {
      rpcMissing = true;
      const [{ data: subs }, { data: profs }, { count: likesCount }] = await Promise.all([
        supabase.from('submissions').select('id,image_url,image_path,cloudinary_public_id,image_layout,is_color_graded'),
        supabase.from('profiles').select('id,avatar_url,cloudinary_public_id'),
        supabase.from('likes').select('id', { count: 'exact', head: true })
      ]);
      const sList = subs || [];
      const pList = profs || [];
      report = {
        buckets: [],
        orphaned_backups: { count: 0, total_bytes: 0 },
        submissions: {
          total_submissions: sList.length,
          with_cloudinary: sList.filter(s => s.cloudinary_public_id || (s.image_url || '').includes('res.cloudinary.com')).length,
          with_backup: sList.filter(s => !!s.image_path).length,
          missing_backup: sList.filter(s => !s.image_path).length,
          landscape_count: sList.filter(s => s.image_layout === 'landscape').length,
          portrait_count: sList.filter(s => s.image_layout !== 'landscape').length,
          color_graded_count: sList.filter(s => s.is_color_graded).length,
          total_likes: likesCount || 0
        },
        profiles: {
          total_users: pList.length,
          users_with_avatar: pList.filter(p => !!p.avatar_url).length,
          cloudinary_avatars: pList.filter(p => p.cloudinary_public_id || (p.avatar_url || '').includes('res.cloudinary.com')).length
        }
      };
    }

    adminStorageReport.innerHTML = '';
    const grid = document.createElement('div');
    grid.className = 'admin-storage-grid';

    // 1. Supabase Storage Card
    const supaCard = document.createElement('section');
    supaCard.className = 'admin-storage-card';
    const totalSupaBytes = (report.buckets || []).reduce((sum, b) => sum + (Number(b.total_bytes) || 0), 0);
    const totalSupaFiles = (report.buckets || []).reduce((sum, b) => sum + (Number(b.file_count) || 0), 0);
    const supaQuotaBytes = 1024 * 1024 * 1024; // 1 GB Free-tier reference
    const supaPct = Math.min(100, Math.round((totalSupaBytes / supaQuotaBytes) * 1000) / 10);

    supaCard.innerHTML = `
      <div class="admin-storage-card-head">
        <h2 class="admin-storage-card-title">Supabase Storage</h2>
        <span class="admin-storage-pill">${rpcMissing ? 'Fallback View' : `${formatBytes(totalSupaBytes)} / 1 GB`}</span>
      </div>
      <div class="admin-storage-meter" aria-label="Supabase storage usage">
        <div class="admin-storage-meter-fill" style="width: ${supaPct}%"></div>
      </div>
    `;
    const supaRows = document.createElement('div');
    supaRows.className = 'admin-storage-rows';
    if (report.buckets?.length) {
      for (const b of report.buckets) {
        const row = document.createElement('div');
        row.className = 'admin-storage-row';
        row.innerHTML = `<span>${b.name} (${b.public ? 'public' : 'private'})</span><strong>${b.file_count} files &middot; ${formatBytes(b.total_bytes)}</strong>`;
        supaRows.appendChild(row);
      }
      const orphanRow = document.createElement('div');
      orphanRow.className = 'admin-storage-row';
      orphanRow.innerHTML = `<span>Orphaned backups</span><strong>${report.orphaned_backups?.count || 0} (${formatBytes(report.orphaned_backups?.total_bytes || 0)})</strong>`;
      supaRows.appendChild(orphanRow);
    } else {
      const note = document.createElement('p');
      note.className = 'admin-storage-note';
      note.textContent = 'Run the latest SQL migration (get_admin_storage_report & submission-backups) in Supabase to inspect per-bucket byte totals.';
      supaRows.appendChild(note);
    }
    const syncRow = document.createElement('div');
    syncRow.className = 'admin-storage-row';
    syncRow.innerHTML = `<span>Total objects / Backed-up entries</span><strong>${totalSupaFiles} objs &middot; ${report.submissions?.with_backup || 0}/${report.submissions?.total_submissions || 0} synced</strong>`;
    supaRows.appendChild(syncRow);
    supaCard.appendChild(supaRows);

    // 2. Cloudinary Card
    const cloudCard = document.createElement('section');
    cloudCard.className = 'admin-storage-card';
    const totalCloudAssets = (report.submissions?.with_cloudinary || 0) + (report.profiles?.cloudinary_avatars || 0);
    cloudCard.innerHTML = `
      <div class="admin-storage-card-head">
        <h2 class="admin-storage-card-title">Cloudinary CDN</h2>
        <span class="admin-storage-pill">${totalCloudAssets} tracked assets</span>
      </div>
      <div class="admin-storage-rows">
        <div class="admin-storage-row"><span>Cloud / Upload Preset</span><strong>${CLOUDINARY_CLOUD_NAME || 'Unset'} / ${CLOUDINARY_UPLOAD_PRESET}</strong></div>
        <div class="admin-storage-row"><span>Submission assets</span><strong>${report.submissions?.with_cloudinary || 0} / ${report.submissions?.total_submissions || 0}</strong></div>
        <div class="admin-storage-row"><span>Profile avatars</span><strong>${report.profiles?.cloudinary_avatars || 0} / ${report.profiles?.total_users || 0}</strong></div>
        <div class="admin-storage-row"><span>Orientation split (P / L)</span><strong>${report.submissions?.portrait_count || 0} / ${report.submissions?.landscape_count || 0}</strong></div>
        <div class="admin-storage-row"><span>Colour graded / Total likes</span><strong>${report.submissions?.color_graded_count || 0} / ${report.submissions?.total_likes || 0}</strong></div>
      </div>
      <p class="admin-storage-note">Live Cloudinary credit/bandwidth usage requires server-side API secret credentials; asset counts above reflect verified database records.</p>
      <a class="admin-storage-link" href="https://console.cloudinary.com/" target="_blank" rel="noopener noreferrer">Open Cloudinary Console &rarr;</a>
    `;

    grid.append(supaCard, cloudCard);
    adminStorageReport.appendChild(grid);
  } catch (err) {
    adminStorageReport.innerHTML = `<p class="admin-loading">Could not load storage report: ${err.message}</p>`;
  }
}

async function loadAdminResetRequests() {
  if (!adminResetRequests) return;
  adminResetRequests.innerHTML = '';

  const heading = document.createElement('p');
  heading.className = 'admin-reset-heading';
  heading.textContent = 'Password Reset Requests';
  adminResetRequests.appendChild(heading);

  try {
    const { data, error } = await supabase
      .from('password_reset_requests')
      .select('id, username, user_email, has_real_email, reset_link, created_at')
      .order('created_at', { ascending: false });

    if (error || !data || data.length === 0) {
      adminSnapshot.resetCount = 0;
      const empty = document.createElement('p');
      empty.className = 'admin-banned-empty';
      empty.textContent = 'No pending password reset requests.';
      adminResetRequests.appendChild(empty);
      updateAdminNotifBadge();
      return;
    }

    adminSnapshot.resetCount = data.length;
    updateAdminNotifBadge();

    for (const req of data) {
      const card = document.createElement('div');
      card.className = 'admin-reset-card';

      const info = document.createElement('div');
      info.className = 'admin-reset-info';

      const userEl = document.createElement('span');
      userEl.className = 'admin-reset-user';
      userEl.textContent = req.username;

      const detailEl = document.createElement('span');
      detailEl.className = 'admin-reset-detail';
      const timeStr = new Date(req.created_at).toLocaleString();
      detailEl.textContent = req.has_real_email
        ? `Reset email sent to ${req.user_email} | ${timeStr}`
        : `No email registered | Reset link ready | ${timeStr}`;

      info.appendChild(userEl);
      info.appendChild(detailEl);

      const actions = document.createElement('div');
      actions.className = 'admin-reset-actions';

      if (req.reset_link) {
        const copyBtn = document.createElement('button');
        copyBtn.className = 'admin-reset-btn';
        copyBtn.textContent = 'Copy Reset Link';
        copyBtn.addEventListener('click', async () => {
          try {
            await navigator.clipboard.writeText(req.reset_link);
            showToast('Reset link copied!');
          } catch {
            prompt('Copy reset link:', req.reset_link);
          }
        });
        actions.appendChild(copyBtn);
      }

      const dismissBtn = document.createElement('button');
      dismissBtn.className = 'admin-reset-dismiss';
      dismissBtn.textContent = 'Dismiss';
      dismissBtn.addEventListener('click', async () => {
        dismissBtn.disabled = true;
        const { error: delErr } = await supabase
          .from('password_reset_requests')
          .delete()
          .eq('id', req.id);
        if (delErr) {
          showToast('Dismiss failed: ' + delErr.message, true);
          dismissBtn.disabled = false;
          return;
        }
        card.remove();
        adminSnapshot.resetCount = adminResetRequests.querySelectorAll('.admin-reset-card').length;
        if (adminSnapshot.resetCount === 0) {
          const empty = document.createElement('p');
          empty.className = 'admin-banned-empty';
          empty.textContent = 'No pending password reset requests.';
          adminResetRequests.appendChild(empty);
        }
        renderAdminSystemAlerts();
      });
      actions.appendChild(dismissBtn);

      card.appendChild(info);
      card.appendChild(actions);
      adminResetRequests.appendChild(card);
    }
  } catch {}
}

async function loadAdminData() {
  adminSubmissionsGrid.innerHTML = createLoaderMarkup();

  try {
    const [{ data, error }, { data: registeredProfiles, error: profileError }] = await Promise.all([
      supabase
        .from('submissions')
        .select(`
          id, user_id, slot, image_url, image_path, cloudinary_public_id, category, is_color_graded, image_layout, title, description, created_at,
          profiles ( username, email, ip_address, avatar_url )
        `)
        .order('created_at', { ascending: false }),
      supabase
        .from('profiles')
        .select('id,username,email,ip_address,avatar_url,created_at')
        .order('created_at', { ascending: false })
    ]);

    if (error) throw error;
    if (profileError) throw profileError;

    const submissions = data || [];
    const profiles = registeredProfiles || [];
    adminSnapshot.submissions = submissions;
    adminSnapshot.profiles = profiles;

    await loadAdminResetRequests();
    await renderAdminSystemAlerts();

    const likeCounts = await fetchLikeCounts(submissions.map(sub => sub.id));

    // Seed userMap with ALL registered users so users with 0 submissions appear too
    const userMap = {};
    for (const profile of profiles) {
      userMap[profile.id] = { profile, photos: [] };
    }
    for (const sub of submissions) {
      const uid = sub.user_id;
      if (!userMap[uid]) {
        userMap[uid] = { profile: sub.profiles, photos: [] };
      }
      userMap[uid].photos.push(sub);
    }

    const totalUsers = Object.keys(userMap).length;
    const zeroSubmissionUsers = Object.values(userMap).filter(u => u.photos.length === 0).length;
    const totalLikes = Object.values(likeCounts).reduce((sum, n) => sum + n, 0);

    if (adminUsersSummary) {
      adminUsersSummary.innerHTML = `
        <div class="admin-summary-stat"><span class="admin-summary-val">${totalUsers}</span><span class="admin-summary-label">Registered Users</span></div>
        <div class="admin-summary-stat"><span class="admin-summary-val">${submissions.length}</span><span class="admin-summary-label">Submissions</span></div>
        <div class="admin-summary-stat"><span class="admin-summary-val">${zeroSubmissionUsers}</span><span class="admin-summary-label">0 Submissions</span></div>
        <div class="admin-summary-stat"><span class="admin-summary-val">${totalLikes}</span><span class="admin-summary-label">Total Likes</span></div>
      `;
      adminUsersSummary.classList.remove('hidden');
    }

    // Sort users with submissions first, then 0-submission users
    const sortedUserIds = Object.keys(userMap).sort((a, b) => {
      const diff = userMap[b].photos.length - userMap[a].photos.length;
      if (diff !== 0) return diff;
      return String(userMap[a].profile?.username || '').localeCompare(String(userMap[b].profile?.username || ''));
    });

    adminSubmissionsGrid.innerHTML = '';
    for (const uid of sortedUserIds) {
      const { profile, photos } = userMap[uid];
      const card = document.createElement('div');
      card.className = 'admin-user-card';

      const profileRow = document.createElement('div');
      profileRow.className = 'admin-profile-row';

      const avatarWrap = document.createElement('div');
      avatarWrap.className = 'admin-avatar-wrap';
      if (profile?.avatar_url) {
        const img = document.createElement('img');
        img.className = 'admin-avatar-img';
        applyProgressiveImage(img, avatarWrap, profile.avatar_url, { variant: 'thumb' });
        img.alt = profile?.username || '';
        avatarWrap.appendChild(img);
      } else {
        const initial = document.createElement('span');
        initial.className = 'admin-avatar-initial';
        initial.textContent = (profile?.username || '?')[0].toUpperCase();
        avatarWrap.appendChild(initial);
      }

      const infoCol = document.createElement('div');
      infoCol.className = 'admin-user-info-col';

      const isParticipantProfile = Boolean(
        profile?.id && !ADMIN_USERNAMES.has(String(profile.username || '').toLowerCase())
      );
      const nameEl = document.createElement(isParticipantProfile ? 'button' : 'span');
      nameEl.className = isParticipantProfile
        ? 'admin-user-name admin-user-name-btn'
        : 'admin-user-name';
      nameEl.textContent = profile?.username || 'Unknown';
      if (isParticipantProfile) {
        nameEl.type = 'button';
        nameEl.title = `Open ${profile.username}'s dashboard`;
        nameEl.addEventListener('click', () => openAdminInspectDashboard(profile));
      }

      const ipWrap = document.createElement('div');
      ipWrap.className = 'admin-ip-wrap';
      const ipVal = profile?.ip_address || 'N/A';
      const ipLink = document.createElement('button');
      ipLink.className = 'admin-ip-link';
      ipLink.type = 'button';
      ipLink.title = 'Click to copy IP';
      ipLink.textContent = 'IP: ' + ipVal;
      if (ipVal !== 'N/A') {
        ipLink.addEventListener('click', async () => {
          try {
            await navigator.clipboard.writeText(ipVal);
            showToast('IP copied: ' + ipVal);
          } catch {
            prompt('Copy IP:', ipVal);
          }
        });
      }
      ipWrap.appendChild(ipLink);

      infoCol.appendChild(nameEl);
      infoCol.appendChild(ipWrap);

      if (profile?.email && !profile.email.endsWith('@contest.local')) {
        const emailEl = document.createElement('span');
        emailEl.className = 'admin-user-email';
        emailEl.textContent = profile.email;
        infoCol.appendChild(emailEl);
      }

      profileRow.appendChild(avatarWrap);
      profileRow.appendChild(infoCol);

      const photosRow = document.createElement('div');
      photosRow.className = 'admin-photos-row';

      for (const sub of photos) {
        const item = document.createElement('div');
        item.className = 'admin-photo-item';
        const decoded = decodeSubmissionMeta(sub.description, sub.title);
        const thumb = document.createElement('img');
        thumb.className = `admin-photo-thumb${sub.image_layout === 'landscape' ? ' is-landscape' : ''}`;
        applyProgressiveImage(thumb, item, sub.image_url, { variant: 'thumb' });
        thumb.alt = decoded.title || sub.category;
        // Photo reviewing shortcut: jump directly to this photo in the main browsing view
        thumb.addEventListener('click', () => {
          const idxInAll = submissions.findIndex(s => s.id === sub.id);
          openPostBrowser(submissions, idxInAll >= 0 ? idxInAll : 0);
        });

        const label = document.createElement('span');
        label.className = 'admin-photo-label';
        const titleLine = document.createElement('span');
        titleLine.className = 'admin-photo-title';
        titleLine.textContent = decoded.title || 'Untitled photo';
        const categoryLine = document.createElement('span');
        categoryLine.className = 'admin-photo-category';
        categoryLine.textContent = `${sub.category}${sub.is_color_graded ? ' | Edited' : ''}`;
        label.append(titleLine, categoryLine);

        const delBtn = document.createElement('button');
        delBtn.className = 'admin-delete-btn';
        delBtn.dataset.id = sub.id;
        delBtn.dataset.path = sub.image_path || '';
        delBtn.title = 'Delete';
        delBtn.innerHTML = '<span aria-hidden="true">&times;</span>';

        item.appendChild(thumb);
        item.appendChild(label);
        const likes = document.createElement('div');
        likes.className = 'admin-photo-likes';
        likes.innerHTML = createHeartMarkup(`admin-like-${sub.id}`, likeCounts[sub.id] || 0);
        item.appendChild(likes);
        item.appendChild(delBtn);
        photosRow.appendChild(item);
      }

      card.appendChild(profileRow);
      if (photos.length) card.appendChild(photosRow);
      else {
        const empty = document.createElement('p');
        empty.className = 'admin-no-submissions';
        empty.textContent = 'No submissions yet';
        card.appendChild(empty);
      }
      adminSubmissionsGrid.appendChild(card);
    }

    // Delete button listeners (syncs Supabase DB row + Storage backup)
    adminSubmissionsGrid.querySelectorAll('.admin-delete-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.id;
        const backupPath = btn.dataset.path;
        if (!confirm('Delete this submission and its backup file?')) return;
        btn.disabled = true;
        try {
          const { error: delErr } = await supabase.from('submissions').delete().eq('id', id);
          if (delErr) throw delErr;
          if (backupPath) await removeSubmissionBackup(backupPath).catch(() => {});
          btn.closest('.admin-photo-item').remove();
          adminSnapshot.submissions = adminSnapshot.submissions.filter(s => s.id !== id);
          showcaseLoaded = false;
          initMainPhotoGallery();
          renderAdminSystemAlerts();
          showToast('Submission deleted.');
        } catch (err) {
          showToast('Delete failed: ' + err.message, true);
          btn.disabled = false;
        }
      });
    });

  } catch (err) {
    adminSubmissionsGrid.innerHTML = `<p class="admin-loading">Error loading data: ${err.message}</p>`;
  }
}

/* ==========================================================================
   ADMIN ABUSE Ã¢â‚¬â€ BAN / UNBAN IP  (Supabase-backed)
   ========================================================================== */

async function renderBannedList() {
  if (!adminBannedList) return;
  adminBannedList.innerHTML = '<p class="admin-banned-empty">Loading...</p>';

  const { data, error } = await supabase
    .from('banned_ips')
    .select('ip_address, banned_by, banned_at')
    .order('banned_at', { ascending: false });

  if (error || !data || data.length === 0) {
    adminBannedList.innerHTML = '<p class="admin-banned-empty">No IPs currently banned.</p>';
    return;
  }

  adminBannedList.innerHTML = '';
  for (const row of data) {
    const div = document.createElement('div');
    div.className = 'admin-ip-row';

    const textSpan = document.createElement('span');
    textSpan.className = 'admin-ip-row-text';
    textSpan.textContent = row.ip_address;

    const metaSpan = document.createElement('span');
    metaSpan.className = 'admin-ip-row-meta';
    const when = new Date(row.banned_at).toLocaleString();
    metaSpan.textContent = `by ${row.banned_by} | ${when}`;

    div.appendChild(textSpan);
    div.appendChild(metaSpan);
    adminBannedList.appendChild(div);
  }
}

async function renderUnbannedLog() {
  if (!adminUnbannedList) return;
  // Show recently unbanned IPs stored in a separate local list (since they're removed from banned_ips)
  const log = (() => {
    try { return JSON.parse(localStorage.getItem('admin_unbanned_log_v1') || '[]'); } catch { return []; }
  })();

  if (log.length === 0) {
    adminUnbannedList.innerHTML = '<p class="admin-banned-empty">No recently unbanned IPs.</p>';
    return;
  }

  adminUnbannedList.innerHTML = '';
  for (const entry of log) {
    const div = document.createElement('div');
    div.className = 'admin-ip-row admin-ip-row-unbanned';
    const textSpan = document.createElement('span');
    textSpan.className = 'admin-ip-row-text';
    textSpan.textContent = entry.ip;
    const metaSpan = document.createElement('span');
    metaSpan.className = 'admin-ip-row-meta';
    metaSpan.textContent = new Date(entry.at).toLocaleString();
    div.appendChild(textSpan);
    div.appendChild(metaSpan);
    adminUnbannedList.appendChild(div);
  }
}

async function loadBannedList() {
  await renderBannedList();
  await renderUnbannedLog();
}

function normalizeIpValue(raw) {
  return String(raw || '').replace(/^ip:\s*/i, '').trim();
}

function setBanOverlayState(isBanned) {
  const existing = document.getElementById('ban-overlay');
  const main = document.querySelector('main');
  const header = document.querySelector('header');
  if (isBanned) {
    if (!existing) {
      const overlay = document.createElement('div');
      overlay.id = 'ban-overlay';
      overlay.className = 'ban-overlay';
      overlay.innerHTML = `
        <div class="ban-overlay-card">
          <span class="ban-overlay-icon">!</span>
          <h2 class="ban-overlay-title">Access Restricted</h2>
          <p class="ban-overlay-msg">Your IP address has been banned from this website.</p>
        </div>
      `;
      document.body.appendChild(overlay);
    }
    document.body.style.overflow = 'hidden';
    [main, header].forEach(el => {
      if (!el) return;
      el.style.filter = 'blur(8px)';
      el.style.pointerEvents = 'none';
      el.style.userSelect = 'none';
    });
  } else {
    existing?.remove();
    document.body.style.overflow = '';
    [main, header].forEach(el => {
      if (!el) return;
      el.style.filter = '';
      el.style.pointerEvents = '';
      el.style.userSelect = '';
    });
  }
}

async function checkBanStatus() {
  try {
    const clientIps = await fetchClientIps();
    const candidates = [...new Set([
      ...clientIps,
      currentProfile?.ip_address
    ].filter(Boolean))];
    if (!candidates.length) return;

    const { data: banRows, error } = await supabase
      .from('banned_ips')
      .select('ip_address')
      .in('ip_address', candidates);

    if (error) return;
    setBanOverlayState((banRows || []).length > 0);
  } catch {}
}

btnBanIp?.addEventListener('click', async () => {
  const ip = normalizeIpValue(banIpInput?.value);
  if (!ip) { showToast('Please enter an IP to ban.', true); return; }

  btnBanIp.disabled = true;
  btnBanIp.textContent = 'Banning...';

  const adminUsername = currentProfile?.username || 'admin';
  const { error } = await supabase
    .from('banned_ips')
    .insert({ ip_address: ip, banned_by: adminUsername });

  btnBanIp.disabled = false;
  btnBanIp.textContent = 'Ban';

  if (error) {
    if (error.code === '23505') {
      showToast('IP is already banned.', true);
    } else {
      showToast('Error: ' + error.message, true);
    }
    return;
  }

  banIpInput.value = '';
  showcaseLoaded = false;
  showcaseCategoryCache.clear();
  postPublicPhotoCache.clear();
  await Promise.all([renderBannedList(), initMainPhotoGallery(), checkBanStatus()]);
  showToast(`Banned IP: ${ip}`);
});

btnUnbanIp?.addEventListener('click', async () => {
  const ip = normalizeIpValue(unbanIpInput?.value);
  if (!ip) { showToast('Please enter an IP to unban.', true); return; }

  btnUnbanIp.disabled = true;
  btnUnbanIp.textContent = 'Unbanning...';

  const { error } = await supabase
    .from('banned_ips')
    .delete()
    .eq('ip_address', ip);

  btnUnbanIp.disabled = false;
  btnUnbanIp.textContent = 'Unban';

  if (error) {
    showToast('Error: ' + error.message, true);
    return;
  }

  // Log to local history
  try {
    const log = JSON.parse(localStorage.getItem('admin_unbanned_log_v1') || '[]');
    log.unshift({ ip, at: new Date().toISOString() });
    localStorage.setItem('admin_unbanned_log_v1', JSON.stringify(log.slice(0, 50)));
  } catch {}

  unbanIpInput.value = '';
  showcaseLoaded = false;
  showcaseCategoryCache.clear();
  postPublicPhotoCache.clear();
  await Promise.all([renderBannedList(), renderUnbannedLog(), initMainPhotoGallery(), checkBanStatus()]);
  showToast(`Unbanned IP: ${ip}`);
});

// Check ban on page load
checkBanStatus();

/* ==========================================================================
   AUTH STATE LISTENER
   ========================================================================== */
supabase.auth.onAuthStateChange((event, session) => {
  if (session?.user) {
    loadUserProfile(session.user);
  } else {
    loadUserProfile(null);
  }

  // Handle password recovery event
  if (event === 'PASSWORD_RECOVERY') {
    showView('reset', { historyMode: 'replace' });
  }
});

/* ==========================================================================
   MOBILE TOUCH ANIMATION TRIGGER
   Runs hover-style Uiverse button animations smoothly on touch tap
   ========================================================================== */
function initMobileTapAnimations() {
  const animSelector = '.hero-cta-btn, .hero-scroll-action, .uiv-save-btn, .uiv-delete-btn, .nav-login-btn';
  const tapTimers = new WeakMap();

  function triggerTapAnim(el) {
    if (!el || el.disabled) return;
    const prevTimer = tapTimers.get(el);
    if (prevTimer) clearTimeout(prevTimer);
    el.classList.remove('tap-anim');
    void el.offsetWidth;
    el.classList.add('tap-anim');
    const timer = setTimeout(() => {
      el.classList.remove('tap-anim');
      tapTimers.delete(el);
    }, 520);
    tapTimers.set(el, timer);
  }

  document.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'touch' && e.pointerType !== 'pen') return;
    const target = e.target.closest(animSelector);
    if (target) triggerTapAnim(target);
  }, { passive: true });

  document.addEventListener('click', e => {
    if (!window.matchMedia('(hover: none)').matches) return;
    const target = e.target.closest(animSelector);
    if (target && !target.classList.contains('tap-anim')) {
      triggerTapAnim(target);
    }
  });
}

/* ==========================================================================
   POPSTATE HANDLER & DEEP-LINK ROUTER BOOT
   ========================================================================== */
async function applyHistoryState(rawState) {
  const state = rawState && typeof rawState === 'object' ? rawState : parseLocationToRoute();
  isRestoringHistory = true;
  try {
    sizeErrorModal?.classList.add('hidden');

    const targetCategory = state.showcaseCategory || state.category || 'All';
    if (targetCategory !== showcaseCategoryFilter) {
      await applyCoverflowCategoryFilter(targetCategory, {
        skipHistory: true,
        preserveIndex: typeof state.showcaseIndex === 'number' ? state.showcaseIndex : 0
      });
    } else if (typeof state.showcaseIndex === 'number' && state.showcaseIndex !== showcaseIndex) {
      setShowcaseIndex(state.showcaseIndex, { skipHistory: true });
    }

    if (state.view === 'browse') {
      postOrigin = state.postOrigin || 'home';
      postOriginScroll = typeof state.postOriginScroll === 'number' ? state.postOriginScroll : 0;
      browseHistoryDepth = state._canPopBack ? 1 : 0;

      const targetPhotoId = state.postPhotoId || state.photoId || null;
      const targetPostCategory = state.postCategory || 'All';
      const currentPostId = postPhotos[postIndex]?.id || null;
      const browserAlreadyOpen = !postBrowser?.classList.contains('hidden');

      if (browserAlreadyOpen && String(currentPostId) === String(targetPhotoId) && postCategoryFilter === targetPostCategory) {
        setPostFilterPopoverOpen(Boolean(state.postFilterOpen), { skipHistory: true });
        postFilterHistoryOpen = Boolean(state.postFilterOpen);
      } else if (targetPhotoId) {
        await openPostById(targetPhotoId, {
          category: targetPostCategory,
          skipHistory: true,
          origin: postOrigin,
          originScroll: postOriginScroll
        });
        setPostFilterPopoverOpen(Boolean(state.postFilterOpen), { skipHistory: true });
        postFilterHistoryOpen = Boolean(state.postFilterOpen);
      } else {
        showView(postOrigin, { historyMode: 'skip', instantScroll: true, restoreScrollY: postOriginScroll });
      }
    } else {
      browseHistoryDepth = 0;
      postFilterHistoryOpen = false;
      postFilterPopover?.classList.add('hidden');
      postMenu?.setAttribute('aria-expanded', 'false');

      const targetView = state.view || 'home';
      showView(targetView, {
        historyMode: 'skip',
        instantScroll: true,
        restoreScrollY: typeof state.scrollY === 'number' ? state.scrollY : null,
        adminTab: state.adminTab || 'participants',
        inspectProfile: state.inspectProfile || null
      });
    }

    if (state.authModal) {
      authHistoryDepth = state._canPopBack ? (state.authModal === 'forgot' ? 2 : 1) : 0;
      openAuthModal(state.authModal, { historyMode: 'skip' });
    } else {
      authHistoryDepth = 0;
      if (!authModal.classList.contains('hidden')) {
        closeAuthModal({ skipHistory: true });
      }
    }
  } finally {
    isRestoringHistory = false;
  }
}

window.addEventListener('popstate', event => {
  applyHistoryState(event.state);
});

/* ==========================================================================
   BOOT
   ========================================================================== */
const initialRoute = parseLocationToRoute();

initHeroRotator();
initHeroScrollObserver();
initSubmissionClock();
initContributorsSection();
initNavIndicator();
initRulesScrollSpy();
initGuidelinesDropdown();
initMobileTapAnimations();

if (initialRoute.view === 'reset') {
  checkResetPasswordHash();
} else if (initialRoute.view === 'gallery' || initialRoute.view === 'about' || initialRoute.view === 'rules') {
  showView(initialRoute.view, { historyMode: 'skip', instantScroll: true });
} else if (initialRoute.view === 'dashboard' || initialRoute.view === 'admin') {
  pendingProtectedRoute = { view: initialRoute.view, adminTab: initialRoute.adminTab };
  showView('home', { historyMode: 'skip', instantScroll: true });
} else {
  activeView = 'home';
  activeHomeSection = 'home';
}

if (initialRoute.authModal) {
  openAuthModal(initialRoute.authModal, { historyMode: 'skip' });
}

if (initialRoute.view !== 'reset') {
  commitHistory('replace', {
    view: initialRoute.view === 'dashboard' || initialRoute.view === 'admin' ? 'home' : initialRoute.view,
    homeSection: (initialRoute.view === 'gallery' || initialRoute.view === 'about' || initialRoute.view === 'rules') ? initialRoute.view : 'home',
    adminTab: initialRoute.adminTab,
    showcaseCategory: initialRoute.category,
    postPhotoId: initialRoute.photoId,
    postCategory: initialRoute.postCategory,
    authModal: initialRoute.authModal
  });
}

initMainPhotoGallery(initialRoute.category, initialRoute.photoId, initialRoute.postCategory);

supabase.auth.getSession().then(async ({ data: { session } }) => {
  authSessionResolved = true;
  if (session?.user) {
    await loadUserProfile(session.user);
    if (pendingProtectedRoute && !hasRecoveryHash()) {
      const target = pendingProtectedRoute;
      pendingProtectedRoute = null;
      showView(target.view, { historyMode: 'replace', instantScroll: true, adminTab: target.adminTab });
    }
  } else {
    await loadUserProfile(null);
    if (pendingProtectedRoute && !hasRecoveryHash()) {
      pendingProtectedRoute = null;
      openAuthModal('login', { historyMode: 'replace' });
    }
  }
});