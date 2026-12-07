import { router, useLocalSearchParams } from 'expo-router';
import { type ComponentRef, type ReactNode, type RefObject, useEffect, useRef, useState } from 'react';
import { Linking, TextInput, View } from 'react-native';
import {
  appleAvailable, AuthError, googleAvailable, RESEND_SECONDS, requestCode, requestSaveCode, signInWithApple, signInWithGoogle, startGuest, useSession, verifyCode, verifySaveCode,
} from '@/features/session';
import { useOnboarding } from '@/features/onboarding';
import { useMe } from '@/features/progression';
import { env } from '@/lib/env';
import { useTheme } from '@/theme';
import { Button, Icon, type IconName, Page, PressableScale, Text } from '@/ui';
import { LinearGradient } from 'expo-linear-gradient';
import * as AppleAuthentication from 'expo-apple-authentication';

/** Wrong codes allowed per emailed code before a fresh one is required (Supabase also rate-limits per IP). */
const MAX_ATTEMPTS = 5;

type Mode = 'save' | 'signin';

const COPY = {
  save: {
    kicker: 'CREATE ACCOUNT',
    title: 'Create your account',
    body: 'Your plan is ready. Create a free account to save it and start training. No password: we email you a code.',
    cta: 'Create account',
  },
  signin: {
    kicker: 'THE SYSTEM',
    title: 'Welcome back',
    body: 'Sign in with your email. We’ll send you a one-time code.',
    cta: 'Send code',
  },
  // signed out: one email field does both (a new email gets a new account)
  start: {
    kicker: 'THE SYSTEM',
    title: 'Welcome',
    body: 'Sign in with your account email. We’ll send you a one-time code.',
    cta: 'Send code',
  },
} as const;

/**
 * Passwordless email codes, two modes:
 * - save   (guest → saved account): same account, nothing moves
 * - signin (returning hunter, new phone, or after signing out)
 * Shown as a modal for guests, and as the start screen after a sign-out.
 */
export default function SignIn() {
  const { c, spacing, radius, type } = useTheme();
  const params = useLocalSearchParams<{ mode?: string }>();
  const status = useSession((s) => s.status);
  const isGuest = useSession((s) => s.isGuest);
  const me = useMe().data;
  // An account is optional for guests (asked after the first win); they can always close this sheet.
  const guestWithPlan = isGuest && !!me?.onboarded;
  const [mode, setMode] = useState<Mode>(isGuest && (params.mode === 'save' || guestWithPlan) ? 'save' : 'signin');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AuthError | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [attempts, setAttempts] = useState(0);
  const codeRef = useRef<ComponentRef<typeof TextInput>>(null);
  const [hasApple, setHasApple] = useState(false);
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    void appleAvailable().then(setHasApple);
  }, []);
  const linking = isGuest && mode === 'save';
  const provider = async (which: 'apple' | 'google') => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await (which === 'apple' ? signInWithApple(linking) : signInWithGoogle(linking));
      if (linking) router.back();
    } catch (e) {
      if (!(e instanceof AuthError && e.kind === 'cancelled')) fail(e);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const fail = (e: unknown) => setError(e instanceof AuthError ? e : new AuthError('unknown', 'Something went wrong. Try again.'));

  const send = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const target = step === 'email' ? email : sentTo;
      const normalized = mode === 'save' ? await requestSaveCode(target) : await requestCode(target);
      setSentTo(normalized);
      setStep('code');
      setCode('');
      setAttempts(0);
      setCooldown(RESEND_SECONDS);
      setTimeout(() => codeRef.current?.focus(), 250);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const verify = async (value = code) => {
    if (busy || attempts >= MAX_ATTEMPTS) return;
    setBusy(true);
    setError(null);
    try {
      if (mode === 'save') await verifySaveCode(sentTo, value);
      else await verifyCode(sentTo, value);
      // The session listener takes over: once the account is saved / signed in, the route guard closes this screen.
    } catch (e) {
      const next = attempts + 1;
      setAttempts(next);
      setCode('');
      if (next >= MAX_ATTEMPTS) setError(new AuthError('expired', 'Too many wrong codes. Request a new code.'));
      else fail(e);
    } finally {
      setBusy(false);
    }
  };

  // "I'm new here": once the guest session and its (empty) profile are known, leave this screen for the
  // Awakening; otherwise the screen stays on top as a sign-in sheet.
  const [startedGuest, setStartedGuest] = useState(false);
  useEffect(() => {
    if (startedGuest && isGuest && me && !me.onboarded) router.replace('/awakening');
  }, [startedGuest, isGuest, me]);

  const guest = async () => {
    setBusy(true);
    setError(null);
    try {
      // a new hunter starts from a blank Awakening (no consent or answers left from an earlier one on this phone)
      useOnboarding.getState().reset();
      await startGuest();
      setStartedGuest(true);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const onCode = (v: string) => {
    const digits = v.replace(/\D/g, '').slice(0, 10);
    const pasted = digits.length - code.length > 1; // paste or iOS/Android code autofill
    setCode(digits);
    // Auto-submit only a pasted/autofilled code of the expected length; typed codes are sent with Verify,
    // so a project set to a longer code (Supabase allows 6–10) never gets cut off early.
    if (pasted && digits.length >= env.otpLength) void verify(digits);
  };

  const switchToSignIn = () => {
    setMode('signin');
    setStep('email');
    setError(null);
    setCooldown(0);
  };

  // A guest typed an email with no account: offer to save the guest progress to it instead.
  const switchToSave = () => {
    setMode('save');
    setStep('email');
    setError(null);
    setCooldown(0);
  };

  const locked = attempts >= MAX_ATTEMPTS;
  const copy = COPY[isGuest ? mode : 'start'];
  const field = { flexDirection: 'row', alignItems: 'center', gap: spacing[3], paddingHorizontal: spacing[4], borderRadius: radius.md, borderWidth: 1, backgroundColor: c.surface } as const;
  // Back to where the guest came from; with nothing behind the sheet, onboarding or Home.
  const notNow = () => {
    if (router.canGoBack()) router.back();
    else router.replace(me?.onboarded ? '/' : '/awakening');
  };
  const backToEmail = () => { setStep('email'); setError(null); setCode(''); setCooldown(0); };

  // Guests can always close the sheet (an account is optional); the code step adds Back to fix the email.
  const header = step === 'code' || isGuest ? (
    <TopBar
      left={step === 'code' ? <BarButton icon="chevron-back" label="Back" onPress={backToEmail} /> : undefined}
      right={isGuest ? <CloseButton onPress={notNow} /> : undefined}
    />
  ) : undefined;

  return (
    <Page header={header}>
      {step === 'email' ? (
        <>
          <View style={{ alignItems: 'center', gap: spacing[3], marginTop: isGuest ? spacing[2] : spacing[10] }}>
            <BrandMark />
            <View style={{ alignItems: 'center', gap: spacing[2] }}>
              <Text variant="title" style={{ textAlign: 'center' }}>{copy.title}</Text>
              <Text dim style={{ textAlign: 'center', maxWidth: 340 }}>{copy.body}</Text>
            </View>
          </View>

          {isGuest && mode === 'save' ? (
            <View style={{ gap: spacing[2], paddingVertical: spacing[1] }}>
              {BENEFITS.map((b) => (
                <View key={b.text} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[3] }}>
                  <View style={{ width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: `${c.accent}22` }}>
                    <Icon name={b.icon} size={15} color={c.accentGlow} />
                  </View>
                  <Text variant="callout" style={{ flex: 1 }}>{b.text}</Text>
                </View>
              ))}
            </View>
          ) : null}

          <View style={{ gap: spacing[2] }}>
            <Text variant="label" dim>EMAIL</Text>
            <View style={{ ...field, borderColor: error ? c.danger : focused ? c.accent : c.border }}>
              <Icon name="mail-outline" size={20} color={focused ? c.accentGlow : c.textMuted} />
              <TextInput
                value={email}
                onChangeText={(v) => { setEmail(v); setError(null); }}
                onSubmitEditing={send}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                placeholder="you@example.com"
                placeholderTextColor={c.textMuted}
                selectionColor={c.accentGlow}
                keyboardType="email-address"
                textContentType="emailAddress"
                autoComplete="email"
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="send"
                maxLength={254}
                accessibilityLabel="Email address"
                style={{ flex: 1, color: c.text, fontFamily: type.body.font, fontSize: 17, paddingVertical: spacing[4] }}
              />
            </View>
            <ErrorLine error={error} />
          </View>

          {error?.kind === 'exists' ? <Button variant="secondary" label="Sign in to that account" onPress={switchToSignIn} /> : null}
          {error?.kind === 'noAccount' && isGuest ? <Button variant="secondary" label="Create account with this email" onPress={switchToSave} /> : null}

          <View style={{ gap: spacing[3] }}>
            <Button label={copy.cta} onPress={send} loading={busy} disabled={busy || email.trim().length < 3} />

            {guestWithPlan && mode === 'signin' ? (
              <View style={{ flexDirection: 'row', gap: spacing[2], padding: spacing[3], borderRadius: radius.md, backgroundColor: `${c.warning}14`, borderWidth: 1, borderColor: `${c.warning}33` }}>
                <Icon name="information-circle-outline" size={18} color={c.warning} />
                <Text variant="caption" dim style={{ flex: 1 }}>Signing in opens your existing account. Your guest progress won’t be kept.</Text>
              </View>
            ) : null}

            {hasApple || googleAvailable ? (
              <>
                <Divider label="or" />
                {hasApple ? (
                  <AppleAuthentication.AppleAuthenticationButton
                    buttonType={linking ? AppleAuthentication.AppleAuthenticationButtonType.CONTINUE : AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN}
                    buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.WHITE}
                    cornerRadius={radius.md}
                    style={{ height: 50 }}
                    onPress={() => void provider('apple')}
                  />
                ) : null}
                {googleAvailable ? (
                  <Button variant="secondary" icon="logo-google" label={linking ? 'Save with Google' : 'Continue with Google'} onPress={() => void provider('google')} disabled={busy} />
                ) : null}
              </>
            ) : null}

            {status === 'signedOut' ? (
              <>
                <Divider label="or" />
                <Button variant="secondary" label="I’m new here: get started" onPress={guest} disabled={busy} />
              </>
            ) : null}
          </View>

          {isGuest ? (
            <SwitchLine
              prompt={mode === 'save' ? 'Already have an account?' : 'New here?'}
              action={mode === 'save' ? 'Sign in' : 'Create account'}
              onPress={mode === 'save' ? switchToSignIn : switchToSave}
            />
          ) : null}

          {env.termsUrl || env.privacyUrl ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 4, marginTop: spacing[2] }}>
              <Text variant="micro" muted>By continuing you agree to the</Text>
              {env.termsUrl ? <Link label="Terms" url={env.termsUrl} /> : null}
              {env.termsUrl && env.privacyUrl ? <Text variant="micro" muted>and</Text> : null}
              {env.privacyUrl ? <Link label="Privacy Policy" url={env.privacyUrl} /> : null}
            </View>
          ) : null}
        </>
      ) : (
        <>
          <View style={{ alignItems: 'center', gap: spacing[3], marginTop: spacing[4] }}>
            <View style={{ width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', backgroundColor: `${c.accent}1F`, borderWidth: 1, borderColor: `${c.accent}55` }}>
              <Icon name="mail-unread-outline" size={32} color={c.accentGlow} />
            </View>
            <Text variant="title" style={{ textAlign: 'center' }}>Check your email</Text>
            <Text dim style={{ textAlign: 'center' }}>
              {`Enter the ${env.otpLength}-digit code we sent to`}
            </Text>
            <Text variant="callout" style={{ fontFamily: 'Inter_600SemiBold', marginTop: -spacing[2] }}>{sentTo}</Text>
          </View>

          <CodeBoxes
            inputRef={codeRef}
            value={code}
            length={env.otpLength}
            onChange={onCode}
            onSubmit={() => void verify()}
            editable={!locked}
            hasError={!!error}
          />
          <ErrorLine error={error} center />

          <Button label={locked ? 'Request a new code' : 'Verify'} onPress={locked ? send : () => void verify()} loading={busy}
            disabled={busy || (!locked && code.length < Math.min(6, env.otpLength)) || (locked && cooldown > 0)} />

          <View style={{ alignItems: 'center', gap: spacing[3] }}>
            {cooldown > 0 ? (
              <Text variant="caption" muted>{`Didn’t get it? Resend in ${cooldown}s`}</Text>
            ) : (
              <SwitchLine prompt="Didn’t get it?" action="Resend code" onPress={send} disabled={busy} />
            )}
            <Text variant="micro" muted style={{ textAlign: 'center' }}>Check your spam folder. The code expires in 10 minutes.</Text>
          </View>
        </>
      )}
    </Page>
  );
}

const BENEFITS: { icon: IconName; text: string }[] = [
  { icon: 'cloud-done-outline', text: 'Your rank, XP and workouts are backed up' },
  { icon: 'phone-portrait-outline', text: 'Sign in on any phone and pick up where you left off' },
  { icon: 'people-outline', text: 'Join guilds, leagues and the community' },
];

/** The brand mark: a glowing emblem and the wordmark. */
function BrandMark() {
  const { c } = useTheme();
  return (
    <View style={{ alignItems: 'center', gap: 10 }}>
      <LinearGradient colors={['#8B6DFF', c.accent]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
        style={{ width: 64, height: 64, borderRadius: 20, alignItems: 'center', justifyContent: 'center', boxShadow: `0 10px 30px ${c.accent}55` }}>
        <Icon name="flash" size={30} color="#FFFFFF" />
      </LinearGradient>
      <Text variant="label" color={c.accentGlow} style={{ letterSpacing: 3 }}>LIMITBREAK</Text>
    </View>
  );
}

function TopBar({ left, right }: { left?: ReactNode; right?: ReactNode }) {
  const { spacing } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing[4], minHeight: 48 }}>
      <View>{left}</View>
      <View>{right}</View>
    </View>
  );
}

function BarButton({ label, icon, onPress }: { label: string; icon: IconName; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <PressableScale haptic="tap" onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={12}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 2, paddingVertical: 8 }}>
      <Icon name={icon} size={20} color={c.textDim} />
      <Text variant="callout" color={c.textDim}>{label}</Text>
    </PressableScale>
  );
}

function CloseButton({ onPress }: { onPress: () => void }) {
  const { c } = useTheme();
  return (
    <PressableScale haptic="tap" onPress={onPress} accessibilityRole="button" accessibilityLabel="Close" hitSlop={10}
      style={{ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: c.surfaceRaised, borderWidth: 1, borderColor: c.border }}>
      <Icon name="close" size={18} color={c.textDim} />
    </PressableScale>
  );
}

function Divider({ label }: { label: string }) {
  const { c, spacing } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[3] }}>
      <View style={{ flex: 1, height: 1, backgroundColor: c.border }} />
      <Text variant="micro" muted>{label.toUpperCase()}</Text>
      <View style={{ flex: 1, height: 1, backgroundColor: c.border }} />
    </View>
  );
}

function SwitchLine({ prompt, action, onPress, disabled }: { prompt: string; action: string; onPress: () => void; disabled?: boolean }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6 }}>
      <Text variant="callout" muted>{prompt}</Text>
      <PressableScale haptic="tap" onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={action} hitSlop={10}>
        <Text variant="callout" color={c.accentGlow} style={{ fontFamily: 'Inter_600SemiBold' }}>{action}</Text>
      </PressableScale>
    </View>
  );
}

function ErrorLine({ error, center }: { error: AuthError | null; center?: boolean }) {
  const { c } = useTheme();
  if (!error) return null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 6, justifyContent: center ? 'center' : 'flex-start' }} accessibilityLiveRegion="polite">
      <Icon name="alert-circle" size={16} color={c.danger} />
      <Text variant="caption" color={c.danger} style={{ flexShrink: 1 }}>{error.message}</Text>
    </View>
  );
}

/** One box per digit over a single hidden input, so paste and iOS/Android code autofill keep working. */
function CodeBoxes({ inputRef, value, length, onChange, onSubmit, editable, hasError }: {
  inputRef: RefObject<ComponentRef<typeof TextInput> | null>; value: string; length: number; onChange: (v: string) => void; onSubmit: () => void; editable: boolean; hasError: boolean;
}) {
  const { c, radius } = useTheme();
  const [focused, setFocused] = useState(true);
  const cells = Array.from({ length }, (_, i) => value[i] ?? '');
  const active = Math.min(value.length, length - 1);
  return (
    <PressableScale onPress={() => inputRef.current?.focus()} accessibilityRole="none">
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: length > 6 ? 6 : 10 }}>
        {cells.map((d, i) => {
          const on = focused && editable && i === active;
          return (
            <View key={i} style={{
              flex: 1, maxWidth: 52, aspectRatio: 0.82, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center',
              backgroundColor: c.surface, borderWidth: on ? 1.5 : 1,
              borderColor: hasError ? c.danger : on ? c.accent : d ? c.borderStrong : c.border,
            }}>
              <Text variant="headline" style={{ fontSize: 24 }}>{d}</Text>
            </View>
          );
        })}
      </View>
      <TextInput
        ref={inputRef}
        value={value}
        onChangeText={onChange}
        onSubmitEditing={onSubmit}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="one-time-code"
        maxLength={length}
        editable={editable}
        autoFocus
        caretHidden
        accessibilityLabel="One-time code"
        style={{ position: 'absolute', inset: 0, opacity: 0.02, color: 'transparent' }}
      />
    </PressableScale>
  );
}

function Link({ label, url }: { label: string; url: string }) {
  const { c } = useTheme();
  return (
    <PressableScale haptic="tap" onPress={() => Linking.openURL(url)} accessibilityRole="link" accessibilityLabel={label}>
      <Text variant="micro" color={c.accentGlow}>{label}</Text>
    </PressableScale>
  );
}
