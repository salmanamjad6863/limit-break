/**
 * Guest-first auth (PLAN.md §7) with passwordless email codes (Supabase Auth):
 * - first launch: a guest (anonymous) account, so anyone can train right away
 * - "Save your progress": the guest adds an email + code → the SAME account becomes permanent (no data moves)
 * - "Sign in": a returning hunter on a new phone gets a code and signs in to their account
 * - Apple / Google: sign in, or (from a guest) link to the SAME account, so "Save your progress" works with them too
 * No passwords to leak, reuse or reset.
 *
 * Supabase setup this relies on: docs/launch/AUTH.md.
 */
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';
import { z } from 'zod';
import { storage } from '@/lib/storage';
import { supabase } from '@/lib/supabase';
import { useSession } from './store';

/** Set by an explicit sign-out; cleared when a guest starts or anyone signs in. */
export const SIGNED_OUT_FLAG = 'lb.session.signedOut';
/**
 * Whether the last session was a saved (email) account. If such a session ends without a deliberate sign-out
 * (refresh token revoked, "sign out of all devices" on another phone), the user gets the sign-in screen,
 * not a silent new guest.
 */
export const LAST_WAS_SAVED_FLAG = 'lb.session.lastWasSaved';

export const EmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, 'That email is too long.')
  .pipe(z.email('Enter a valid email address.'));

/** Supabase email OTP length is configurable (6–10 digits); accept any of them. */
export const CodeSchema = z
  .string()
  .transform((s) => s.replace(/\D/g, ''))
  .pipe(z.string().regex(/^\d{6,10}$/, 'Enter the code from the email.'));

/** Seconds before another code can be requested (Supabase's own per-email limit is 60 s). */
export const RESEND_SECONDS = 60;

export class AuthError extends Error {
  constructor(public kind: 'invalid' | 'rate' | 'expired' | 'exists' | 'noAccount' | 'network' | 'cancelled' | 'unknown', message: string) {
    super(message);
  }
}

/**
 * User-facing messages never echo server internals. Sign-in never reveals whether an email has an account;
 * only "Save your progress" says so, because the user must then sign in to that account instead.
 */
function toAuthError(e: unknown): AuthError {
  if (e instanceof AuthError) return e;
  const err = e as { status?: number; code?: string; message?: string; name?: string };
  const code = err?.code ?? '';
  if (code === 'email_exists' || code === 'user_already_exists') return new AuthError('exists', 'This email already has an account. Sign in to it instead.');
  if (code === 'identity_already_exists') return new AuthError('exists', 'That Apple or Google account is already a LIMITBREAK account. Sign in to it instead.');
  if (err?.status === 429 || code.includes('rate_limit')) return new AuthError('rate', 'Too many attempts. Wait a minute and try again.');
  if (code === 'otp_expired' || code === 'otp_disabled' || err?.status === 403) return new AuthError('expired', 'That code is wrong or has expired. Request a new one.');
  if (code === 'validation_failed' || code === 'email_address_invalid') return new AuthError('invalid', 'Enter a valid email address.');
  // The server answered but couldn't send the email (mail provider down or misconfigured): not the user's connection.
  // auth-js reports any 5xx as AuthRetryableFetchError; status 0 is a real network failure, anything else the server.
  if (/sending .*email|confirmation email/i.test(err?.message ?? '')) {
    return new AuthError('unknown', 'We couldn’t send the email right now. Please try again in a few minutes.');
  }
  if ((err?.status ?? 0) >= 500) return new AuthError('unknown', 'Sign-in is having trouble right now. Please try again in a few minutes.');
  if (err?.name === 'AuthRetryableFetchError' || /network|fetch/i.test(err?.message ?? '')) return new AuthError('network', 'No connection. Check your internet and try again.');
  return new AuthError('unknown', 'Something went wrong. Try again.');
}

function client() {
  if (!supabase) throw new AuthError('unknown', 'Sign-in is not configured in this build.');
  return supabase;
}

/**
 * Sends a one-time code to the email.
 * - after a sign-out (no session): new emails get an account; existing ones just sign in
 * - from a guest session: existing accounts only. Signing in replaces the guest's progress on this phone,
 *   so a typo must not create an empty account; a guest who wants an account uses "Save your progress".
 */
export async function requestCode(rawEmail: string): Promise<string> {
  const parsed = EmailSchema.safeParse(rawEmail);
  if (!parsed.success) throw new AuthError('invalid', parsed.error.issues[0]?.message ?? 'Enter a valid email address.');
  const { status, isGuest } = useSession.getState();
  const shouldCreateUser = !(status === 'signedIn' && isGuest);
  const { error } = await client().auth.signInWithOtp({ email: parsed.data, options: { shouldCreateUser } });
  if (error) {
    // GoTrue answers 422 `otp_disabled` ("Signups not allowed for otp") when create_user is false and no user exists.
    const code = (error as { code?: string }).code ?? '';
    if (!shouldCreateUser && (code === 'otp_disabled' || code === 'user_not_found' || code === 'signup_disabled')) {
      throw new AuthError('noAccount', 'No account uses this email. Check it, or create a new account.');
    }
    throw toAuthError(error);
  }
  return parsed.data;
}

/** Exchanges the emailed code for a session. The session lands in encrypted storage (src/lib/storage.ts). */
export async function verifyCode(email: string, rawCode: string): Promise<void> {
  const parsed = CodeSchema.safeParse(rawCode);
  if (!parsed.success) throw new AuthError('invalid', parsed.error.issues[0]?.message ?? 'Enter the code from the email.');
  const { data, error } = await client().auth.verifyOtp({ email, token: parsed.data, type: 'email' });
  if (error) throw toAuthError(error);
  if (!data.session) throw new AuthError('expired', 'That code is wrong or has expired. Request a new one.');
}

/** Starts a guest account (Supabase anonymous sign-in). Rate-limited per IP by Supabase. */
export async function startGuest(): Promise<void> {
  storage.remove(SIGNED_OUT_FLAG);
  storage.remove(LAST_WAS_SAVED_FLAG);
  const { error } = await client().auth.signInAnonymously();
  if (error) throw toAuthError(error);
}

/**
 * Save your progress: attaches an email to the current guest account and emails a code
 * (Supabase "Change email address" template). The user id stays the same, so nothing is migrated.
 */
export async function requestSaveCode(rawEmail: string): Promise<string> {
  const parsed = EmailSchema.safeParse(rawEmail);
  if (!parsed.success) throw new AuthError('invalid', parsed.error.issues[0]?.message ?? 'Enter a valid email address.');
  const { error } = await client().auth.updateUser({ email: parsed.data });
  if (error) throw toAuthError(error);
  return parsed.data;
}

/** Confirms the email on the guest account; afterwards it is a normal (non-anonymous) account. */
export async function verifySaveCode(email: string, rawCode: string): Promise<void> {
  const parsed = CodeSchema.safeParse(rawCode);
  if (!parsed.success) throw new AuthError('invalid', parsed.error.issues[0]?.message ?? 'Enter the code from the email.');
  const { error } = await client().auth.verifyOtp({ email, token: parsed.data, type: 'email_change' });
  if (error) throw toAuthError(error);
  // Pull the fresh token (is_anonymous: false) so the API and UI see a saved account right away.
  await client().auth.refreshSession();
}

/**
 * Signs out. 'local' revokes this device's refresh token on the server; 'global' revokes every session
 * of the account (use after a lost phone). Local data is wiped by the SIGNED_OUT handler.
 * - 'local' always ends the session on this device (auth-js removes it before calling the server; offline,
 *   only the server-side revoke is skipped and the refresh token simply expires there)
 * - 'global' needs a connection: if the server can't be reached nothing changes and a clear error is thrown
 * Either way the sign-out flag only stays set if this device really has no session any more.
 */
export async function signOut(scope: 'local' | 'global' = 'local'): Promise<void> {
  const c = client();
  // Set before the call: the SIGNED_OUT handler reads it to show the sign-in screen instead of a new guest.
  storage.set(SIGNED_OUT_FLAG, true);
  let error: unknown = null;
  try {
    ({ error } = await c.auth.signOut({ scope }));
  } catch (e) {
    error = e;
  }
  const { data } = await c.auth.getSession().catch(() => ({ data: { session: null } }));
  if (data.session) {
    // Still signed in (global sign-out while offline): keep the flag consistent with reality.
    storage.remove(SIGNED_OUT_FLAG);
    throw error ? toAuthError(error) : new AuthError('unknown', 'Sign-out failed. Try again.');
  }
}

/* ---------------- Apple / Google ---------------- */

/** Apple's native sheet exists on iOS 13+ only. */
/**
 * Apple / Google sign-in stay hidden until the providers are set up in Supabase (docs/launch/AUTH.md).
 * Turn them on with EXPO_PUBLIC_SOCIAL_SIGN_IN=true. Email codes and guest mode always work.
 */
const SOCIAL_SIGN_IN = process.env.EXPO_PUBLIC_SOCIAL_SIGN_IN === 'true';
export const appleAvailable = () => (SOCIAL_SIGN_IN && Platform.OS === 'ios' ? AppleAuthentication.isAvailableAsync() : Promise.resolve(false));
/** Google runs in the system browser (Supabase OAuth), so it works on iOS and Android without a native SDK. */
export const googleAvailable = SOCIAL_SIGN_IN && (Platform.OS === 'ios' || Platform.OS === 'android');

/**
 * Sign in with Apple. `link` (a guest saving progress) attaches Apple to the current account instead,
 * so nothing is migrated. The nonce proves the token was issued for this request.
 */
export async function signInWithApple(link: boolean): Promise<void> {
  const raw = Crypto.randomUUID();
  const hashed = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, raw);
  let token: string | null = null;
  try {
    const cred = await AppleAuthentication.signInAsync({
      requestedScopes: [AppleAuthentication.AppleAuthenticationScope.EMAIL, AppleAuthentication.AppleAuthenticationScope.FULL_NAME],
      nonce: hashed,
    });
    token = cred.identityToken;
  } catch (e) {
    if ((e as { code?: string }).code === 'ERR_REQUEST_CANCELED') throw new AuthError('cancelled', 'Cancelled.');
    throw toAuthError(e);
  }
  if (!token) throw new AuthError('unknown', 'Apple did not return a sign-in token. Try again.');
  const args = { provider: 'apple' as const, token, nonce: raw };
  const { error } = link ? await client().auth.linkIdentity(args) : await client().auth.signInWithIdToken(args);
  if (error) throw toAuthError(error);
  await afterProvider(link);
}

/** Sign in with Google (system browser → Supabase → back to the app with a one-time code). */
export async function signInWithGoogle(link: boolean): Promise<void> {
  const redirectTo = Linking.createURL('auth/callback');
  const options = { redirectTo, skipBrowserRedirect: true };
  const { data, error } = link
    ? await client().auth.linkIdentity({ provider: 'google', options })
    : await client().auth.signInWithOAuth({ provider: 'google', options });
  if (error || !data?.url) throw toAuthError(error ?? new Error('no url'));
  const res = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (res.type !== 'success') throw new AuthError('cancelled', 'Cancelled.');
  const url = new URL(res.url);
  const failure = url.searchParams.get('error_description') ?? url.searchParams.get('error');
  if (failure) throw toAuthError({ code: url.searchParams.get('error_code') ?? '', message: failure });
  const code = url.searchParams.get('code');
  if (!code) throw new AuthError('unknown', 'Google sign-in did not finish. Try again.');
  const exchanged = await client().auth.exchangeCodeForSession(code);
  if (exchanged.error) throw toAuthError(exchanged.error);
  await afterProvider(link);
}

async function afterProvider(link: boolean) {
  storage.remove(SIGNED_OUT_FLAG);
  // a linked guest becomes a saved account: pull the fresh token (is_anonymous: false) right away
  if (link) await client().auth.refreshSession();
}
