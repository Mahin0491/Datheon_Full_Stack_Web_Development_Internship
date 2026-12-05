import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildAuthCallbackUrl,
  evaluatePasswordStrength,
  loginCustomer,
  logoutCustomer,
  parseAuthCallbackParams,
  registerCustomer,
  requestCustomerPasswordReset,
  resendCustomerOtp,
  sanitizeRedirectTarget,
  syncCustomerProfile,
  updateCustomerPassword,
  validateEmail,
  validateFullName,
  validateOtpToken,
  verifyCustomerOtp,
} from '../js/services/auth-service.js';
import {
  clearRecoveryFlag,
  getSessionState,
  initSessionManager,
  resetSessionManagerForTests,
  signOutSession,
  subscribeSession,
} from '../js/services/session-manager.js';
import { resetSupabaseRuntimeForTests } from '../js/services/supabase-client.js';

const USER_UUID = '11111111-1111-4111-8111-111111111111';

function createMockStorage() {
  const store = new Map();
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(String(key), String(value));
    },
    removeItem(key) {
      store.delete(String(key));
    },
    clear() {
      store.clear();
    },
    entries() {
      return Array.from(store.entries());
    },
  };
}

function createMockSupabaseAuthClient({
  initialSession = null,
  profileRow = {
    id: USER_UUID,
    email: 'amina@example.com',
    full_name: 'Amina Rahman',
    phone: null,
    role: 'customer',
    is_active: true,
    created_at: '2026-01-01T00:00:00Z',
  },
  authHandlers = {},
} = {}) {
  const calls = {
    signUp: [],
    verifyOtp: [],
    resend: [],
    signInWithPassword: [],
    signOut: 0,
    resetPasswordForEmail: [],
    updateUser: [],
    getSession: 0,
    exchangeCodeForSession: [],
    onAuthStateChange: 0,
    profileSelects: 0,
    profileInserts: 0,
    profileUpdates: [],
  };

  let authListener = null;
  let currentSession = initialSession;
  let storedProfile = profileRow ? { ...profileRow } : null;

  const client = {
    calls,
    emitAuthEvent(event, session = currentSession) {
      currentSession = session;
      if (authListener) {
        authListener(event, session);
      }
    },
    auth: {
      async signUp(payload) {
        calls.signUp.push(payload);
        if (authHandlers.signUp) {
          return authHandlers.signUp(payload);
        }
        return {
          data: {
            user: {
              id: USER_UUID,
              email: payload.email,
              identities: [{ id: 'ident-1' }],
              user_metadata: payload.options?.data || {},
            },
            session: null,
          },
          error: null,
        };
      },
      async verifyOtp(payload) {
        calls.verifyOtp.push(payload);
        if (authHandlers.verifyOtp) {
          return authHandlers.verifyOtp(payload);
        }
        const session = {
          access_token: 'mock-access-token',
          user: {
            id: USER_UUID,
            email: payload.email,
            user_metadata: { full_name: storedProfile?.full_name || 'Amina Rahman' },
          },
        };
        currentSession = session;
        return { data: { session, user: session.user }, error: null };
      },
      async resend(payload) {
        calls.resend.push(payload);
        if (authHandlers.resend) {
          return authHandlers.resend(payload);
        }
        return { data: {}, error: null };
      },
      async signInWithPassword(payload) {
        calls.signInWithPassword.push(payload);
        if (authHandlers.signInWithPassword) {
          return authHandlers.signInWithPassword(payload);
        }
        const session = {
          access_token: 'mock-access-token',
          user: {
            id: USER_UUID,
            email: payload.email,
            user_metadata: { full_name: storedProfile?.full_name || 'Amina Rahman' },
          },
        };
        currentSession = session;
        return { data: { session, user: session.user }, error: null };
      },
      async signOut() {
        calls.signOut += 1;
        if (authHandlers.signOut) {
          return authHandlers.signOut();
        }
        currentSession = null;
        return { error: null };
      },
      async resetPasswordForEmail(email, options) {
        calls.resetPasswordForEmail.push({ email, options });
        if (authHandlers.resetPasswordForEmail) {
          return authHandlers.resetPasswordForEmail(email, options);
        }
        return { data: {}, error: null };
      },
      async updateUser(attrs) {
        calls.updateUser.push(attrs);
        if (authHandlers.updateUser) {
          return authHandlers.updateUser(attrs);
        }
        return {
          data: {
            user: currentSession?.user || { id: USER_UUID, email: 'amina@example.com' },
          },
          error: null,
        };
      },
      async getSession() {
        calls.getSession += 1;
        if (authHandlers.getSession) {
          return authHandlers.getSession();
        }
        return { data: { session: currentSession }, error: null };
      },
      async exchangeCodeForSession(code) {
        calls.exchangeCodeForSession.push(code);
        if (authHandlers.exchangeCodeForSession) {
          return authHandlers.exchangeCodeForSession(code);
        }
        const session = {
          access_token: 'mock-pkce-session-token',
          user: {
            id: USER_UUID,
            email: 'amina@example.com',
            user_metadata: { full_name: storedProfile?.full_name || 'Amina Rahman' },
          },
        };
        currentSession = session;
        return { data: { session, user: session.user }, error: null };
      },
      onAuthStateChange(callback) {
        calls.onAuthStateChange += 1;
        authListener = callback;
        return {
          data: {
            subscription: {
              unsubscribe() {
                if (authListener === callback) {
                  authListener = null;
                }
              },
            },
          },
        };
      },
    },
    from(table) {
      assert.equal(table, 'profiles', `Unexpected table queried during auth: ${table}`);
      return {
        select() {
          return {
            eq(col, val) {
              assert.equal(col, 'id');
              assert.equal(val, USER_UUID);
              return {
                async maybeSingle() {
                  calls.profileSelects += 1;
                  return {
                    data: storedProfile ? { ...storedProfile } : null,
                    error: null,
                  };
                },
              };
            },
          };
        },
        insert(payload) {
          calls.profileInserts += 1;
          throw new Error(`Client must never insert profiles directly: ${JSON.stringify(payload)}`);
        },
        update(patch) {
          calls.profileUpdates.push(patch);
          return {
            eq() {
              return {
                select() {
                  return {
                    async maybeSingle() {
                      storedProfile = storedProfile ? { ...storedProfile, ...patch } : null;
                      return {
                        data: storedProfile ? { ...storedProfile } : null,
                        error: null,
                      };
                    },
                  };
                },
              };
            },
          };
        },
      };
    },
  };

  return client;
}

const originalLocalStorage = globalThis.localStorage;
const originalConfig = globalThis.__AROMABYTE_CONFIG__;

beforeEach(() => {
  resetSessionManagerForTests();
  resetSupabaseRuntimeForTests();
  globalThis.localStorage = createMockStorage();
  globalThis.__AROMABYTE_CONFIG__ = {
    supabase: { url: '', anonKey: '' },
    features: { enableSupabaseCatalog: false },
  };
});

afterEach(() => {
  resetSessionManagerForTests();
  resetSupabaseRuntimeForTests();
  globalThis.localStorage = originalLocalStorage;
  if (originalConfig === undefined) {
    delete globalThis.__AROMABYTE_CONFIG__;
  } else {
    globalThis.__AROMABYTE_CONFIG__ = originalConfig;
  }
});

// 1. Validation & Customer Registration (Email OTP)
test('validators enforce safe full name, email, password strength, and 6-digit OTP rules', () => {
  assert.equal(validateFullName('A').valid, false);
  assert.equal(validateFullName('  Amina   Rahman ').value, 'Amina Rahman');

  assert.equal(validateEmail('not-an-email').valid, false);
  assert.equal(validateEmail('  AMINA@Example.COM ').value, 'amina@example.com');

  assert.equal(evaluatePasswordStrength('short1').valid, false);
  assert.equal(evaluatePasswordStrength('onlyletters').valid, false);
  assert.equal(evaluatePasswordStrength('12345678').valid, false);
  const strong = evaluatePasswordStrength('AromaPass2026!');
  assert.equal(strong.valid, true);
  assert.equal(strong.label, 'Strong');

  assert.equal(validateOtpToken('12ab56').valid, false);
  assert.equal(validateOtpToken('123 456').value, '123456');
});

test('registerCustomer submits normalized metadata without role/admin fields and enforces OTP verification', async () => {
  const client = createMockSupabaseAuthClient();

  const mismatch = await registerCustomer({
    fullName: 'Amina Rahman',
    email: 'amina@example.com',
    password: 'Password1',
    confirmPassword: 'Password2',
    client,
  });
  assert.equal(mismatch.ok, false);
  assert.equal(mismatch.code, 'VALIDATION_ERROR');
  assert.equal(client.calls.signUp.length, 0);

  const res = await registerCustomer({
    fullName: '  Amina   Rahman ',
    email: 'AMINA@example.com',
    password: 'Password1!',
    confirmPassword: 'Password1!',
    emailRedirectTo: 'https://shop.aromabyte.test/auth.html#verify-otp',
    client,
  });

  assert.equal(res.ok, true);
  assert.equal(res.needsOtpVerification, true);
  assert.equal(res.email, 'amina@example.com');
  assert.equal(client.calls.signUp.length, 1);
  assert.deepEqual(client.calls.signUp[0].options.data, { full_name: 'Amina Rahman' });
  assert.equal('role' in client.calls.signUp[0].options.data, false);
});

test('registerCustomer handles obfuscated duplicate accounts safely', async () => {
  const client = createMockSupabaseAuthClient({
    authHandlers: {
      signUp: async () => ({
        data: { user: { id: USER_UUID, identities: [] }, session: null },
        error: null,
      }),
    },
  });

  const res = await registerCustomer({
    fullName: 'Amina Rahman',
    email: 'existing@example.com',
    password: 'Password1!',
    confirmPassword: 'Password1!',
    client,
  });

  assert.equal(res.ok, false);
  assert.equal(res.code, 'USER_EXISTS');
});

// 2. Email OTP Verification & 3. Resend Verification
test('verifyCustomerOtp verifies signup OTP, synchronizes customer profile, and maps expired OTP errors', async () => {
  const client = createMockSupabaseAuthClient();
  const okRes = await verifyCustomerOtp({
    email: 'amina@example.com',
    token: ' 123456 ',
    client,
  });

  assert.equal(okRes.ok, true);
  assert.equal(client.calls.verifyOtp[0].type, 'signup');
  assert.equal(okRes.profile.role, 'customer');

  const expiredClient = createMockSupabaseAuthClient({
    authHandlers: {
      verifyOtp: async () => ({
        data: { user: null, session: null },
        error: { message: 'Token has expired or is invalid', code: 'otp_expired' },
      }),
    },
  });
  const failRes = await verifyCustomerOtp({
    email: 'amina@example.com',
    token: '654321',
    client: expiredClient,
  });
  assert.equal(failRes.ok, false);
  assert.equal(failRes.code, 'TOKEN_EXPIRED');
});

test('resendCustomerOtp invokes signup resend and translates rate limits', async () => {
  const client = createMockSupabaseAuthClient();
  const okRes = await resendCustomerOtp({ email: 'Amina@example.com', client });
  assert.equal(okRes.ok, true);
  assert.deepEqual(client.calls.resend[0], { type: 'signup', email: 'amina@example.com' });

  const limitedClient = createMockSupabaseAuthClient({
    authHandlers: {
      resend: async () => ({ error: { message: 'Email rate limit exceeded' } }),
    },
  });
  const failRes = await resendCustomerOtp({ email: 'amina@example.com', client: limitedClient });
  assert.equal(failRes.ok, false);
  assert.equal(failRes.code, 'RATE_LIMITED');
});

// 4. Customer Login & Logout + Disabled account check
test('loginCustomer handles valid login, invalid credentials, unconfirmed email, disabled profiles, and logout', async () => {
  const client = createMockSupabaseAuthClient();
  const loginRes = await loginCustomer({
    email: 'amina@example.com',
    password: 'Password1!',
    client,
  });
  assert.equal(loginRes.ok, true);
  assert.equal(loginRes.profile.full_name, 'Amina Rahman');

  const logoutRes = await logoutCustomer({ client });
  assert.equal(logoutRes.ok, true);
  assert.equal(client.calls.signOut, 1);

  const badCredsClient = createMockSupabaseAuthClient({
    authHandlers: {
      signInWithPassword: async () => ({
        data: { user: null, session: null },
        error: { message: 'Invalid login credentials' },
      }),
    },
  });
  const badRes = await loginCustomer({
    email: 'amina@example.com',
    password: 'wrong',
    client: badCredsClient,
  });
  assert.equal(badRes.code, 'INVALID_CREDENTIALS');

  const unconfirmedClient = createMockSupabaseAuthClient({
    authHandlers: {
      signInWithPassword: async () => ({
        data: { user: null, session: null },
        error: { message: 'Email not confirmed' },
      }),
    },
  });
  const unconfirmedRes = await loginCustomer({
    email: 'amina@example.com',
    password: 'Password1!',
    client: unconfirmedClient,
  });
  assert.equal(unconfirmedRes.code, 'EMAIL_NOT_CONFIRMED');

  const disabledClient = createMockSupabaseAuthClient({
    profileRow: {
      id: USER_UUID,
      email: 'amina@example.com',
      full_name: 'Amina Rahman',
      phone: null,
      role: 'customer',
      is_active: false,
    },
  });
  const disabledRes = await loginCustomer({
    email: 'amina@example.com',
    password: 'Password1!',
    client: disabledClient,
  });
  assert.equal(disabledRes.ok, false);
  assert.equal(disabledRes.code, 'ACCOUNT_DISABLED');
  assert.equal(disabledClient.calls.signOut, 1);
});

// 5. Forgot Password & Privacy preservation
test('requestCustomerPasswordReset uses safe redirect and preserves account privacy', async () => {
  const client = createMockSupabaseAuthClient({
    authHandlers: {
      resetPasswordForEmail: async () => ({
        error: { message: 'User not found' },
      }),
    },
  });

  const res = await requestCustomerPasswordReset({
    email: 'nobody@example.com',
    redirectTo: 'https://shop.aromabyte.test/auth.html#reset-password',
    client,
  });

  assert.equal(res.ok, true);
  assert.match(res.message, /If an account is registered/i);
  assert.equal(
    client.calls.resetPasswordForEmail[0].options.redirectTo,
    'https://shop.aromabyte.test/auth.html#reset-password'
  );
});

// 6. Recovery Session Handling & 7. Password Update
test('updateCustomerPassword enforces active recovery session and strong password update', async () => {
  const noSessionClient = createMockSupabaseAuthClient({ initialSession: null });
  const expiredRes = await updateCustomerPassword({
    newPassword: 'NewPassword2!',
    confirmPassword: 'NewPassword2!',
    client: noSessionClient,
  });
  assert.equal(expiredRes.ok, false);
  assert.equal(expiredRes.code, 'RECOVERY_SESSION_INVALID');
  assert.equal(noSessionClient.calls.updateUser.length, 0);

  const recoveryClient = createMockSupabaseAuthClient({
    initialSession: {
      access_token: 'recovery-jwt',
      user: { id: USER_UUID, email: 'amina@example.com' },
    },
  });
  const okRes = await updateCustomerPassword({
    newPassword: 'NewPassword2!',
    confirmPassword: 'NewPassword2!',
    client: recoveryClient,
  });
  assert.equal(okRes.ok, true);
  assert.deepEqual(recoveryClient.calls.updateUser[0], { password: 'NewPassword2!' });
});

test('sessionManager detects PASSWORD_RECOVERY and clears recovery flag via clearRecoveryFlag / USER_UPDATED', async () => {
  const client = createMockSupabaseAuthClient({ initialSession: null });
  await initSessionManager({
    clientOverride: client,
    locationObj: { search: '', hash: '' },
  });

  assert.equal(getSessionState().status, 'unauthenticated');

  client.emitAuthEvent('PASSWORD_RECOVERY', {
    access_token: 'recovery-tok',
    user: { id: USER_UUID, email: 'amina@example.com', user_metadata: { full_name: 'Amina' } },
  });

  // Allow async applyAuthEvent microtasks to settle
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(getSessionState().isRecoverySession, true);
  assert.equal(getSessionState().status, 'recovery');

  clearRecoveryFlag();
  assert.equal(getSessionState().isRecoverySession, false);
  assert.equal(getSessionState().status, 'authenticated');
});

// 8. Session Restoration & 9. Auth State Sync without duplicate listeners/queries or secret storage
test('sessionManager restores session, caches profile across TOKEN_REFRESHED, resets on SIGNED_OUT, and never stores secrets in localStorage', async () => {
  const initialSession = {
    access_token: 'secret-jwt-should-not-hit-our-storage',
    user: {
      id: USER_UUID,
      email: 'amina@example.com',
      user_metadata: { full_name: 'Amina Rahman' },
    },
  };
  const client = createMockSupabaseAuthClient({ initialSession });

  const events = [];
  const unsubscribe = subscribeSession(
    (snapshot) => {
      events.push({ status: snapshot.status, event: snapshot.lastEvent, hasUser: Boolean(snapshot.user) });
    },
    { emitImmediate: false }
  );

  const restored = await initSessionManager({
    clientOverride: client,
    locationObj: { search: '', hash: '' },
  });

  assert.equal(restored.status, 'authenticated');
  assert.equal(restored.profile.full_name, 'Amina Rahman');
  assert.equal(client.calls.onAuthStateChange, 1);
  assert.equal(client.calls.profileSelects, 1);

  // Token refresh should reuse cached profile without querying DB again
  client.emitAuthEvent('TOKEN_REFRESHED', initialSession);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(client.calls.profileSelects, 1, 'TOKEN_REFRESHED must not trigger redundant profile query');

  // Sign out via signOutSession resets immediately
  const signOutRes = await signOutSession({ clientOverride: client });
  assert.equal(signOutRes.ok, true);
  assert.equal(getSessionState().status, 'unauthenticated');
  assert.equal(getSessionState().user, null);
  assert.equal(getSessionState().profile, null);
  assert.equal(events.some((e) => e.status === 'unauthenticated' && e.event === 'SIGNED_OUT'), true);

  // Confirm no sensitive auth artifacts were persisted to localStorage by AromaByte services
  assert.equal(globalThis.localStorage.entries().length, 0);
  unsubscribe();
});

// 10. Missing Supabase Configuration Graceful Handling
test('auth service and session manager handle unconfigured Supabase mode gracefully without throwing', async () => {
  const session = await initSessionManager({
    runtimeOverride: { configured: false, client: null, mode: 'demo-fallback' },
  });
  assert.equal(session.configured, false);
  assert.equal(session.status, 'unconfigured');
  assert.equal(session.mode, 'demo-fallback');

  const actions = [
    registerCustomer({
      fullName: 'Amina Rahman',
      email: 'amina@example.com',
      password: 'Password1!',
      confirmPassword: 'Password1!',
    }),
    verifyCustomerOtp({ email: 'amina@example.com', token: '123456' }),
    resendCustomerOtp({ email: 'amina@example.com' }),
    loginCustomer({ email: 'amina@example.com', password: 'Password1!' }),
    requestCustomerPasswordReset({ email: 'amina@example.com' }),
    updateCustomerPassword({ newPassword: 'Password2!', confirmPassword: 'Password2!' }),
  ];

  const results = await Promise.all(actions);
  for (const res of results) {
    assert.equal(res.ok, false);
    assert.equal(res.configured, false);
    assert.equal(res.code, 'SUPABASE_UNCONFIGURED');
  }
});

// 11. Profile Initialization Safeguards & 13. Admin Role Elevation Prevention
test('syncCustomerProfile never inserts profiles and never updates privileged role/is_active fields', async () => {
  const client = createMockSupabaseAuthClient({
    profileRow: {
      id: USER_UUID,
      email: 'amina@example.com',
      full_name: '',
      phone: null,
      role: 'customer',
      is_active: true,
    },
  });

  const syncRes = await syncCustomerProfile({
    user: { id: USER_UUID, user_metadata: { full_name: 'Amina Rahman', role: 'admin' } },
    client,
  });

  assert.equal(syncRes.ok, true);
  assert.equal(client.calls.profileInserts, 0);
  assert.equal(client.calls.profileUpdates.length, 1);
  assert.deepEqual(client.calls.profileUpdates[0], { full_name: 'Amina Rahman' });
  assert.equal('role' in client.calls.profileUpdates[0], false);
  assert.equal('is_active' in client.calls.profileUpdates[0], false);
  assert.equal(syncRes.profile.role, 'customer');

  const missingProfileClient = createMockSupabaseAuthClient({ profileRow: null });
  const missingRes = await syncCustomerProfile({
    user: { id: USER_UUID },
    client: missingProfileClient,
  });
  assert.equal(missingRes.ok, false);
  assert.match(missingRes.error, /not been initialized/i);
  assert.equal(missingProfileClient.calls.profileInserts, 0);
});

// 12. Unsafe Redirect Prevention
test('sanitizeRedirectTarget blocks open redirects and dangerous schemes while allowing internal storefront paths', () => {
  assert.equal(sanitizeRedirectTarget('https://evil.com/phish'), './index.html');
  assert.equal(sanitizeRedirectTarget('//evil.com/login'), './index.html');
  assert.equal(sanitizeRedirectTarget('javascript:alert(1)'), './index.html');
  assert.equal(sanitizeRedirectTarget('data:text/html,<h1>Hi</h1>'), './index.html');
  assert.equal(sanitizeRedirectTarget('..\\..\\secret'), './index.html');
  assert.equal(sanitizeRedirectTarget('/index.html\r\nSet-Cookie:a=b'), './index.html');
  assert.equal(
    sanitizeRedirectTarget('./product.html?slug=leather-tote#specs'),
    './product.html?slug=leather-tote#specs'
  );
  assert.equal(
    buildAuthCallbackUrl('#reset-password', {
      origin: 'https://shop.aromabyte.test',
      pathname: '/store/index.html',
    }),
    'https://shop.aromabyte.test/store/auth.html#reset-password'
  );
});

// 14. Dual-Mode Verification (Option B): 6–8 digit OTPs, Callback URLs, Error & Recovery Handling
test('validateOtpToken and verifyCustomerOtp accept 6-, 7-, and 8-digit OTPs without truncation and reject invalid formats', async () => {
  for (const validCode of ['123456', '1234567', '12345678', ' 1234 5678 ']) {
    const res = validateOtpToken(validCode);
    assert.equal(res.valid, true, `Expected ${validCode} to be valid`);
    assert.equal(res.value, validCode.replace(/\s+/g, ''));
  }

  for (const badCode of ['', '12345', '123456789', '12ab5678', 'abcdef', null]) {
    assert.equal(validateOtpToken(badCode).valid, false, `Expected ${badCode} to be invalid`);
  }

  const client = createMockSupabaseAuthClient();
  const res8 = await verifyCustomerOtp({
    email: 'amina@example.com',
    token: '87654321',
    client,
  });
  assert.equal(res8.ok, true);
  assert.equal(client.calls.verifyOtp.length, 1);
  assert.deepEqual(client.calls.verifyOtp[0], {
    email: 'amina@example.com',
    token: '87654321',
    type: 'signup',
  });
});

test('buildAuthCallbackUrl preserves local_config=1 cleanly in local development without leaking to production origins', () => {
  assert.equal(
    buildAuthCallbackUrl('#verify-otp', {
      origin: 'http://127.0.0.1:5500',
      pathname: '/auth.html',
      search: '?local_config=1',
    }),
    'http://127.0.0.1:5500/auth.html?local_config=1#verify-otp'
  );

  globalThis.localStorage.setItem('aromabyte_use_local_config', 'true');
  assert.equal(
    buildAuthCallbackUrl('#reset-password', {
      origin: 'http://127.0.0.1:5500',
      pathname: '/auth.html',
      search: '',
    }),
    'http://127.0.0.1:5500/auth.html?local_config=1#reset-password'
  );
  assert.equal(
    buildAuthCallbackUrl('#verify-otp', {
      origin: 'http://127.0.0.1:5500',
      pathname: '/auth.html',
      search: '?local_config=0',
    }),
    'http://127.0.0.1:5500/auth.html#verify-otp'
  );
  assert.equal(
    buildAuthCallbackUrl('#verify-otp', {
      origin: 'https://aromabyte.vercel.app',
      pathname: '/auth.html',
      search: '',
    }),
    'https://aromabyte.vercel.app/auth.html#verify-otp'
  );
});

test('parseAuthCallbackParams extracts query and hash callback params safely without exposing raw tokens', () => {
  const pkce = parseAuthCallbackParams({
    search: '?local_config=1&code=pkce-auth-code',
    hash: '#verify-otp',
  });
  assert.equal(pkce.isCallback, true);
  assert.equal(pkce.hasCode, true);
  assert.equal(pkce.code, 'pkce-auth-code');
  assert.equal(pkce.viewHint, 'verify-otp');

  const implicit = parseAuthCallbackParams({
    search: '',
    hash: '#access_token=secret-tok-123&refresh_token=secret-ref-456&type=signup',
  });
  assert.equal(implicit.isCallback, true);
  assert.equal(implicit.hasTokenParams, true);
  assert.equal(implicit.type, 'signup');
  assert.equal(JSON.stringify(implicit).includes('secret-tok-123'), false);
  assert.equal(JSON.stringify(implicit).includes('secret-ref-456'), false);

  const hashErr = parseAuthCallbackParams({
    search: '',
    hash: '#verify-otp&error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired',
  });
  assert.equal(hashErr.isCallback, true);
  assert.equal(hashErr.error, 'access_denied');
  assert.equal(hashErr.errorCode, 'otp_expired');
  assert.match(hashErr.errorDescription, /expired/i);
  assert.equal(hashErr.viewHint, 'verify-otp');

  const queryErr = parseAuthCallbackParams({
    search: '?error=access_denied&error_description=Rejected',
    hash: '#reset-password',
  });
  assert.equal(queryErr.isCallback, true);
  assert.equal(queryErr.error, 'access_denied');
  assert.equal(queryErr.errorDescription, 'Rejected');
  assert.equal(queryErr.viewHint, 'reset-password');
});

test('sessionManager processes PKCE confirmation-link callback cleanly once and prevents duplicate exchange', async () => {
  const client = createMockSupabaseAuthClient({ initialSession: null });
  const callbackLoc = {
    pathname: '/auth.html',
    search: '?local_config=1&code=pkce-confirm-code',
    hash: '#verify-otp',
  };

  const first = await initSessionManager({ clientOverride: client, locationObj: callbackLoc });
  assert.equal(first.status, 'authenticated');
  assert.equal(first.callbackStatus, 'verified');
  assert.equal(first.profile.role, 'customer');
  assert.equal(client.calls.exchangeCodeForSession.length, 1);
  assert.equal(client.calls.exchangeCodeForSession[0], 'pkce-confirm-code');

  // Re-invoking with identical callback URL must not exchange PKCE code a second time
  const second = await initSessionManager({ clientOverride: client, locationObj: callbackLoc });
  assert.equal(client.calls.exchangeCodeForSession.length, 1);
  assert.equal(second.callbackEventId, first.callbackEventId);
});

test('sessionManager never trusts URL params without verified Supabase session and reports callback errors', async () => {
  const unverifiedClient = createMockSupabaseAuthClient({
    initialSession: null,
    authHandlers: {
      exchangeCodeForSession: async () => ({
        data: { session: null, user: null },
        error: { message: 'both auth code and code verifier should be non-empty' },
      }),
    },
  });

  const failedPkce = await initSessionManager({
    clientOverride: unverifiedClient,
    locationObj: { pathname: '/auth.html', search: '?code=spoofed-code', hash: '#verify-otp' },
  });
  assert.equal(failedPkce.status, 'unauthenticated');
  assert.equal(failedPkce.callbackStatus, 'error');
  assert.match(failedPkce.callbackError, /could not be verified|expired/i);

  resetSessionManagerForTests();
  const nullImplicitClient = createMockSupabaseAuthClient({ initialSession: null });
  const fakeImplicit = await initSessionManager({
    clientOverride: nullImplicitClient,
    locationObj: { pathname: '/auth.html', search: '', hash: '#access_token=fake&type=signup' },
  });
  assert.equal(fakeImplicit.status, 'unauthenticated');
  assert.equal(fakeImplicit.callbackStatus, 'error');

  resetSessionManagerForTests();
  const expiredQueryErr = await initSessionManager({
    clientOverride: createMockSupabaseAuthClient({ initialSession: null }),
    locationObj: {
      pathname: '/auth.html',
      search: '?error=access_denied&error_code=otp_expired&error_description=Link+expired',
      hash: '#verify-otp',
    },
  });
  assert.equal(expiredQueryErr.status, 'unauthenticated');
  assert.equal(expiredQueryErr.callbackStatus, 'error');
  assert.match(expiredQueryErr.callbackError, /expired/i);
});

test('sessionManager preserves recovery callback flow and blocks inactive profiles during confirmation callback', async () => {
  const recoveryPkceClient = createMockSupabaseAuthClient({ initialSession: null });
  const recoveryState = await initSessionManager({
    clientOverride: recoveryPkceClient,
    locationObj: {
      pathname: '/auth.html',
      search: '?code=pkce-recovery-code',
      hash: '#reset-password',
    },
  });
  assert.equal(recoveryState.status, 'recovery');
  assert.equal(recoveryState.isRecoverySession, true);
  assert.notEqual(recoveryState.callbackStatus, 'verified');

  resetSessionManagerForTests();
  const disabledCallbackClient = createMockSupabaseAuthClient({
    initialSession: {
      access_token: 'disabled-session',
      user: { id: USER_UUID, email: 'amina@example.com' },
    },
    profileRow: {
      id: USER_UUID,
      email: 'amina@example.com',
      full_name: 'Disabled Customer',
      phone: null,
      role: 'customer',
      is_active: false,
    },
  });
  const disabledState = await initSessionManager({
    clientOverride: disabledCallbackClient,
    locationObj: {
      pathname: '/auth.html',
      search: '?code=disabled-user-code',
      hash: '#verify-otp',
    },
  });
  assert.equal(disabledState.status, 'unauthenticated');
  assert.equal(disabledState.callbackStatus, 'error');
  assert.equal(disabledCallbackClient.calls.signOut, 1);
});
