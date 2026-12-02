import { supabase } from './supabase.js';
import { ADMIN_SUPPORT_EMAIL, CONTEST_INSTAGRAM_URL } from './config.js';
import { uploadToCloudinary, getCloudinaryUrl, applyProgressiveImage } from './cloudinary.js';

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

const heroFixedLayer = document.getElementById('hero-fixed-layer');
const heroTopLine    = document.getElementById('hero-top-line');
const heroBigStage   = document.getElementById('hero-big-stage');
const btnHeroAction  = document.getElementById('btn-hero-action');
const heroCtaText    = document.getElementById('hero-cta-text');
const heroRotator    = document.getElementById('hero-rotator');

// Dashboard DOM
const dashProfileHeader  = document.getElementById('dash-profile-header');
const dashPfpWrap        = document.getElementById('dash-pfp-wrap');
const dashPfpImg         = document.getElementById('dash-pfp-img');
const dashPfpPlaceholder = document.getElementById('dash-pfp-placeholder');
const dashPfpInput       = document.getElementById('dash-pfp-input');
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
const adminSubmissionsGrid = document.getElementById('admin-submissions-grid');
const judgingLightbox = document.getElementById('judging-lightbox');
const lightboxImg = document.getElementById('lightbox-img');
const lightboxStage = document.getElementById('lightbox-stage');
const lightboxEdited = document.getElementById('lightbox-edited');
const lightboxTitle = document.getElementById('lightbox-title');
const lightboxDesc = document.getElementById('lightbox-desc');
const adminRadioParticipants = document.getElementById('admin-radio-participants');
const adminRadioAbuse        = document.getElementById('admin-radio-abuse');
const adminRadioNotifications = document.getElementById('admin-radio-notifications');
const adminTabIndicator      = document.getElementById('admin-tab-indicator');
const adminTabParticipants   = document.getElementById('admin-tab-participants');
const adminTabAbuse          = document.getElementById('admin-tab-abuse');
const adminTabNotifications  = document.getElementById('admin-tab-notifications');
const banIpInput             = document.getElementById('ban-ip-input');
const btnBanIp               = document.getElementById('btn-ban-ip');
const unbanIpInput           = document.getElementById('unban-ip-input');
const btnUnbanIp             = document.getElementById('btn-unban-ip');
const adminBannedList        = document.getElementById('admin-banned-list');
const adminUnbannedList      = document.getElementById('admin-unbanned-list');
const adminProfileEditForm   = document.getElementById('admin-profile-edit-form');
const adminProfileEditStatus = document.getElementById('admin-profile-edit-status');
const adminProfileEditSubmit = document.getElementById('admin-profile-edit-submit');
const adminProfileTarget = document.getElementById('admin-profile-target');
const adminProfileNewUsername = document.getElementById('admin-profile-new-username');
const adminProfileNewEmail = document.getElementById('admin-profile-new-email');

// Admin usernames (checked after resolving profile)
const ADMIN_USERNAMES = new Set(['epicmaster__', 'kimi_admin', 'zenwarrior_admin']);

adminProfileEditForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!ADMIN_USERNAMES.has((currentProfile?.username || '').toLowerCase())) {
    adminProfileEditStatus.textContent = 'Only an administrator can edit account details.';
    return;
  }
  adminProfileEditSubmit.disabled = true;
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
    if (error || data?.error) throw new Error(data?.error || error.message || 'Could not update account.');
    adminProfileEditStatus.textContent = `Updated ${data.username}.`;
    adminProfileEditForm.reset();
  } catch (error) {
    adminProfileEditStatus.textContent = error.message || 'Could not update account.';
  } finally {
    adminProfileEditSubmit.disabled = false;
    adminProfileEditSubmit.textContent = 'Save Account Details';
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
  const threshold = window.innerHeight * 0.45;
  if (window.scrollY > threshold) {
    heroFixedLayer.classList.add('hero-scroll-hidden');
  } else {
    heroFixedLayer.classList.remove('hero-scroll-hidden');
  }
}

function initHeroScrollObserver() {
  window.addEventListener('scroll', updateHeroScrollVisibility, { passive: true });
  window.addEventListener('resize', updateHeroScrollVisibility, { passive: true });
  updateHeroScrollVisibility();
}

/* ==========================================================================
   DOOMSDAY SUBMISSION WINDOW CLOCK (DAYS : HOURS : MINUTES : SECONDS)
   ========================================================================== */
const SUBMISSION_WINDOW_KEY = 'photo_contest_submission_window_v1';

function initSubmissionClock() {
  if (!clockDays || !clockHours || !clockMinutes || !clockSeconds) return;

  const now = Date.now();
  const saved = localStorage.getItem(SUBMISSION_WINDOW_KEY);
  let targetTime = saved ? Number(saved) : 0;

  if (!targetTime || targetTime <= now) {
    // 1 month (30 days) from now for testing
    targetTime = now + 30 * 24 * 60 * 60 * 1000;
    localStorage.setItem(SUBMISSION_WINDOW_KEY, String(targetTime));
  }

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
   NAV PILL INDICATOR & VIEW SWITCHING
   ========================================================================== */
let lastActiveTab = 'home';

function syncNavPill(tabName) {
  const map = {
    home: navRadioHome,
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
  const rulesSection  = document.getElementById('rules');
  if (!overlayAnchor || !('IntersectionObserver' in window)) return;
  const observer = new IntersectionObserver(
    entries => {
      if (homeView.classList.contains('hidden')) return;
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

function showView(viewName) {
  if (viewName === 'dashboard' && !currentUser) {
    syncNavPill(lastActiveTab);
    openAuthModal('login');
    return;
  }

  homeView.classList.add('hidden');
  dashboardView.classList.add('hidden');
  adminView.classList.add('hidden');
  resetView.classList.add('hidden');
  postBrowser?.classList.add('hidden');
  document.body.classList.remove('post-browser-open');

  if (viewName === 'home') {
    homeView.classList.remove('hidden');
    syncNavPill('home');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    updateHeroScrollVisibility();
  } else if (viewName === 'about') {
    homeView.classList.remove('hidden');
    syncNavPill('about');
    setTimeout(() => document.getElementById('about')?.scrollIntoView({ behavior: 'smooth' }), 60);
    updateHeroScrollVisibility();
  } else if (viewName === 'rules') {
    homeView.classList.remove('hidden');
    syncNavPill('rules');
    setTimeout(() => {
      document.getElementById('rules')?.scrollIntoView({ behavior: 'smooth' });
    }, 60);
    updateHeroScrollVisibility();
  } else if (viewName === 'dashboard') {
    const uname = (currentProfile?.username || '').toLowerCase();
    if (ADMIN_USERNAMES.has(uname)) {
      showView('admin');
      return;
    }
    dashboardView.classList.remove('hidden');
    syncNavPill('dashboard');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    animateDashProfile();
    renderCurrentSlide();
  } else if (viewName === 'admin') {
    adminView.classList.remove('hidden');
    syncNavPill('dashboard');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    loadAdminData();
  } else if (viewName === 'reset') {
    resetView.classList.remove('hidden');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } else if (viewName === 'browse') {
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
btnAdminLogout?.addEventListener('click', async () => { await supabase.auth.signOut(); showView('home'); });

/* ==========================================================================
   ADMIN TAB BAR
   ========================================================================== */
function initAdminTabs() {
  if (!adminRadioParticipants || !adminRadioAbuse) return;

  function syncAdminPill(value) {
    const labels = document.querySelectorAll('.admin-tab-label');
    labels.forEach((lbl, i) => {
      const radio = lbl.querySelector('input[type="radio"]');
      if (radio && radio.value === value) {
        const rect = lbl.getBoundingClientRect();
        const trackRect = document.getElementById('admin-tab-bar')?.querySelector('.admin-tab-pill-track')?.getBoundingClientRect();
        if (adminTabIndicator && trackRect) {
          adminTabIndicator.style.width  = rect.width + 'px';
          adminTabIndicator.style.left   = (rect.left - trackRect.left) + 'px';
        }
      }
    });
    adminTabParticipants.classList.toggle('hidden', value !== 'participants');
    adminTabAbuse.classList.toggle('hidden', value !== 'abuse');
    adminTabNotifications?.classList.toggle('hidden', value !== 'notifications');
  }

  adminRadioParticipants.addEventListener('change', () => {
    if (adminRadioParticipants.checked) syncAdminPill('participants');
  });
  adminRadioAbuse.addEventListener('change', () => {
    if (adminRadioAbuse.checked) {
      syncAdminPill('abuse');
      loadBannedList();
    }
  });
  adminRadioNotifications?.addEventListener('change', () => {
    if (adminRadioNotifications.checked) syncAdminPill('notifications');
  });

  // Initial sync after render
  requestAnimationFrame(() => syncAdminPill('participants'));
}
initAdminTabs();

/* ==========================================================================
   AUTH MODAL
   ========================================================================== */
function openAuthModal(mode = 'login') {
  clearAlert();
  authModal.classList.remove('hidden');
  switchTab(mode);
}
function closeAuthModal() {
  authModal.classList.add('hidden');
  clearAlert();
  registerForm.reset();
  loginForm.reset();
  forgotPanel.classList.add('hidden');
  loginForm.classList.remove('hidden');
}
function switchTab(mode) {
  clearAlert();
  forgotPanel.classList.add('hidden');
  if (mode === 'register') {
    tabRegisterBtn.classList.add('active');
    tabLoginBtn.classList.remove('active');
    registerForm.classList.remove('hidden');
    loginForm.classList.add('hidden');
    document.getElementById('reg-username')?.focus();
  } else {
    tabLoginBtn.classList.add('active');
    tabRegisterBtn.classList.remove('active');
    loginForm.classList.remove('hidden');
    registerForm.classList.add('hidden');
    document.getElementById('login-username')?.focus();
  }
}

tabRegisterBtn.addEventListener('click', () => switchTab('register'));
tabLoginBtn.addEventListener('click', () => switchTab('login'));
btnOpenLogin.addEventListener('click', () => openAuthModal('login'));
btnRegCancel.addEventListener('click', closeAuthModal);
btnLoginCancel.addEventListener('click', closeAuthModal);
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
  loginForm.classList.add('hidden');
  forgotPanel.classList.remove('hidden');
  if (forgotUsername) forgotUsername.value = '';
  clearAlert();
});
btnForgotBack.addEventListener('click', () => {
  forgotPanel.classList.add('hidden');
  loginForm.classList.remove('hidden');
  clearAlert();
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
    }

    showAlert('Welcome! Account created.', 'success');
    setTimeout(() => { closeAuthModal(); showView('dashboard'); }, 500);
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

    // Store IP address
    storeIpAddress();

    showAlert('Logged in!', 'success');
    setTimeout(() => { closeAuthModal(); showView('dashboard'); }, 400);
  } catch (err) {
    showAlert(err.message || 'Login failed.');
  } finally {
    submitBtn.disabled = false; submitBtn.textContent = 'Login';
  }
});

async function storeIpAddress() {
  try {
    const res  = await fetch('https://api.ipify.org?format=json');
    const data = await res.json();
    if (data.ip && currentUser) {
      await supabase.from('profiles').update({ ip_address: data.ip }).eq('id', currentUser.id);
    }
  } catch {}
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
    showView('reset');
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
      .select('id, username, email, avatar_url, avatar_path, cloudinary_public_id')
      .eq('id', user.id)
      .single();

    currentProfile = (!error && profile) ? profile : {
      id: user.id,
      username: user.user_metadata?.username || user.email?.split('@')[0] || 'Contestant',
      email: user.email,
      avatar_url: null,
      avatar_path: null,
      cloudinary_public_id: null
    };
  } catch {
    currentProfile = {
      id: user.id,
      username: user.user_metadata?.username || user.email?.split('@')[0] || 'Contestant',
      email: user.email,
      avatar_url: null,
      avatar_path: null,
      cloudinary_public_id: null
    };
  }

  updateUIForAuth(currentUser, currentProfile);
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
    btnOpenLogin.classList.remove('hidden');
    userAvatarPill.classList.add('hidden');
    if (heroCtaText) heroCtaText.textContent = 'Participate';
    slides = Array.from({ length: SLIDE_COUNT }, () => createEmptySlide());
    currentSlide = 0;
    if (!dashboardView.classList.contains('hidden') || !adminView.classList.contains('hidden')) showView('home');
  }
}

/* ==========================================================================
   DASHBOARD PROFILE HEADER ANIMATION
   ========================================================================== */
function animateDashProfile() {
  if (!currentProfile) return;

  // Set username
  if (dashUsernameDisplay) dashUsernameDisplay.textContent = currentProfile.username || 'Contestant';

  // Set pfp
  if (currentProfile.avatar_url && dashPfpImg) {
    applyProgressiveImage(dashPfpImg, dashPfpWrap, currentProfile.avatar_url, { variant: 'thumb', eager: true });
    dashPfpImg.classList.remove('hidden');
    if (dashPfpPlaceholder) dashPfpPlaceholder.style.display = 'none';
  } else {
    if (dashPfpImg) dashPfpImg.classList.add('hidden');
    if (dashPfpPlaceholder) {
      dashPfpPlaceholder.style.display = 'flex';
      dashPfpPlaceholder.textContent = (currentProfile.username || 'U').charAt(0).toUpperCase();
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
dashPfpWrap?.addEventListener('click', () => dashPfpInput?.click());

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
   SLIDE NAVIGATION
   ========================================================================== */
function renderCurrentSlide() {
  const slide = slides[currentSlide];

  // Update counter
  slideCount.textContent = `${currentSlide + 1} of ${SLIDE_COUNT}`;

  // Show/hide slide nav
  const anyHasPhoto = slides.some(s => s.localUrl || s.imageUrl);
  if (anyHasPhoto) {
    slideNav.classList.remove('hidden');
  } else {
    slideNav.classList.add('hidden');
  }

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

    // Settings
    photoSettings.classList.remove('hidden');
    renderTagSelection(slide.category);
    cgCheck.checked   = slide.isColorGraded;
    layoutRadios.forEach(radio => { radio.checked = !!slide.layoutSelected && radio.value === (slide.isLandscape ? 'landscape' : 'portrait'); });
    if (photoTitle) photoTitle.value = slide.title || '';
    photoDesc.value   = slide.description || '';
    // drop-down re-anim
    photoSettings.style.animation = 'none';
    void photoSettings.offsetWidth;
    photoSettings.style.animation = '';
  } else {
    photoEmpty.classList.remove('hidden');
    photoPreview.classList.add('hidden');
    photoPreview.src = '';
    photoSlot.classList.remove('has-photo');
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
// Click empty area OR the slot itself Ã¢â€ â€™ open file chooser
photoEmpty.addEventListener('click', () => photoInput.click());
photoSlot.addEventListener('click', e => {
  // Only trigger if clicking the empty state (not the preview image)
  if (!slides[currentSlide].localUrl && !slides[currentSlide].imageUrl) {
    photoInput.click();
  }
});

// Click preview image Ã¢â€ â€™ replace photo (reset settings)
photoPreview.addEventListener('click', () => photoInput.click());

photoInput.addEventListener('change', e => {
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
  const counts = getOtherCategoryCounts(currentSlide);

  if ((counts[tag] || 0) >= 2) {
    showToast('Maximum 2 photos allowed per category.', true);
    return;
  }
  if (!counts[tag] && Object.keys(counts).length >= 3) {
    showToast('You can pick at most 3 categories.', true);
    return;
  }

  slides[currentSlide].category = tag;
  renderTagSelection(tag);
});

cgCheck.addEventListener('change', () => {
  slides[currentSlide].isColorGraded = cgCheck.checked;
});

layoutRadios.forEach(radio => radio.addEventListener('change', () => {
  if (!radio.checked) return;
  slides[currentSlide].layoutSelected = true;
  slides[currentSlide].isLandscape = radio.value === 'landscape';
  photoPreview.classList.toggle('is-landscape', slides[currentSlide].isLandscape);
}));

photoTitle?.addEventListener('input', () => {
  slides[currentSlide].title = photoTitle.value;
});

photoDesc.addEventListener('input', () => {
  slides[currentSlide].description = photoDesc.value;
});

/* ==========================================================================
   SAVE & DELETE PHOTO (Supabase)
   ========================================================================== */
function backupFileName(file) {
  const extension = (file.name.match(/\.[a-z0-9]+$/i)?.[0] || '.jpg').toLowerCase();
  return `${crypto.randomUUID()}${extension}`;
}

async function uploadSubmissionBackup(file) {
  if (!currentUser || !file) throw new Error('You must be signed in before uploading a backup.');
  const path = `${currentUser.id}/submissions/${backupFileName(file)}`;
  const { error } = await supabase.storage.from(SUBMISSION_BACKUP_BUCKET).upload(path, file, {
    cacheControl: '31536000',
    contentType: file.type,
    upsert: false
  });
  if (error) throw new Error(`Supabase backup failed: ${error.message}`);
  return path;
}

async function removeSubmissionBackup(path) {
  if (!path) return;
  const { error } = await supabase.storage.from(SUBMISSION_BACKUP_BUCKET).remove([path]);
  if (error) throw new Error(`Supabase backup cleanup failed: ${error.message}`);
}

savePhotoBtn.addEventListener('click', () => saveSlide(currentSlide));
deletePhotoBtn?.addEventListener('click', () => deleteSlide(currentSlide));

async function deleteSlide(idx) {
  const slide = slides[idx];
  if (!slide.file && !slide.localUrl && !slide.imageUrl) return;

  if (deletePhotoBtn) deletePhotoBtn.disabled = true;
  if (deletePhotoLabel) deletePhotoLabel.textContent = 'Deleting...';
  setDashLoading(true);

  try {
    if (slide.saved || slide.imageUrl) {
      const { error: dbErr } = await supabase
        .from('submissions')
        .delete()
        .eq('user_id', currentUser.id)
        .eq('slot', idx + 1);
      if (dbErr) throw dbErr;
    }

    if (slide.imagePath) await removeSubmissionBackup(slide.imagePath);

    if (slide.localUrl) URL.revokeObjectURL(slide.localUrl);
    slides[idx] = createEmptySlide();
    renderCurrentSlide();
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

  const counts = getOtherCategoryCounts(idx);
  if ((counts[slide.category] || 0) >= 2) {
    showToast('Maximum 2 photos allowed per category.', true);
    return;
  }
  if (!counts[slide.category] && Object.keys(counts).length >= 3) {
    showToast('You can pick at most 3 categories.', true);
    return;
  }

  savePhotoBtn.disabled = true;
  if (savePhotoLabel) savePhotoLabel.textContent = 'Saving...';
  setDashLoading(true);

  let newBackupPath = null;
  try {
    let imageUrl  = slide.imageUrl;
    let cloudinaryPublicId = slide.cloudinaryPublicId;
    let imagePath = slide.imagePath;

    // Keep an owner-only Supabase Storage original before saving the public
    // Cloudinary URL and submission metadata.
    if (slide.file) {
      newBackupPath = await uploadSubmissionBackup(slide.file);
      const uploaded = await uploadToCloudinary(slide.file);
      imageUrl = uploaded.secureUrl;
      cloudinaryPublicId = uploaded.publicId;
      imagePath = newBackupPath;
    }

    // Upsert into submissions with slot (title + optional description encoded cleanly)
    const { error: dbErr } = await supabase.from('submissions').upsert({
      user_id:         currentUser.id,
      slot:            idx + 1,
      image_url:       imageUrl,
      image_path:      imagePath,
      cloudinary_public_id: cloudinaryPublicId,
      category:        slide.category,
      is_color_graded: slide.isColorGraded,
      image_layout:    slide.isLandscape ? 'landscape' : 'portrait',
      title:            slide.title.trim(),
      description:     slide.description.trim()
    }, { onConflict: 'user_id,slot' });

    if (dbErr) {
      if (newBackupPath) await removeSubmissionBackup(newBackupPath).catch(() => {});
      throw dbErr;
    }

    if (newBackupPath && slide.imagePath && slide.imagePath !== newBackupPath) {
      await removeSubmissionBackup(slide.imagePath).catch(() => {});
    }

    // Update state
    slides[idx].imageUrl  = imageUrl;
    slides[idx].imagePath = imagePath;
    slides[idx].cloudinaryPublicId = cloudinaryPublicId;
    if (slides[idx].localUrl) URL.revokeObjectURL(slides[idx].localUrl);
    slides[idx].localUrl = null;
    slides[idx].file      = null;    // clear local file ref
    slides[idx].saved     = true;
    renderCurrentSlide();

    showToast('Photo saved!');
  } catch (err) {
    if (newBackupPath) await removeSubmissionBackup(newBackupPath).catch(() => {});
    showToast('Save failed: ' + (err.message || 'unknown error'), true);
  } finally {
    setDashLoading(false);
    savePhotoBtn.disabled = false;
    if (savePhotoLabel) savePhotoLabel.textContent = 'Save';
  }
}

// Auto-save (no feedback, background)
async function autoSaveSlide(idx) {
  const slide = slides[idx];
  if (!slide.file && !slide.imageUrl) return;
  if (!slide.category || !slide.layoutSelected || !slide.title || !slide.title.trim()) return;
  let newBackupPath = null;
  try {
    let imageUrl  = slide.imageUrl;
    let cloudinaryPublicId = slide.cloudinaryPublicId;
    let imagePath = slide.imagePath;
    if (slide.file) {
      newBackupPath = await uploadSubmissionBackup(slide.file);
      const uploaded = await uploadToCloudinary(slide.file);
      imageUrl = uploaded.secureUrl;
      cloudinaryPublicId = uploaded.publicId;
      imagePath = newBackupPath;
    }
    const { error } = await supabase.from('submissions').upsert({
      user_id: currentUser.id, slot: idx + 1,
      image_url: imageUrl, image_path: imagePath, cloudinary_public_id: cloudinaryPublicId,
      category: slide.category, is_color_graded: slide.isColorGraded,
      image_layout: slide.isLandscape ? 'landscape' : 'portrait',
      title: slide.title.trim(),
      description: slide.description.trim()
    }, { onConflict: 'user_id,slot' });
    if (error) {
      if (newBackupPath) await removeSubmissionBackup(newBackupPath).catch(() => {});
      throw error;
    }
    if (newBackupPath && slide.imagePath && slide.imagePath !== newBackupPath) {
      await removeSubmissionBackup(slide.imagePath).catch(() => {});
    }
    slides[idx].imageUrl  = imageUrl;
    slides[idx].imagePath = imagePath;
    slides[idx].cloudinaryPublicId = cloudinaryPublicId;
    if (slides[idx].file && slides[idx].localUrl) URL.revokeObjectURL(slides[idx].localUrl);
    slides[idx].localUrl = null;
    slides[idx].file      = null;
    slides[idx].saved     = true;
  } catch {
    if (newBackupPath) await removeSubmissionBackup(newBackupPath).catch(() => {});
  }
}

/* ==========================================================================
   LOAD EXISTING SUBMISSIONS
   ========================================================================== */
async function loadExistingSubmissions() {
  if (!currentUser) return;
  setDashLoading(true);
  try {
    const { data, error } = await supabase
      .from('submissions')
      .select('*')
      .eq('user_id', currentUser.id)
      .order('slot');

    if (error || !data || data.length === 0) return;

    // Reset slides then populate
    slides = Array.from({ length: SLIDE_COUNT }, () => createEmptySlide());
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

    renderCurrentSlide();

    // Show slide nav if any loaded
    if (slides.some(s => s.imageUrl)) slideNav.classList.remove('hidden');
    renderDashboardLikeCards(data);
  } catch {} finally {
    setDashLoading(false);
  }
}

/* ===========================================================================
   DAILY PHOTO SHOWCASE + ANONYMOUS POST BROWSER
   =========================================================================== */
let dailyPhotos = [];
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
const PHOTO_CATEGORIES = ['Nature', 'Astrophotography', 'Portraits', 'Urban style', 'Miniature', 'Structure', 'Clouds', 'Urban Theme', 'Structures', 'Miniatures', 'Urban'];
const PUBLIC_PHOTO_FIELDS = 'id,image_url,category,is_color_graded,image_layout,title,description,created_at';

function normalisePhoto(photo) {
  return { ...photo, image_layout: photo.image_layout || (photo.is_landscape ? 'landscape' : 'portrait') };
}

async function fetchDailyPhotos() {
  if (showcaseLoaded) return dailyPhotos;
  try {
    // The database function deterministically chooses a different set each day;
    // it does not save a cache table or duplicate Cloudinary assets.
    const { data, error } = await supabase.rpc('get_daily_random_photos');
    if (error) throw error;
    dailyPhotos = Array.isArray(data) ? data.map(normalisePhoto) : [];
    showcaseLoaded = true;
  } catch (error) {
    // Keeps the local preview usable before the accompanying migration is run.
    const { data } = await supabase.from('submissions')
      .select('id,image_url,category,is_color_graded,image_layout,title,description,created_at')
      .limit(100);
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

function cardTransform(offset) {
  const magnitude = Math.abs(offset);
  const direction = Math.sign(offset) || 1;
  const isMobileGallery = window.matchMedia('(max-width: 599px)').matches;
  // Follow an arc: cards drop and recede around the focused card instead of
  // sliding along one flat line.
  const x = direction * (isMobileGallery ? 112 : 60) * Math.sin(Math.min(magnitude, 3) * .65);
  const y = Math.min(isMobileGallery ? 34 : 54, magnitude * magnitude * (isMobileGallery ? 5 : 8));
  const z = 120 - Math.min(320, magnitude * 92);
  const rotation = offset === 0 ? 0 : direction * Math.min(42, 24 + magnitude * 6);
  const scale = offset === 0 ? 1.02 : Math.max(isMobileGallery ? .60 : .54, (isMobileGallery ? .78 : .82) - (magnitude - 1) * .08);
  return `translate(-50%, -50%) translateX(${x}%) translateY(${y}px) translateZ(${z}px) rotateY(${rotation}deg) scale(${scale})`;
}

function renderCoverflow() {
  if (!coverflowStage) return;
  showcaseEmpty?.classList.toggle('hidden', dailyPhotos.length > 0);
  const existing = coverflowStage.querySelectorAll('.coverflow-card');
  if (existing.length !== dailyPhotos.length) {
    coverflowStage.replaceChildren();
    dailyPhotos.forEach((photo, index) => {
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
        openPostBrowser(dailyPhotos, index, { browseAllPublicPhotos: true });
      });
      coverflowStage.appendChild(card);
    });
  }

  coverflowStage.querySelectorAll('.coverflow-card').forEach((card, index) => {
    let offset = index - showcaseIndex;
    // Select the shortest route around the looping arc.
    if (offset > dailyPhotos.length / 2) offset -= dailyPhotos.length;
    if (offset < -dailyPhotos.length / 2) offset += dailyPhotos.length;
    const visible = Math.abs(offset) <= (window.matchMedia('(max-width: 599px)').matches ? 2 : 5);
    card.classList.toggle('is-active', offset === 0);
    card.style.transform = cardTransform(offset);
    card.style.opacity = visible ? String(Math.max(.62, .98 - Math.abs(offset) * .09)) : '0';
    card.style.filter = offset === 0 ? 'none' : `blur(${Math.min(1.8, Math.abs(offset) * .55)}px) brightness(${Math.max(.68, 1 - Math.abs(offset) * .1)})`;
    card.style.zIndex = String(100 - Math.abs(offset));
    card.style.pointerEvents = visible ? 'auto' : 'none';
    card.style.visibility = visible ? 'visible' : 'hidden';
    card.setAttribute('aria-label', `${offset === 0 ? 'Open' : 'Browse'} ${dailyPhotos[index].title || dailyPhotos[index].category || 'photo'}`);
  });
}

function setShowcaseIndex(next) {
  if (!dailyPhotos.length) return;
  showcaseIndex = (next + dailyPhotos.length) % dailyPhotos.length;
  renderCoverflow();
}

function stopGalleryAutoplay() {
  if (galleryAutoplayTimer) clearInterval(galleryAutoplayTimer);
  galleryAutoplayTimer = null;
}

function startGalleryAutoplay() {
  stopGalleryAutoplay();
  if (dailyPhotos.length < 2 || document.hidden) return;
  galleryAutoplayTimer = setInterval(() => setShowcaseIndex(showcaseIndex + 1), 4800);
}

function pauseGalleryAutoplay() {
  stopGalleryAutoplay();
  if (galleryAutoplayResume) clearTimeout(galleryAutoplayResume);
  galleryAutoplayResume = setTimeout(startGalleryAutoplay, 7000);
}

async function initMainPhotoGallery() {
  await fetchDailyPhotos();
  showcaseIndex = Math.min(showcaseIndex, Math.max(0, dailyPhotos.length - 1));
  renderCoverflow();
  startGalleryAutoplay();
}

function createHeartMarkup(id, count, disabled = true) {
  return `<div class="heart-container contest-heart ${disabled ? 'is-static' : ''}" title="Like"><input class="checkbox contest-heart-checkbox" id="${id}" type="checkbox" ${disabled ? 'disabled' : ''} aria-label="Like"><div class="svg-container contest-heart-svg"><svg viewBox="0 0 24 24" class="svg-outline contest-heart-outline" aria-hidden="true"><path d="M17.5,1.917a6.4,6.4,0,0,0-5.5,3.3,6.4,6.4,0,0,0-5.5-3.3A6.8,6.8,0,0,0,0,8.967c0,4.547,4.786,9.513,8.8,12.88a4.974,4.974,0,0,0,6.4,0C19.214,18.48,24,13.514,24,8.967A6.8,6.8,0,0,0,17.5,1.917Z"></path></svg><svg viewBox="0 0 24 24" class="svg-filled contest-heart-filled" aria-hidden="true"><path d="M17.5,1.917a6.4,6.4,0,0,0-5.5,3.3,6.4,6.4,0,0,0-5.5-3.3A6.8,6.8,0,0,0,0,8.967c0,4.547,4.786,9.513,8.8,12.88a4.974,4.974,0,0,0,6.4,0C19.214,18.48,24,13.514,24,8.967A6.8,6.8,0,0,0,17.5,1.917Z"></path></svg><svg class="svg-celebrate contest-heart-celebrate" viewBox="0 0 100 100" aria-hidden="true"><path d="M10 10l10 10M10 50h10M20 80l10-10M90 10L80 20M90 50H80M80 80L70 70"></path></svg></div></div><span class="like-count">${count}</span>`;
}

async function fetchLikeCounts(ids) {
  if (!ids.length) return {};
  const { data, error } = await supabase.rpc('get_submission_like_counts', { p_submission_ids: ids });
  if (error) return {};
  return Object.fromEntries((data || []).map(row => [row.submission_id, Number(row.like_count)]));
}

async function renderDashboardLikeCards(submissions) {
  if (!dashLikedSubmissions) return;
  if (!submissions?.length) { dashLikedSubmissions.classList.add('hidden'); return; }
  const counts = await fetchLikeCounts(submissions.map(sub => sub.id));
  dashLikedSubmissions.innerHTML = '<h3>Your photos</h3>';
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
  if (!currentUser || !photo?.id) return;
  const { data } = await supabase.from('submission_likes').select('submission_id').eq('submission_id', photo.id).eq('user_id', currentUser.id).maybeSingle();
  if (postPhotos[postIndex]?.id === photo.id) controls.forEach(control => { control.checked = !!data; });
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
  postDrawer?.classList.toggle('is-expanded', expanded);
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
      postFilterPopover.classList.add('hidden'); postMenu?.setAttribute('aria-expanded', 'false');
      if (postMenu) postMenu.title = category === 'All' ? 'Filter by category' : `Filter: ${category}`;
      if (postBrowseAllPublicPhotos) {
        postPublicPhotoPosition = 0;
        postPublicPhotoCache.clear();
        await setPublicBrowserPhoto(0);
      } else {
        postPhotos = category === 'All' ? [...postSourcePhotos] : postSourcePhotos.filter(p => p.category === category);
        postIndex = 0;
        renderPost();
      }
      renderPostFilters();
    });
    postFilterPopover.appendChild(button);
  });
}

function publicPhotoQuery() {
  let query = supabase
    .from('submissions')
    .select(PUBLIC_PHOTO_FIELDS)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false });
  if (postCategoryFilter !== 'All') query = query.eq('category', postCategoryFilter);
  return query;
}

async function getPublicPhotoAt(position) {
  const cacheKey = `${postCategoryFilter}:${position}`;
  if (postPublicPhotoCache.has(cacheKey)) return postPublicPhotoCache.get(cacheKey);
  const { data, error } = await publicPhotoQuery().range(position, position).maybeSingle();
  if (error) throw error;
  const photo = data ? normalisePhoto(data) : null;
  postPublicPhotoCache.set(cacheKey, photo);
  return photo;
}

function preparePublicPhotoPosition(photo) {
  postPublicPhotoPosition = null;
  if (!photo?.created_at || !photo?.id) return;
  const isSameOrNewer = `created_at.gt.${photo.created_at},and(created_at.eq.${photo.created_at},id.gt.${photo.id})`;
  postPublicPhotoPositionPromise = supabase
    .from('submissions')
    .select('id', { count: 'exact', head: true })
    .or(isSameOrNewer)
    .then(({ count, error }) => {
      if (error) throw error;
      if (postBrowseAllPublicPhotos && postPhotos[postIndex]?.id === photo.id && postCategoryFilter === 'All') {
        postPublicPhotoPosition = count || 0;
        postPublicPhotoCache.set(`All:${postPublicPhotoPosition}`, photo);
      }
    })
    .catch(() => { postPublicPhotoPosition = null; });
}

async function setPublicBrowserPhoto(position, direction = 0) {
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
  // Restart the animation when a user quickly swipes through several photos.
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
  applyProgressiveImage(postImage, postMedia, photo.image_url, { variant: 'thumb', eager: true });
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
  // A 90° rotation swaps the rendered dimensions. Size it against those
  // swapped bounds before rotating so neither axis can spill out of the frame.
  const scale = Math.min(stageWidth / postImage.naturalHeight, stageHeight / postImage.naturalWidth);
  const renderedWidth = Math.floor(postImage.naturalWidth * scale);
  const renderedHeight = Math.floor(postImage.naturalHeight * scale);
  postImage.style.width = `${renderedWidth}px`;
  postImage.style.height = `${renderedHeight}px`;
  if (postImageFrame) {
    postImageFrame.style.width = `${renderedHeight}px`;
    postImageFrame.style.height = `${renderedWidth}px`;
  }
}

function openPostBrowser(photos, index = 0, { browseAllPublicPhotos = false } = {}) {
  postSourcePhotos = (photos || []).map(normalisePhoto);
  postCategoryFilter = 'All'; postPhotos = [...postSourcePhotos]; postIndex = Math.max(0, index);
  if (!postPhotos.length) return;
  postBrowseAllPublicPhotos = browseAllPublicPhotos;
  postPublicPhotoCache.clear();
  postPublicPhotoPositionPromise = null;
  postPublicPhotoPosition = null;
  if (postBrowseAllPublicPhotos) preparePublicPhotoPosition(postPhotos[postIndex]);
  if (postMenu) postMenu.title = 'Filter by category';
  postOrigin = !adminView.classList.contains('hidden') ? 'admin' : !dashboardView.classList.contains('hidden') ? 'dashboard' : 'home';
  postOriginScroll = window.scrollY;
  showView('browse');
  renderPostFilters(); renderPost();
}

function closePostBrowser() {
  document.body.classList.remove('post-browser-open');
  if (postOrigin === 'home') {
    postBrowser?.classList.add('hidden');
    homeView.classList.remove('hidden');
    syncNavPill('rules');
    window.scrollTo({ top: postOriginScroll, behavior: 'auto' });
    updateHeroScrollVisibility();
  } else {
    showView(postOrigin);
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
  }
}

coverflowStage?.addEventListener('pointerdown', event => { showcaseDrag = { x: event.clientX, y: event.clientY }; });
coverflowStage?.addEventListener('pointerup', event => {
  if (!showcaseDrag) return;
  const dx = event.clientX - showcaseDrag.x; const dy = event.clientY - showcaseDrag.y; showcaseDrag = null;
  if (Math.abs(dx) > 34 && Math.abs(dx) > Math.abs(dy)) {
    galleryGestureSwiped = true;
    setShowcaseIndex(showcaseIndex + (dx < 0 ? 1 : -1));
  }
});
coverflowStage?.addEventListener('pointercancel', () => { showcaseDrag = null; });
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
postMenu?.addEventListener('click', () => { const hidden = postFilterPopover.classList.toggle('hidden'); postMenu.setAttribute('aria-expanded', String(!hidden)); });
document.getElementById('post-browser-close')?.addEventListener('click', closePostBrowser);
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
  if (!currentUser) {
    controls.forEach(control => { control.checked = false; });
    openAuthModal('login');
    return;
  }
  postLikeUpdateInFlight = true;
  controls.forEach(control => { control.checked = checked; });
  const { error } = await supabase.rpc('set_submission_like', {
    p_submission_id: photo.id,
    p_liked: checked
  });
  if (error) {
    controls.forEach(control => { control.checked = !checked; });
    showToast(`Could not update like: ${error.message || 'database request failed.'}`, true);
  }
  postLikeUpdateInFlight = false;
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
bindPostSwipe(postDrawer);
window.addEventListener('keydown', event => {
  if (!postBrowser?.classList.contains('hidden')) { if (event.key === 'ArrowLeft') movePost(-1); if (event.key === 'ArrowRight') movePost(1); if (event.key === 'Escape') closePostBrowser(); }
  else if (document.activeElement === coverflowStage) { if (event.key === 'ArrowLeft') setShowcaseIndex(showcaseIndex - 1); if (event.key === 'ArrowRight') setShowcaseIndex(showcaseIndex + 1); }
});
window.addEventListener('resize', () => {
  renderCoverflow();
  if (!postBrowser?.classList.contains('hidden')) requestAnimationFrame(fitPostImage);
});

/* ==========================================================================
   ADMIN DASHBOARD
   ========================================================================== */
async function loadAdminResetRequests() {
  if (!adminResetRequests) return;
  adminResetRequests.innerHTML = '';
  adminResetRequests.classList.add('hidden');

  try {
    const { data, error } = await supabase
      .from('password_reset_requests')
      .select('id, username, user_email, has_real_email, reset_link, created_at')
      .order('created_at', { ascending: false });

    if (error || !data || data.length === 0) return;

    const heading = document.createElement('p');
    heading.className = 'admin-reset-heading';
    heading.textContent = 'Password Reset Requests';
    adminResetRequests.appendChild(heading);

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
        if (adminResetRequests.querySelectorAll('.admin-reset-card').length === 0) {
          adminResetRequests.innerHTML = '';
          adminResetRequests.classList.add('hidden');
        }
      });
      actions.appendChild(dismissBtn);

      card.appendChild(info);
      card.appendChild(actions);
      adminResetRequests.appendChild(card);
    }

    adminResetRequests.classList.remove('hidden');
  } catch {}
}

function openJudgingLightbox(submission) {
  const decoded = decodeSubmissionMeta(submission.description, submission.title);
  lightboxTitle.textContent = decoded.title || submission.category || 'Photo';
  const category = document.getElementById('lightbox-category');
  category.textContent = submission.category || 'Photo';
  lightboxEdited.classList.toggle('hidden', !submission.is_color_graded);
  lightboxDesc.textContent = decoded.description || '';
  lightboxDesc.classList.toggle('hidden', !decoded.description);
  lightboxImg.alt = decoded.title || submission.category || 'Contest photo';
  lightboxImg.classList.toggle('is-landscape', submission.image_layout === 'landscape');
  applyProgressiveImage(lightboxImg, lightboxStage, submission.image_url, { variant: 'full', eager: true });
  judgingLightbox.classList.remove('hidden');
}
function closeJudgingLightbox() { judgingLightbox?.classList.add('hidden'); }
document.getElementById('lightbox-close-btn')?.addEventListener('click', closeJudgingLightbox);
judgingLightbox?.addEventListener('click', event => { if (event.target === judgingLightbox) closeJudgingLightbox(); });
window.addEventListener('keydown', event => { if (event.key === 'Escape' && !judgingLightbox?.classList.contains('hidden')) closeJudgingLightbox(); });

async function loadAdminData() {
  loadAdminResetRequests();
  adminSubmissionsGrid.innerHTML = createLoaderMarkup();

  try {
    // Fetch all submissions joined with profiles
    const { data, error } = await supabase
      .from('submissions')
      .select(`
        id, user_id, slot, image_url, image_path, cloudinary_public_id, category, is_color_graded, image_layout, title, description, created_at,
        profiles ( username, email, ip_address, avatar_url )
      `)
      .order('created_at', { ascending: false });

    if (error) throw error;
    const { data: registeredProfiles, error: profileError } = await supabase.from('profiles').select('id,username,email,ip_address,avatar_url,created_at').order('created_at', { ascending: false });
    if (profileError) throw profileError;
    const submissions = data || [];
    const likeCounts = await fetchLikeCounts(submissions.map(sub => sub.id));
    // Group by user_id
    const userMap = {};
    for (const sub of submissions) {
      const uid = sub.user_id;
      if (!userMap[uid]) {
        userMap[uid] = { profile: sub.profiles, photos: [] };
      }
      userMap[uid].photos.push(sub);
    }

    for (const profile of registeredProfiles || []) if (!userMap[profile.id]) userMap[profile.id] = { profile, photos: [] };

    adminSubmissionsGrid.innerHTML = '';
    for (const uid of Object.keys(userMap)) {
      const { profile, photos } = userMap[uid];
      const card = document.createElement('div');
      card.className = 'admin-user-card';

      // --- Profile row (avatar left, info right) ---
      const profileRow = document.createElement('div');
      profileRow.className = 'admin-profile-row';

      // Avatar
      const avatarWrap = document.createElement('div');
      avatarWrap.className = 'admin-avatar-wrap';
      if (profile?.avatar_url) {
        const img = document.createElement('img');
        img.className = 'admin-avatar-img';
        applyProgressiveImage(img, avatarWrap, profile.avatar_url, { variant: 'thumb' });
        img.alt = profile?.username || '';
        img.loading = 'lazy';
        avatarWrap.appendChild(img);
      } else {
        const initial = document.createElement('span');
        initial.className = 'admin-avatar-initial';
        initial.textContent = (profile?.username || '?')[0].toUpperCase();
        avatarWrap.appendChild(initial);
      }

      // Info column
      const infoCol = document.createElement('div');
      infoCol.className = 'admin-user-info-col';

      const nameEl = document.createElement('span');
      nameEl.className = 'admin-user-name';
      nameEl.textContent = profile?.username || 'Unknown';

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

      // --- Photos row ---
      const photosRow = document.createElement('div');
      photosRow.className = 'admin-photos-row';

      for (const sub of photos) {
        const item = document.createElement('div');
        item.className = 'admin-photo-item';
        const decoded = decodeSubmissionMeta(sub.description, sub.title);
        const thumb = document.createElement('img');
        thumb.className = 'admin-photo-thumb';
        applyProgressiveImage(thumb, item, sub.image_url, { variant: 'thumb' });
        thumb.alt = sub.category;
        thumb.loading = 'lazy';
        thumb.decoding = 'async';
        thumb.addEventListener('click', () => openPostBrowser(photos, photos.indexOf(sub)));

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
      else { const empty = document.createElement('p'); empty.className = 'admin-no-submissions'; empty.textContent = 'No submissions yet'; card.appendChild(empty); }
      adminSubmissionsGrid.appendChild(card);
    }

    // Delete button listeners
    adminSubmissionsGrid.querySelectorAll('.admin-delete-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id   = btn.dataset.id;
        if (!confirm('Delete this submission?')) return;
        btn.disabled = true;
        try {
          const { error: delErr } = await supabase.from('submissions').delete().eq('id', id);
          if (delErr) throw delErr;
          btn.closest('.admin-photo-item').remove();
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

async function checkBanStatus() {
  try {
    const res  = await fetch('https://api.ipify.org?format=json');
    const data = await res.json();
    const myIp = data.ip;
    if (!myIp) return;

    const { data: banRow } = await supabase
      .from('banned_ips')
      .select('ip_address')
      .eq('ip_address', myIp)
      .maybeSingle();

    if (banRow) {
      // Show ban overlay and lock all content
      if (!document.getElementById('ban-overlay')) {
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
        document.body.style.overflow = 'hidden';
        const main = document.querySelector('main');
        if (main) {
          main.style.filter = 'blur(8px)';
          main.style.pointerEvents = 'none';
          main.style.userSelect = 'none';
        }
      }
    }
  } catch {}
}

btnBanIp?.addEventListener('click', async () => {
  const ip = banIpInput?.value.trim();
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
  await renderBannedList();
  showToast(`Banned IP: ${ip}`);
});

btnUnbanIp?.addEventListener('click', async () => {
  const ip = unbanIpInput?.value.trim();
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
  await renderBannedList();
  await renderUnbannedLog();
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
    showView('reset');
  }
});

/* ==========================================================================
   MOBILE TOUCH ANIMATION TRIGGER
   Runs hover-style Uiverse button animations smoothly on touch tap
   ========================================================================== */
function initMobileTapAnimations() {
  const animSelector = '.hero-cta-btn, .uiv-save-btn, .uiv-delete-btn, .nav-login-btn';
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
   BOOT
   ========================================================================== */
initHeroRotator();
initHeroScrollObserver();
initSubmissionClock();
initContributorsSection();
initNavIndicator();
initRulesScrollSpy();
initGuidelinesDropdown();
initMobileTapAnimations();
initMainPhotoGallery();
checkResetPasswordHash();

supabase.auth.getSession().then(({ data: { session } }) => {
  if (session?.user) {
    loadUserProfile(session.user);
    // If page loads on hash reset, don't auto-redirect to dashboard
    if (!window.location.hash.includes('type=recovery') && !window.location.hash.includes('type=password_reset')) {
      // Don't auto-show dashboard on boot Ã¢â‚¬â€ let user navigate
    }
  } else {
    loadUserProfile(null);
  }
});
