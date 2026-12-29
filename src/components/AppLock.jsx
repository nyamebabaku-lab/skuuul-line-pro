// Fingerprint / face unlock for the Android apps (the website never offers it).
// The person signs in once as usual, then turns this on. No PIN or password is stored: they stay signed in,
// and Android's own fingerprint / face / phone-PIN check must pass before the app shows again.
// Same file in all our apps (master copy: projects/applock/appLock.jsx).
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as NativeApp } from '@capacitor/app';
import { BiometricAuth } from '@aparajita/capacitor-biometric-auth';

const NATIVE = Capacitor.getPlatform() === 'android';
const KEY = 'applock-user'; // id of the person it is on for
const ASKED = 'applock-asked'; // ids already offered it on this phone
const RELOCK_AFTER = 2 * 60_000; // long enough to take a photo or send a WhatsApp message

let state = { on: NATIVE ? localStorage.getItem(KEY) : null, unlocked: false };
const subs = new Set();
const set = (patch) => { state = { ...state, ...patch }; subs.forEach((f) => f()); };
const useLock = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => state);

if (NATIVE) {
  let leftAt = 0;
  NativeApp.addListener('appStateChange', ({ isActive }) => {
    if (!isActive) leftAt = leftAt || Date.now();
    else { if (leftAt && Date.now() - leftAt > RELOCK_AFTER) set({ unlocked: false }); leftAt = 0; }
  });
}

/** True on an Android phone that has a fingerprint, face or screen lock set up. */
const available = () => (NATIVE ? BiometricAuth.checkBiometry().then((r) => r.isAvailable || r.deviceIsSecure, () => false) : Promise.resolve(false));
const ask = (title, reason) => BiometricAuth.authenticate({ androidTitle: title, reason, cancelTitle: 'Cancel', allowDeviceCredential: true, androidConfirmationRequired: false });
const cancelled = (e) => ['userCancel', 'systemCancel', 'appCancel'].includes(e?.code);

async function turnOn(userId, appName) {
  await ask(appName, 'Confirm it is you to turn on fingerprint unlock');
  localStorage.setItem(KEY, userId);
  set({ on: userId, unlocked: true });
}
function turnOff() {
  localStorage.removeItem(KEY);
  set({ on: null });
}

const Icon = ({ size = 24 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4M14 13.12c0 2.38 0 6.38-1 8.88M17.29 21.02c.12-.6.43-2.3.5-3.02M2 12a10 10 0 0 1 18-6M2 16h.01M21.8 16c.2-2 .131-5.354 0-6M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2M8.65 22c.21-.66.45-1.32.57-2M9 6.8a6 6 0 0 1 9 5.2v2" />
  </svg>
);

const cover = { position: 'fixed', inset: 0, zIndex: 2147483000, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 24, textAlign: 'center' };
const btn = { width: '100%', maxWidth: 320, minHeight: 48, borderRadius: 14, border: 0, fontSize: 16, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 };

/**
 * Wrap the whole app in this.
 * user: { id, name } of the signed-in person, null when signed out, and undefined while the app is still loading
 * the saved session (important: null would make the saved session look like a fresh sign-in and skip the lock).
 * onSignOut: used by "Sign in with my PIN instead".
 * color: brand colour of the lock screen. secret: what this app calls it ("PIN" or "password").
 */
export function AppLock({ user, appName, color, secret = 'PIN', logo, onSignOut, children }) {
  const { on, unlocked } = useLock();
  const locked = NATIVE && !!user && on === user.id && !unlocked;
  // Someone who has just typed their PIN (signed out → signed in) is not asked again straight away.
  // A saved session loading (undefined → signed in) is not a sign-in, so it stays locked.
  const id = user === undefined ? undefined : user?.id || null;
  const last = useRef(undefined);
  useEffect(() => {
    if (id && last.current === null) set({ unlocked: true });
    if (id === null) set({ unlocked: false });
    last.current = id;
  }, [id]);
  return (
    <>
      <div inert={locked} style={{ display: 'contents' }}>{children}</div>
      {locked && <LockScreen {...{ user, appName, color, secret, logo, onSignOut }} />}
      {!locked && user && <Offer {...{ user, appName, color, secret }} />}
    </>
  );
}

function LockScreen({ user, appName, color, secret, logo, onSignOut }) {
  const [error, setError] = useState('');
  const busy = useRef(false);
  const unlock = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setError('');
    try { await ask(appName, `Unlock ${appName}`); set({ unlocked: true }); } catch (e) { if (!cancelled(e)) setError('That did not work. Try again.'); }
    busy.current = false;
  }, [appName]);
  useEffect(() => { unlock(); }, [unlock]);
  // Sign out first, so the app is never uncovered. If the person backs out, it stays locked.
  const useSecret = async () => { if (!confirm(`Sign out and sign in again with your ${secret}?`)) return; await onSignOut(); };
  return (
    <div role="dialog" aria-modal="true" aria-label="Locked" style={{ ...cover, background: color, color: '#fff' }}>
      {logo || <p style={{ fontSize: 22, fontWeight: 800, margin: 0 }}>{appName}</p>}
      <button type="button" onClick={unlock} aria-label="Unlock" style={{ marginTop: 40, width: 96, height: 96, borderRadius: 48, border: 0, background: '#fff', color, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Icon size={50} /></button>
      <p style={{ margin: '24px 0 0', fontSize: 20, fontWeight: 800 }}>Welcome back{user.name ? `, ${user.name.split(' ')[0]}` : ''}</p>
      <p style={{ margin: '4px 0 0', fontSize: 14, opacity: 0.85 }}>Use your fingerprint, face or phone lock to open.</p>
      <p role="alert" style={{ minHeight: 20, margin: '10px 0', fontSize: 14, fontWeight: 700 }}>{error}</p>
      <button type="button" onClick={unlock} style={{ ...btn, background: '#fff', color }}><Icon size={20} />Unlock</button>
      <button type="button" onClick={useSecret} style={{ ...btn, marginTop: 8, background: 'transparent', color: '#fff', fontSize: 14 }}>Sign in with my {secret} instead</button>
    </div>
  );
}

/** Offered once per person on this phone. */
function Offer({ user, appName, color, secret }) {
  const { on } = useLock();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const asked = (localStorage.getItem(ASKED) || '').split(',');
    if (!NATIVE || on || asked.includes(user.id)) return undefined;
    let live = true;
    available().then((ok) => live && ok && setOpen(true));
    return () => { live = false; };
  }, [user.id, on]);
  if (!open) return null;
  const close = () => { localStorage.setItem(ASKED, [localStorage.getItem(ASKED), user.id].filter(Boolean).join(',')); setOpen(false); };
  const yes = async () => { try { await turnOn(user.id, appName); close(); } catch { /* cancelled: the question stays open */ } };
  return (
    <div role="dialog" aria-modal="true" aria-label="Fingerprint unlock" style={{ ...cover, justifyContent: 'flex-end', background: 'rgba(0,0,0,.55)' }}>
      <div style={{ width: '100%', maxWidth: 400, borderRadius: 24, background: '#fff', color: '#1c1917', padding: 24, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
        <span style={{ color }}><Icon size={44} /></span>
        <p style={{ margin: '12px 0 0', fontSize: 19, fontWeight: 800 }}>Open with your fingerprint?</p>
        <p style={{ margin: '8px 0 18px', fontSize: 14, lineHeight: 1.45, color: '#57534e' }}>Use your fingerprint, face or phone lock instead of typing your {secret}. Anyone who can unlock this phone can open your account, so only turn it on for your own phone.</p>
        <button type="button" onClick={yes} style={{ ...btn, background: color, color: '#fff' }}>Turn on</button>
        <button type="button" onClick={close} style={{ ...btn, marginTop: 6, background: 'transparent', color: '#57534e' }}>Not now</button>
      </div>
    </div>
  );
}

/** On/off row for the settings page. Shows nothing on the website or on a phone with no screen lock. */
export function AppLockSwitch({ user, appName, className, style }) {
  const { on } = useLock();
  const [ok, setOk] = useState(false);
  useEffect(() => { available().then(setOk); }, []);
  const isOn = !!user && on === user.id;
  if (!user || (!ok && !isOn)) return null;
  // Turning it off also needs the fingerprint, so someone holding an open phone can't remove it.
  const toggle = async () => { try { if (isOn) { await ask(appName, 'Turn off fingerprint unlock'); turnOff(); } else await turnOn(user.id, appName); } catch { /* cancelled */ } };
  return (
    <button type="button" role="switch" aria-checked={isOn} onClick={toggle} className={className} style={{ display: 'flex', width: '100%', minHeight: 48, alignItems: 'center', gap: 10, textAlign: 'left', fontWeight: 600, fontSize: 14, ...style }}>
      <Icon size={18} /><span style={{ flex: 1 }}>Fingerprint / face unlock</span><span style={{ fontWeight: 800 }}>{isOn ? 'On' : 'Off'}</span>
    </button>
  );
}
