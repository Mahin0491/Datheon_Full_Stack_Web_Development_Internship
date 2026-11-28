/**
 * ============================================================================
 * ADMIN LOGIN PAGE CONTROLLER
 * ============================================================================
 */

import { getConfigIssues, isSupabaseConfigured } from './supabase-client.js';
import { getAuthorizedAdminSession, loginAdmin } from './auth.js';

const form = document.getElementById('login-form');
const emailInput = document.getElementById('login-email');
const passwordInput = document.getElementById('login-password');
const togglePasswordBtn = document.getElementById('toggle-password');
const submitBtn = document.getElementById('login-submit');
const spinnerEl = document.getElementById('login-spinner');
const btnLabelEl = document.getElementById('login-btn-label');
const alertEl = document.getElementById('login-alert');
const configWarningEl = document.getElementById('config-warning');

function showAlert(message, type = 'error') {
  if (!alertEl) return;
  alertEl.className = `alert alert-${type}`;
  alertEl.textContent = message;
  alertEl.classList.remove('hidden');
}

function hideAlert() {
  if (!alertEl) return;
  alertEl.classList.add('hidden');
  alertEl.textContent = '';
}

function setLoading(isLoading) {
  submitBtn.disabled = isLoading;
  emailInput.disabled = isLoading;
  passwordInput.disabled = isLoading;
  spinnerEl.classList.toggle('hidden', !isLoading);
  btnLabelEl.textContent = isLoading ? 'Verifying Admin...' : 'Sign In';
}

function handleQueryReason() {
  const params = new URLSearchParams(window.location.search);
  const reason = params.get('reason');
  if (!reason) return;

  if (reason === 'session_expired') {
    showAlert('Your administrator session expired. Please sign in again.', 'warning');
  } else if (reason === 'not_admin') {
    showAlert('Access denied: Authenticated user is not authorized in public.admin_users.', 'error');
  } else if (reason === 'logged_out') {
    showAlert('You have been securely signed out.', 'success');
  } else if (reason === 'login_required') {
    showAlert('Please sign in with your administrator credentials to access the dashboard.', 'info');
  }
}

async function initLoginPage() {
  handleQueryReason();

  // Password show/hide toggle
  togglePasswordBtn?.addEventListener('click', () => {
    const isHidden = passwordInput.type === 'password';
    passwordInput.type = isHidden ? 'text' : 'password';
    togglePasswordBtn.textContent = isHidden ? 'Hide' : 'Show';
    togglePasswordBtn.setAttribute('aria-pressed', String(isHidden));
    togglePasswordBtn.setAttribute('aria-label', isHidden ? 'Hide password' : 'Show password');
    passwordInput.focus();
  });

  // Check Supabase configuration first without crashing if placeholders exist
  if (!isSupabaseConfigured()) {
    const issues = getConfigIssues();
    configWarningEl.textContent =
      `Supabase is not configured yet: ${issues.join(' ')} Open js/supabase-config.js and set your Project URL and Publishable Key.`;
    configWarningEl.classList.remove('hidden');
    submitBtn.disabled = true;
    return;
  }

  // Redirect already-authorized admin directly to dashboard
  try {
    const existing = await getAuthorizedAdminSession();
    if (existing.authorized) {
      window.location.replace('./dashboard.html');
      return;
    }
  } catch {
    // Allow user to proceed with manual login if pre-check fails
  }

  form?.addEventListener('submit', async event => {
    event.preventDefault();
    hideAlert();

    const email = emailInput.value.trim();
    const password = passwordInput.value;

    if (!email || !email.includes('@')) {
      showAlert('Please enter a valid administrator email address.', 'error');
      emailInput.focus();
      return;
    }

    if (!password) {
      showAlert('Please enter your password.', 'error');
      passwordInput.focus();
      return;
    }

    setLoading(true);
    try {
      await loginAdmin(email, password);
      showAlert('Admin verified! Redirecting to dashboard...', 'success');
      window.location.replace('./dashboard.html');
    } catch (error) {
      showAlert(error?.message || 'Login failed. Please verify your credentials.', 'error');
      setLoading(false);
    }
  });
}

initLoginPage();
