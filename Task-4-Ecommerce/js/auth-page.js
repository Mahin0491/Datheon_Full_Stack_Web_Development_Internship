import {
  evaluatePasswordStrength,
  loginCustomer,
  MAX_OTP_LENGTH,
  MIN_OTP_LENGTH,
  registerCustomer,
  requestCustomerPasswordReset,
  RESEND_COOLDOWN_SECONDS,
  resendCustomerOtp,
  sanitizeRedirectTarget,
  updateCustomerPassword,
  validateEmail,
  validateFullName,
  validateOtpToken,
  verifyCustomerOtp,
} from './services/auth-service.js';
import {
  clearRecoveryFlag,
  initSessionManager,
  signOutSession,
  subscribeSession,
} from './services/session-manager.js';
import { buildStorePageHref, syncLocalConfigLinks } from './utils.js';

const VIEWS = ['login', 'register', 'verify-otp', 'forgot-password', 'reset-password'];

const state = {
  activeView: 'login',
  isSubmitting: false,
  cooldownSeconds: 0,
  cooldownTimerId: null,
  redirectTarget: './index.html',
  sessionSnapshot: null,
  eventsBound: false,
  handledCallbackId: 0,
};

let dom = {};

function queryDom() {
  return {
    tabsWrap: document.getElementById('auth-tabs'),
    tabLogin: document.getElementById('tab-login'),
    tabRegister: document.getElementById('tab-register'),
    configBanner: document.getElementById('auth-config-banner'),
    activeBanner: document.getElementById('auth-active-banner'),
    activeSummary: document.getElementById('auth-active-summary'),
    continueLink: document.getElementById('auth-continue-link'),
    signoutBtn: document.getElementById('auth-signout-btn'),
    feedback: document.getElementById('auth-feedback'),

    views: {
      login: document.getElementById('view-login'),
      register: document.getElementById('view-register'),
      'verify-otp': document.getElementById('view-verify-otp'),
      'forgot-password': document.getElementById('view-forgot-password'),
      'reset-password': document.getElementById('view-reset-password'),
    },
    headings: {
      login: document.getElementById('login-heading'),
      register: document.getElementById('register-heading'),
      'verify-otp': document.getElementById('otp-heading'),
      'forgot-password': document.getElementById('forgot-heading'),
      'reset-password': document.getElementById('reset-heading'),
    },

    // Login
    loginForm: document.getElementById('login-form'),
    loginEmail: document.getElementById('login-email'),
    loginPassword: document.getElementById('login-password'),
    loginEmailErr: document.getElementById('login-email-error'),
    loginPassErr: document.getElementById('login-password-error'),
    loginBtn: document.getElementById('login-submit-btn'),

    // Register
    regForm: document.getElementById('register-form'),
    regName: document.getElementById('reg-name'),
    regEmail: document.getElementById('reg-email'),
    regPassword: document.getElementById('reg-password'),
    regConfirm: document.getElementById('reg-confirm'),
    regNameErr: document.getElementById('reg-name-error'),
    regEmailErr: document.getElementById('reg-email-error'),
    regPassErr: document.getElementById('reg-password-error'),
    regConfirmErr: document.getElementById('reg-confirm-error'),
    regStrengthBox: document.getElementById('reg-strength-box'),
    regStrengthLabel: document.getElementById('reg-strength-label'),
    hintLen: document.getElementById('hint-len'),
    hintMix: document.getElementById('hint-mix'),
    hintSym: document.getElementById('hint-sym'),
    regBtn: document.getElementById('reg-submit-btn'),

    // OTP
    otpSuccessBox: document.getElementById('otp-success-box'),
    otpContinueLink: document.getElementById('otp-continue-link'),
    otpForm: document.getElementById('otp-form'),
    otpEmail: document.getElementById('otp-email'),
    otpCode: document.getElementById('otp-code'),
    otpEmailErr: document.getElementById('otp-email-error'),
    otpCodeErr: document.getElementById('otp-code-error'),
    otpBtn: document.getElementById('otp-submit-btn'),
    otpResendBtn: document.getElementById('otp-resend-btn'),
    otpCooldownLabel: document.getElementById('otp-cooldown-label'),

    // Forgot
    forgotForm: document.getElementById('forgot-form'),
    forgotEmail: document.getElementById('forgot-email'),
    forgotEmailErr: document.getElementById('forgot-email-error'),
    forgotBtn: document.getElementById('forgot-submit-btn'),

    // Reset
    resetInvalidBox: document.getElementById('reset-invalid-box'),
    resetForm: document.getElementById('reset-form'),
    resetPassword: document.getElementById('reset-password'),
    resetConfirm: document.getElementById('reset-confirm'),
    resetPassErr: document.getElementById('reset-password-error'),
    resetConfirmErr: document.getElementById('reset-confirm-error'),
    resetStrengthBox: document.getElementById('reset-strength-box'),
    resetStrengthLabel: document.getElementById('reset-strength-label'),
    resetBtn: document.getElementById('reset-submit-btn'),
    resetSuccessBox: document.getElementById('reset-success-box'),
  };
}

function showFeedback(message, type = 'error') {
  if (!dom.feedback) return;
  if (!message) {
    dom.feedback.hidden = true;
    dom.feedback.textContent = '';
    dom.feedback.className = 'auth-banner';
    return;
  }
  dom.feedback.className =
    type === 'success'
      ? 'auth-banner is-success'
      : type === 'warning'
        ? 'auth-banner is-warning'
        : 'auth-banner is-error';
  dom.feedback.textContent = message;
  dom.feedback.hidden = false;
}

function setFieldError(inputEl, errorEl, message) {
  if (!inputEl || !errorEl) return;
  if (message) {
    inputEl.setAttribute('aria-invalid', 'true');
    errorEl.textContent = message;
    errorEl.hidden = false;
  } else {
    inputEl.removeAttribute('aria-invalid');
    errorEl.textContent = '';
    errorEl.hidden = true;
  }
}

function clearAllFieldErrors() {
  const pairs = [
    [dom.loginEmail, dom.loginEmailErr],
    [dom.loginPassword, dom.loginPassErr],
    [dom.regName, dom.regNameErr],
    [dom.regEmail, dom.regEmailErr],
    [dom.regPassword, dom.regPassErr],
    [dom.regConfirm, dom.regConfirmErr],
    [dom.otpEmail, dom.otpEmailErr],
    [dom.otpCode, dom.otpCodeErr],
    [dom.forgotEmail, dom.forgotEmailErr],
    [dom.resetPassword, dom.resetPassErr],
    [dom.resetConfirm, dom.resetConfirmErr],
  ];
  for (const [input, err] of pairs) {
    setFieldError(input, err, '');
  }
}

function updateStrengthMeter(password, boxEl, labelEl, includeHints = false) {
  const result = evaluatePasswordStrength(password);
  if (labelEl) {
    labelEl.textContent = result.label;
  }
  if (boxEl) {
    const tierClass =
      result.score >= 4
        ? 'is-strong'
        : result.score === 3
          ? 'is-good'
          : result.score === 2
            ? 'is-fair'
            : 'is-weak';
    for (const bar of boxEl.querySelectorAll('.strength-bar')) {
      const idx = Number(bar.dataset.bar || 0);
      bar.className = idx <= result.score && password.length > 0 ? `strength-bar ${tierClass}` : 'strength-bar';
    }
  }
  if (includeHints) {
    dom.hintLen?.classList.toggle('is-met', result.checks.minLength);
    dom.hintMix?.classList.toggle('is-met', result.checks.hasLetter && result.checks.hasDigit);
    dom.hintSym?.classList.toggle('is-met', result.checks.hasMixedOrSymbol);
  }
}

function setButtonLoading(button, isLoading, loadingLabel, idleLabel) {
  if (!button) return;
  button.disabled = isLoading;
  button.textContent = isLoading ? loadingLabel : idleLabel;
}

function startResendCooldown(seconds = RESEND_COOLDOWN_SECONDS) {
  if (state.cooldownTimerId) {
    clearInterval(state.cooldownTimerId);
    state.cooldownTimerId = null;
  }
  state.cooldownSeconds = seconds;

  const renderTick = () => {
    if (!dom.otpResendBtn || !dom.otpCooldownLabel) return;
    if (state.cooldownSeconds <= 0) {
      dom.otpResendBtn.disabled = false;
      dom.otpCooldownLabel.textContent = 'Did not receive the email?';
      if (state.cooldownTimerId) {
        clearInterval(state.cooldownTimerId);
        state.cooldownTimerId = null;
      }
    } else {
      dom.otpResendBtn.disabled = true;
      dom.otpCooldownLabel.textContent = `Resend available in ${state.cooldownSeconds}s`;
    }
  };

  renderTick();
  if (seconds > 0) {
    state.cooldownTimerId = setInterval(() => {
      state.cooldownSeconds -= 1;
      renderTick();
    }, 1000);
  }
}

function parseInitialViewFromUrl() {
  const hash = String(globalThis.location?.hash || '').toLowerCase();
  const params = new URLSearchParams(globalThis.location?.search || '');
  const nextRaw = params.get('next');
  const defaultTarget = buildStorePageHref('index.html');
  state.redirectTarget = sanitizeRedirectTarget(nextRaw, defaultTarget);
  if (dom.continueLink) {
    dom.continueLink.href = state.redirectTarget;
  }
  if (dom.otpContinueLink) {
    dom.otpContinueLink.href = state.redirectTarget;
  }
  const adminLink = document.getElementById('auth-admin-portal-link');
  if (adminLink) {
    const isLocal = params.get('local_config') === '1';
    adminLink.href = isLocal
      ? './auth.html?local_config=1&next=.%2Fadmin.html%3Flocal_config%3D1#login'
      : './auth.html?next=./admin.html#login';
  }
  if (state.redirectTarget.includes('admin.html') && dom.headings?.login) {
    dom.headings.login.textContent = 'Admin Portal Sign In';
  }

  if (hash.includes('reset-password') || hash.includes('type=recovery') || params.get('type') === 'recovery') {
    return 'reset-password';
  }
  if (
    hash.includes('verify-otp') ||
    hash.includes('type=signup') ||
    hash.includes('type=email') ||
    params.get('type') === 'signup' ||
    params.get('type') === 'email'
  ) {
    return 'verify-otp';
  }
  if (hash.includes('forgot-password')) return 'forgot-password';
  if (hash.includes('register')) return 'register';
  return 'login';
}

function updateVerifyOtpViewVisibility() {
  const snap = state.sessionSnapshot;
  const isVerifiedSession = Boolean(
    snap?.configured &&
      snap.status === 'authenticated' &&
      snap.user &&
      snap.profile &&
      !snap.isRecoverySession
  );
  if (dom.otpSuccessBox && dom.otpForm) {
    dom.otpSuccessBox.hidden = !isVerifiedSession;
    dom.otpForm.hidden = isVerifiedSession;
  }
}

function updateResetViewVisibility() {
  const snap = state.sessionSnapshot;
  const hasRecovery = Boolean(snap?.configured && (snap.isRecoverySession || snap.user));
  if (dom.resetSuccessBox && !dom.resetSuccessBox.hidden) {
    return;
  }
  if (dom.resetInvalidBox && dom.resetForm) {
    dom.resetInvalidBox.hidden = hasRecovery;
    dom.resetForm.hidden = !hasRecovery;
  }
}

function switchView(viewKey, { updateHash = true, clearFeedback = true, focusHeading = true } = {}) {
  const targetView = VIEWS.includes(viewKey) ? viewKey : 'login';
  state.activeView = targetView;

  if (clearFeedback) {
    showFeedback('');
  }
  clearAllFieldErrors();

  for (const key of VIEWS) {
    if (dom.views[key]) {
      dom.views[key].hidden = key !== targetView;
    }
  }

  const showPrimaryTabs = targetView === 'login' || targetView === 'register';
  if (dom.tabsWrap) {
    dom.tabsWrap.hidden = !showPrimaryTabs;
  }
  if (dom.tabLogin && dom.tabRegister) {
    dom.tabLogin.classList.toggle('is-active', targetView === 'login');
    dom.tabLogin.setAttribute('aria-selected', String(targetView === 'login'));
    dom.tabRegister.classList.toggle('is-active', targetView === 'register');
    dom.tabRegister.setAttribute('aria-selected', String(targetView === 'register'));
  }

  if (targetView === 'reset-password') {
    updateResetViewVisibility();
  } else if (targetView === 'verify-otp') {
    updateVerifyOtpViewVisibility();
  }

  if (updateHash) {
    try {
      const url = new URL(globalThis.location.href);
      const nextHash = `#${targetView}`;
      if (url.hash !== nextHash) {
        url.hash = nextHash;
        if (typeof globalThis.history?.pushState === 'function') {
          globalThis.history.pushState({ view: targetView }, '', url.toString());
        } else {
          globalThis.history?.replaceState?.({}, '', url.toString());
        }
      }
    } catch {
      // Ignore history restriction
    }
  }

  if (focusHeading) {
    requestAnimationFrame(() => {
      dom.headings[targetView]?.focus();
    });
  }
}

function renderSessionBanner(snapshot) {
  state.sessionSnapshot = snapshot;

  if (dom.configBanner) {
    dom.configBanner.hidden = Boolean(snapshot.configured);
  }

  const hasNewCallback =
    snapshot.callbackEventId > 0 && snapshot.callbackEventId !== state.handledCallbackId;

  if (hasNewCallback && snapshot.callbackStatus === 'error') {
    state.handledCallbackId = snapshot.callbackEventId;
    if (snapshot.callbackViewHint === 'reset-password' && state.activeView !== 'reset-password') {
      switchView('reset-password', { updateHash: false, clearFeedback: false, focusHeading: false });
    }
    showFeedback(snapshot.callbackError || 'Verification link is invalid or has expired.', 'error');
  } else if (hasNewCallback && snapshot.callbackStatus === 'verified' && !snapshot.isRecoverySession) {
    state.handledCallbackId = snapshot.callbackEventId;
    if (state.activeView !== 'verify-otp') {
      switchView('verify-otp', { updateHash: false, clearFeedback: false, focusHeading: false });
    }
    showFeedback('Email verified and customer account active.', 'success');
  }

  const showActive =
    Boolean(snapshot.user) &&
    !snapshot.isRecoverySession &&
    state.activeView !== 'reset-password';

  if (dom.activeBanner && dom.activeSummary) {
    dom.activeBanner.hidden = !showActive;
    if (showActive) {
      const displayName =
        snapshot.profile?.full_name ||
        snapshot.user.user_metadata?.full_name ||
        snapshot.user.email ||
        'Customer';
      dom.activeSummary.textContent = `Signed in as ${displayName} (${snapshot.user.email || ''}).`;
    }
  }

  if (snapshot.isRecoverySession && state.activeView !== 'reset-password') {
    switchView('reset-password', { clearFeedback: true });
  } else if (state.activeView === 'reset-password') {
    updateResetViewVisibility();
  } else if (state.activeView === 'verify-otp') {
    updateVerifyOtpViewVisibility();
  }
}

function bindPasswordToggles() {
  document.addEventListener('click', (event) => {
    const toggleBtn = event.target.closest('[data-toggle-password]');
    if (!toggleBtn) return;

    const targetId = toggleBtn.dataset.togglePassword;
    const input = targetId ? document.getElementById(targetId) : null;
    if (!input) return;

    const willReveal = input.type === 'password';
    input.type = willReveal ? 'text' : 'password';
    toggleBtn.textContent = willReveal ? 'Hide' : 'Show';
    toggleBtn.setAttribute('aria-pressed', String(willReveal));
    toggleBtn.setAttribute('aria-label', willReveal ? 'Hide password' : 'Show password');
  });
}

function handleHashOrHistoryChange(event) {
  const currentHash = String(globalThis.location?.hash || '').trim();
  const oldUrl = String(event?.oldURL || '').toLowerCase();
  const cameFromTokenScrub =
    !currentHash &&
    (oldUrl.includes('access_token=') || oldUrl.includes('type=recovery') || oldUrl.includes('type=signup'));
  if (cameFromTokenScrub) {
    return;
  }
  if (!currentHash && state.sessionSnapshot?.isRecoverySession) {
    return;
  }
  const nextView = parseInitialViewFromUrl();
  if (nextView === state.activeView) return;
  switchView(nextView, { updateHash: false, clearFeedback: true, focusHeading: false });
}

function bindEvents() {
  if (state.eventsBound) return;
  state.eventsBound = true;

  bindPasswordToggles();
  globalThis.addEventListener?.('hashchange', handleHashOrHistoryChange);
  globalThis.addEventListener?.('popstate', handleHashOrHistoryChange);

  dom.tabsWrap?.addEventListener('click', (event) => {
    const tab = event.target.closest('[data-view]');
    if (!tab) return;
    switchView(tab.dataset.view);
  });

  document.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-switch-view]');
    if (!btn) return;
    switchView(btn.dataset.switchView);
  });

  dom.signoutBtn?.addEventListener('click', async () => {
    dom.signoutBtn.disabled = true;
    await signOutSession();
    dom.signoutBtn.disabled = false;
    showFeedback('You have been signed out.', 'success');
  });

  dom.regPassword?.addEventListener('input', (e) => {
    updateStrengthMeter(e.target.value, dom.regStrengthBox, dom.regStrengthLabel, true);
  });

  dom.resetPassword?.addEventListener('input', (e) => {
    updateStrengthMeter(e.target.value, dom.resetStrengthBox, dom.resetStrengthLabel, false);
  });

  // 1. Login submission
  dom.loginForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (state.isSubmitting) return;
    clearAllFieldErrors();
    showFeedback('');

    const emailCheck = validateEmail(dom.loginEmail.value);
    if (!emailCheck.valid) {
      setFieldError(dom.loginEmail, dom.loginEmailErr, emailCheck.error);
      dom.loginEmail.focus();
      return;
    }

    const password = dom.loginPassword.value;
    if (!password) {
      setFieldError(dom.loginPassword, dom.loginPassErr, 'Please enter your password.');
      dom.loginPassword.focus();
      return;
    }

    state.isSubmitting = true;
    setButtonLoading(dom.loginBtn, true, 'Signing In...', 'Sign In');

    const res = await loginCustomer({ email: emailCheck.value, password });
    state.isSubmitting = false;
    setButtonLoading(dom.loginBtn, false, 'Signing In...', 'Sign In');

    if (!res.ok) {
      if (res.code === 'EMAIL_NOT_CONFIRMED') {
        dom.otpEmail.value = emailCheck.value;
        switchView('verify-otp', { clearFeedback: false });
        showFeedback(res.error, 'warning');
        return;
      }
      showFeedback(res.error, 'error');
      return;
    }

    showFeedback('Signed in successfully. Redirecting to storefront...', 'success');
    globalThis.location.href = sanitizeRedirectTarget(state.redirectTarget, buildStorePageHref('index.html'));
  });

  // 2. Registration submission
  dom.regForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (state.isSubmitting) return;
    clearAllFieldErrors();
    showFeedback('');

    const nameCheck = validateFullName(dom.regName.value);
    if (!nameCheck.valid) {
      setFieldError(dom.regName, dom.regNameErr, nameCheck.error);
      dom.regName.focus();
      return;
    }

    const emailCheck = validateEmail(dom.regEmail.value);
    if (!emailCheck.valid) {
      setFieldError(dom.regEmail, dom.regEmailErr, emailCheck.error);
      dom.regEmail.focus();
      return;
    }

    const passCheck = evaluatePasswordStrength(dom.regPassword.value);
    if (!passCheck.valid) {
      setFieldError(dom.regPassword, dom.regPassErr, passCheck.error);
      dom.regPassword.focus();
      return;
    }

    if (dom.regPassword.value !== dom.regConfirm.value) {
      setFieldError(
        dom.regConfirm,
        dom.regConfirmErr,
        'Password and confirmation password do not match.'
      );
      dom.regConfirm.focus();
      return;
    }

    state.isSubmitting = true;
    setButtonLoading(
      dom.regBtn,
      true,
      'Sending Verification...',
      'Create Account & Send Verification'
    );

    const res = await registerCustomer({
      fullName: nameCheck.value,
      email: emailCheck.value,
      password: dom.regPassword.value,
      confirmPassword: dom.regConfirm.value,
    });

    state.isSubmitting = false;
    setButtonLoading(
      dom.regBtn,
      false,
      'Sending Verification...',
      'Create Account & Send Verification'
    );

    if (!res.ok) {
      showFeedback(res.error, 'error');
      return;
    }

    if (res.session && !res.needsOtpVerification) {
      showFeedback('Account created and verified. Redirecting...', 'success');
      globalThis.location.href = sanitizeRedirectTarget(state.redirectTarget, buildStorePageHref('index.html'));
      return;
    }

    dom.otpEmail.value = res.email;
    dom.otpCode.value = '';
    startResendCooldown(RESEND_COOLDOWN_SECONDS);
    switchView('verify-otp', { clearFeedback: false });
    showFeedback(
      `Verification email sent to ${res.email}. Enter the ${MIN_OTP_LENGTH}–${MAX_OTP_LENGTH} digit code below or click the confirmation link in your email.`,
      'success'
    );
  });

  // 3. OTP verification submission
  dom.otpForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (state.isSubmitting) return;
    clearAllFieldErrors();
    showFeedback('');

    const emailCheck = validateEmail(dom.otpEmail.value);
    if (!emailCheck.valid) {
      setFieldError(dom.otpEmail, dom.otpEmailErr, emailCheck.error);
      dom.otpEmail.focus();
      return;
    }

    const otpCheck = validateOtpToken(dom.otpCode.value);
    if (!otpCheck.valid) {
      setFieldError(dom.otpCode, dom.otpCodeErr, otpCheck.error);
      dom.otpCode.focus();
      return;
    }

    state.isSubmitting = true;
    setButtonLoading(dom.otpBtn, true, 'Verifying...', 'Verify Email');

    const res = await verifyCustomerOtp({
      email: emailCheck.value,
      token: otpCheck.value,
    });

    state.isSubmitting = false;
    setButtonLoading(dom.otpBtn, false, 'Verifying...', 'Verify Email');

    if (!res.ok) {
      showFeedback(res.error, 'error');
      return;
    }

    showFeedback('Email verified and customer profile synchronized. Redirecting...', 'success');
    globalThis.location.href = sanitizeRedirectTarget(state.redirectTarget, buildStorePageHref('index.html'));
  });

  // 3b. Resend OTP
  dom.otpResendBtn?.addEventListener('click', async () => {
    if (state.isSubmitting || state.cooldownSeconds > 0) return;
    clearAllFieldErrors();
    showFeedback('');

    const emailCheck = validateEmail(dom.otpEmail.value);
    if (!emailCheck.valid) {
      setFieldError(dom.otpEmail, dom.otpEmailErr, emailCheck.error);
      dom.otpEmail.focus();
      return;
    }

    state.isSubmitting = true;
    dom.otpResendBtn.disabled = true;

    const res = await resendCustomerOtp({ email: emailCheck.value });
    state.isSubmitting = false;

    if (!res.ok) {
      dom.otpResendBtn.disabled = false;
      showFeedback(res.error, 'error');
      return;
    }

    startResendCooldown(RESEND_COOLDOWN_SECONDS);
    showFeedback(`A fresh verification code was sent to ${emailCheck.value}.`, 'success');
  });

  // 4. Forgot password
  dom.forgotForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (state.isSubmitting) return;
    clearAllFieldErrors();
    showFeedback('');

    const emailCheck = validateEmail(dom.forgotEmail.value);
    if (!emailCheck.valid) {
      setFieldError(dom.forgotEmail, dom.forgotEmailErr, emailCheck.error);
      dom.forgotEmail.focus();
      return;
    }

    state.isSubmitting = true;
    setButtonLoading(dom.forgotBtn, true, 'Sending Link...', 'Send Recovery Link');

    const res = await requestCustomerPasswordReset({ email: emailCheck.value });
    state.isSubmitting = false;
    setButtonLoading(dom.forgotBtn, false, 'Sending Link...', 'Send Recovery Link');

    if (!res.ok) {
      showFeedback(res.error, 'error');
      return;
    }

    showFeedback(res.message, 'success');
  });

  // 5. Reset password inside active recovery session
  dom.resetForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (state.isSubmitting) return;
    clearAllFieldErrors();
    showFeedback('');

    const passCheck = evaluatePasswordStrength(dom.resetPassword.value);
    if (!passCheck.valid) {
      setFieldError(dom.resetPassword, dom.resetPassErr, passCheck.error);
      dom.resetPassword.focus();
      return;
    }

    if (dom.resetPassword.value !== dom.resetConfirm.value) {
      setFieldError(
        dom.resetConfirm,
        dom.resetConfirmErr,
        'New password and confirmation do not match.'
      );
      dom.resetConfirm.focus();
      return;
    }

    state.isSubmitting = true;
    setButtonLoading(dom.resetBtn, true, 'Updating Password...', 'Update Password');

    const res = await updateCustomerPassword({
      newPassword: dom.resetPassword.value,
      confirmPassword: dom.resetConfirm.value,
    });

    state.isSubmitting = false;
    setButtonLoading(dom.resetBtn, false, 'Updating Password...', 'Update Password');

    if (!res.ok) {
      if (res.code === 'RECOVERY_SESSION_INVALID') {
        dom.resetForm.hidden = true;
        dom.resetInvalidBox.hidden = false;
      }
      showFeedback(res.error, 'error');
      return;
    }

    clearRecoveryFlag();
    dom.resetForm.hidden = true;
    dom.resetSuccessBox.hidden = false;
    showFeedback(res.message, 'success');
  });
}

async function initAuthPage() {
  dom = queryDom();
  syncLocalConfigLinks();
  const initialView = parseInitialViewFromUrl();

  subscribeSession((snapshot) => {
    renderSessionBanner(snapshot);
  });

  bindEvents();
  switchView(initialView, { updateHash: false, focusHeading: false });

  await initSessionManager();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAuthPage, { once: true });
  } else {
    initAuthPage();
  }
}
