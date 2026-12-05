import {
  formatAuthError,
  logoutCustomer,
  parseAuthCallbackParams,
  syncCustomerProfile,
} from './auth-service.js';
import { getSupabaseRuntime } from './supabase-client.js';

/**
 * Centralized Session Manager for AromaByte storefront pages.
 * - Restores initial session once via Supabase Auth (`getSession`).
 * - Processes email confirmation / recovery URL callbacks safely and idempotently.
 * - Attaches a single `onAuthStateChange` subscription without duplicates.
 * - Caches profile per user ID to avoid redundant DB queries on `TOKEN_REFRESHED`.
 * - Never stores passwords, OTPs, access tokens, or refresh tokens in localStorage.
 */

const initialState = () => ({
  initialized: false,
  configured: false,
  mode: 'demo-fallback',
  status: 'loading', // 'loading' | 'unconfigured' | 'unauthenticated' | 'authenticated' | 'recovery'
  user: null,
  profile: null,
  isRecoverySession: false,
  lastEvent: null,
  callbackStatus: 'none', // 'none' | 'verified' | 'error'
  callbackType: '',
  callbackError: '',
  callbackViewHint: '',
  callbackEventId: 0,
});

let state = initialState();
let activeClient = null;
let authSubscription = null;
let initPromise = null;
let callbackSeq = 0;
const profileCache = new Map();
const inFlightProfileRequests = new Map();
const processedCallbacks = new Set();
const subscribers = new Set();

function hashNonSecretCallbackKey(locationObj, callback) {
  const raw = `${locationObj?.pathname || ''}|${locationObj?.search || ''}|${locationObj?.hash || ''}|${callback?.type || ''}|${callback?.errorCode || ''}`;
  let h = 2166136261;
  for (let i = 0; i < raw.length; i += 1) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `cb_${(h >>> 0).toString(16)}_${raw.length}`;
}

function scrubCallbackUrlIfNeeded(
  callback,
  { isRecoverySession = false, locationObj = globalThis.location } = {}
) {
  if (!callback?.isCallback || locationObj !== globalThis.location) {
    return;
  }
  if (typeof globalThis.history?.replaceState !== 'function' || !globalThis.location?.href) {
    return;
  }
  try {
    const url = new URL(globalThis.location.href);
    const paramsToStrip = ['code', 'token_hash', 'type', 'error', 'error_code', 'error_description'];
    for (const key of paramsToStrip) {
      url.searchParams.delete(key);
    }
    if (isRecoverySession || callback.viewHint === 'reset-password' || callback.type === 'recovery') {
      url.hash = '#reset-password';
    } else if (callback.viewHint) {
      url.hash = `#${callback.viewHint}`;
    } else if (callback.hasTokenParams || /access_token=|refresh_token=|error=|code=/.test(url.hash)) {
      url.hash = callback.error ? '#login' : '#verify-otp';
    }
    globalThis.history.replaceState({}, '', url.toString());
  } catch {
    // Ignore history restriction
  }
}

function urlHasRecoveryHint(locationObj = globalThis.location) {
  if (!locationObj) return false;
  const combined = `${locationObj.search || ''}&${locationObj.hash || ''}`.toLowerCase();
  return combined.includes('type=recovery');
}

function getSnapshot() {
  return Object.freeze({
    ...state,
    user: state.user ? Object.freeze({ ...state.user }) : null,
    profile: state.profile ? Object.freeze({ ...state.profile }) : null,
  });
}

function notifySubscribers() {
  const snapshot = getSnapshot();
  for (const listener of subscribers) {
    try {
      listener(snapshot);
    } catch {
      // Isolate listener errors
    }
  }
}

async function resolveProfileForSession(user, client, { forceRefresh = false } = {}) {
  if (!user?.id || !client) {
    return null;
  }
  if (!forceRefresh && profileCache.has(user.id)) {
    return profileCache.get(user.id);
  }
  if (!forceRefresh && inFlightProfileRequests.has(user.id)) {
    return inFlightProfileRequests.get(user.id);
  }

  const requestPromise = (async () => {
    try {
      const res = await syncCustomerProfile({ user, client });
      if (res.ok && res.profile) {
        profileCache.set(user.id, res.profile);
        return res.profile;
      }
      return profileCache.get(user.id) ?? null;
    } finally {
      inFlightProfileRequests.delete(user.id);
    }
  })();

  inFlightProfileRequests.set(user.id, requestPromise);
  return requestPromise;
}

function buildCallbackStatePatch(outcome) {
  if (!outcome || outcome.status === 'none') {
    return {};
  }
  callbackSeq += 1;
  return {
    callbackStatus: outcome.status,
    callbackType: outcome.type || '',
    callbackError: outcome.error || '',
    callbackViewHint: outcome.viewHint || '',
    callbackEventId: callbackSeq,
  };
}

async function applyAuthEvent(
  event,
  session,
  client,
  locationObj = globalThis.location,
  callbackInfo = null,
  explicitOutcome = null
) {
  const user = session?.user ?? null;

  if (!user) {
    profileCache.clear();
    const cbPatch = buildCallbackStatePatch(explicitOutcome);
    state = {
      ...state,
      ...cbPatch,
      initialized: true,
      status: state.configured ? 'unauthenticated' : 'unconfigured',
      user: null,
      profile: null,
      isRecoverySession: false,
      lastEvent: event,
    };
    notifySubscribers();
    return;
  }

  const isRecoveryCallback = Boolean(
    callbackInfo?.isCallback &&
      !callbackInfo.error &&
      (callbackInfo.type === 'recovery' || callbackInfo.viewHint === 'reset-password')
  );

  const isRecovery =
    event === 'PASSWORD_RECOVERY' ||
    Boolean(explicitOutcome?.verifiedRecovery) ||
    isRecoveryCallback ||
    (event !== 'SIGNED_OUT' &&
      event !== 'USER_UPDATED' &&
      (state.isRecoverySession || urlHasRecoveryHint(locationObj)));

  const shouldForceProfileRefresh = event === 'SIGNED_IN' || event === 'USER_UPDATED';
  const profile = await resolveProfileForSession(user, client, {
    forceRefresh: shouldForceProfileRefresh,
  });

  if (profile && profile.is_active === false && callbackInfo?.isCallback && !callbackInfo.alreadyProcessed) {
    await logoutCustomer({ client });
    profileCache.clear();
    const disabledPatch = buildCallbackStatePatch({
      status: 'error',
      type: callbackInfo.type,
      error: 'This account is currently inactive. Please contact AromaByte support.',
      viewHint: callbackInfo.viewHint,
    });
    state = {
      ...state,
      ...disabledPatch,
      initialized: true,
      status: state.configured ? 'unauthenticated' : 'unconfigured',
      user: null,
      profile: null,
      isRecoverySession: false,
      lastEvent: event,
    };
    notifySubscribers();
    return;
  }

  let outcomeToApply = explicitOutcome;
  if (
    !outcomeToApply &&
    callbackInfo?.isCallback &&
    !callbackInfo.alreadyProcessed &&
    !callbackInfo.error &&
    !isRecovery
  ) {
    outcomeToApply = profile
      ? {
          status: 'verified',
          type: callbackInfo.type || 'signup',
          error: '',
          viewHint: callbackInfo.viewHint || 'verify-otp',
        }
      : {
          status: 'error',
          type: callbackInfo.type || 'signup',
          error:
            'Your session started, but your customer profile could not be synchronized yet. Please sign in or contact support.',
          viewHint: callbackInfo.viewHint || 'verify-otp',
        };
  }

  const cbPatch = buildCallbackStatePatch(outcomeToApply);
  state = {
    ...state,
    ...cbPatch,
    initialized: true,
    status: isRecovery ? 'recovery' : 'authenticated',
    user,
    profile,
    isRecoverySession: isRecovery,
    lastEvent: event,
  };
  notifySubscribers();
}

/**
 * Initialize centralized session restoration and auth-event listener idempotently.
 */
export async function initSessionManager({
  clientOverride = null,
  runtimeOverride = null,
  locationObj = globalThis.location,
} = {}) {
  if (initPromise && !clientOverride && !runtimeOverride) {
    return initPromise;
  }

  const run = async () => {
    const runtime =
      runtimeOverride ||
      (clientOverride
        ? { client: clientOverride, configured: true, mode: 'supabase' }
        : await getSupabaseRuntime());

    if (!runtime.configured || !runtime.client) {
      state = {
        ...initialState(),
        initialized: true,
        configured: false,
        mode: 'demo-fallback',
        status: 'unconfigured',
        lastEvent: 'UNCONFIGURED',
      };
      notifySubscribers();
      return getSnapshot();
    }

    const client = runtime.client;
    state.configured = true;
    state.mode = runtime.mode || 'supabase';

    const callback = parseAuthCallbackParams(locationObj);
    const callbackKey = callback.isCallback ? hashNonSecretCallbackKey(locationObj, callback) : '';
    const alreadyProcessed = Boolean(callback.isCallback && processedCallbacks.has(callbackKey));
    const callbackContext = { ...callback, alreadyProcessed };

    // Ensure only one onAuthStateChange subscription exists per active client
    if (activeClient !== client) {
      authSubscription?.unsubscribe?.();
      authSubscription = null;
      activeClient = client;

      if (typeof client.auth?.onAuthStateChange === 'function') {
        const subResult = client.auth.onAuthStateChange((event, session) => {
          applyAuthEvent(event, session, client, locationObj);
        });
        authSubscription = subResult?.data?.subscription ?? null;
      }
    }

    let session = null;
    let sessionError = null;
    try {
      const res = await client.auth.getSession();
      sessionError = res?.error ?? null;
      session = sessionError ? null : res?.data?.session ?? null;
    } catch (err) {
      sessionError = err;
      session = null;
    }

    let explicitOutcome = null;

    if (callback.isCallback && !alreadyProcessed) {
      processedCallbacks.add(callbackKey);

      if (callback.error || callback.errorCode || callback.errorDescription) {
        const formatted = formatAuthError(
          {
            message: callback.errorDescription || callback.error,
            code: callback.errorCode || callback.error,
          },
          'This verification or recovery link is invalid or has expired.'
        );
        explicitOutcome = {
          status: 'error',
          type: callback.type,
          error: formatted.message,
          viewHint: callback.viewHint,
        };
      } else if (!session?.user && callback.hasCode) {
        if (!sessionError && typeof client.auth?.exchangeCodeForSession === 'function') {
          try {
            const exchangeRes = await client.auth.exchangeCodeForSession(callback.code);
            if (exchangeRes?.error) {
              const formatted = formatAuthError(
                exchangeRes.error,
                'Verification link is invalid or has expired. Please request a new one.'
              );
              explicitOutcome = {
                status: 'error',
                type: callback.type,
                error: formatted.message,
                viewHint: callback.viewHint,
              };
            } else {
              session =
                exchangeRes?.data?.session ??
                (exchangeRes?.data?.user ? { user: exchangeRes.data.user } : null);
              if (!session?.user) {
                explicitOutcome = {
                  status: 'error',
                  type: callback.type,
                  error:
                    'Verification could not be completed. The link may have expired or already been used.',
                  viewHint: callback.viewHint,
                };
              } else if (callback.type === 'recovery' || callback.viewHint === 'reset-password') {
                explicitOutcome = { verifiedRecovery: true, status: 'none' };
              }
            }
          } catch (err) {
            const formatted = formatAuthError(
              err,
              'Verification link could not be processed. Please request a new one.'
            );
            explicitOutcome = {
              status: 'error',
              type: callback.type,
              error: formatted.message,
              viewHint: callback.viewHint,
            };
          }
        } else {
          const formatted = formatAuthError(
            sessionError,
            'Verification link is invalid or has expired. Please request a new one.'
          );
          explicitOutcome = {
            status: 'error',
            type: callback.type,
            error: formatted.message,
            viewHint: callback.viewHint,
          };
        }
      } else if (!session?.user && callback.hasTokenParams) {
        const formatted = formatAuthError(
          sessionError,
          'Verification link is invalid, expired, or has already been used. Please request a new one.'
        );
        explicitOutcome = {
          status: 'error',
          type: callback.type,
          error: formatted.message,
          viewHint: callback.viewHint,
        };
      }
    }

    await applyAuthEvent('INITIAL_SESSION', session, client, locationObj, callbackContext, explicitOutcome);

    if (callback.isCallback && !alreadyProcessed) {
      scrubCallbackUrlIfNeeded(callback, {
        isRecoverySession: state.isRecoverySession,
        locationObj,
      });
    }

    return getSnapshot();
  };

  if (clientOverride || runtimeOverride) {
    return run();
  }

  initPromise = run();
  return initPromise;
}

export function getSessionState() {
  return getSnapshot();
}

export function subscribeSession(listener, { emitImmediate = true } = {}) {
  if (typeof listener !== 'function') {
    return () => {};
  }
  subscribers.add(listener);
  if (emitImmediate) {
    listener(getSnapshot());
  }
  return () => subscribers.delete(listener);
}

export async function refreshSessionProfile() {
  if (!activeClient || !state.user) {
    return null;
  }
  const profile = await resolveProfileForSession(state.user, activeClient, {
    forceRefresh: true,
  });
  state = { ...state, profile };
  notifySubscribers();
  return profile;
}

export async function signOutSession({ clientOverride = null } = {}) {
  const client = clientOverride || activeClient;
  const result = await logoutCustomer({ client });
  if (result.ok) {
    profileCache.clear();
    inFlightProfileRequests.clear();
    state = {
      ...state,
      status: state.configured ? 'unauthenticated' : 'unconfigured',
      user: null,
      profile: null,
      isRecoverySession: false,
      lastEvent: 'SIGNED_OUT',
      callbackStatus: 'none',
      callbackType: '',
      callbackError: '',
      callbackViewHint: '',
    };
    notifySubscribers();
  }
  return result;
}

export function clearRecoveryFlag() {
  if (state.isRecoverySession) {
    state = {
      ...state,
      isRecoverySession: false,
      status: state.user ? 'authenticated' : state.configured ? 'unauthenticated' : 'unconfigured',
    };
    notifySubscribers();
  }
}

export function resetSessionManagerForTests() {
  authSubscription?.unsubscribe?.();
  authSubscription = null;
  activeClient = null;
  initPromise = null;
  callbackSeq = 0;
  profileCache.clear();
  inFlightProfileRequests.clear();
  processedCallbacks.clear();
  subscribers.clear();
  state = initialState();
}
