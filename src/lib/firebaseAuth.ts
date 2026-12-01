import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

export const GMAIL_SCOPES = ['https://www.googleapis.com/auth/gmail.readonly'];

export interface ClinicianSessionUser {
  uid: string;
  email: string;
  displayName: string;
  provider: 'google' | 'microsoft';
}

// Keep all auth & OAuth tokens strictly in memory (never localStorage/sessionStorage)
let cachedGmailAccessToken: string | null = null;
let cachedMicrosoftSessionToken: string | null = null;
let cachedMicrosoftUser: ClinicianSessionUser | null = null;
let isSigningIn = false;

function buildGoogleProvider(forceConsent = false) {
  const provider = new GoogleAuthProvider();
  for (const scope of GMAIL_SCOPES) {
    provider.addScope(scope);
  }
  if (forceConsent) {
    provider.setCustomParameters({ prompt: 'consent select_account' });
  }
  return provider;
}

export function initAuthListener(
  onSignedIn: (user: ClinicianSessionUser, hasGmailToken: boolean) => void,
  onSignedOut: () => void
) {
  return onAuthStateChanged(auth, (firebaseUser: User | null) => {
    if (firebaseUser) {
      onSignedIn(
        {
          uid: firebaseUser.uid,
          email: firebaseUser.email || '',
          displayName: firebaseUser.displayName || firebaseUser.email || 'Clinician',
          provider: 'google',
        },
        Boolean(cachedGmailAccessToken)
      );
    } else if (cachedMicrosoftSessionToken && cachedMicrosoftUser) {
      onSignedIn(cachedMicrosoftUser, false);
    } else if (!isSigningIn) {
      cachedGmailAccessToken = null;
      onSignedOut();
    }
  });
}

export async function signInWithGoogleAndGmail(forceConsent = false): Promise<{
  user: ClinicianSessionUser;
  gmailAccessToken: string | null;
}> {
  isSigningIn = true;
  try {
    const provider = buildGoogleProvider(forceConsent);
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    cachedGmailAccessToken = credential?.accessToken || null;
    // Clear any prior Microsoft session when signing in with Google
    cachedMicrosoftSessionToken = null;
    cachedMicrosoftUser = null;
    return {
      user: {
        uid: result.user.uid,
        email: result.user.email || '',
        displayName: result.user.displayName || result.user.email || 'Clinician',
        provider: 'google',
      },
      gmailAccessToken: cachedGmailAccessToken,
    };
  } finally {
    isSigningIn = false;
  }
}

export function setMicrosoftSession(
  sessionToken: string,
  user: { uid: string; email?: string; name?: string }
): ClinicianSessionUser {
  cachedMicrosoftSessionToken = sessionToken;
  cachedMicrosoftUser = {
    uid: user.uid,
    email: user.email || '',
    displayName: user.name || user.email || 'Microsoft User',
    provider: 'microsoft',
  };
  return cachedMicrosoftUser;
}

export function getCachedGmailToken(): string | null {
  return cachedGmailAccessToken;
}

export async function getActiveAuthToken(): Promise<string> {
  if (cachedMicrosoftSessionToken) {
    return cachedMicrosoftSessionToken;
  }
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Not signed in. Please sign in with Google or Microsoft.');
  }
  return user.getIdToken();
}

export async function signOutClinician(): Promise<void> {
  if (cachedMicrosoftSessionToken) {
    const token = cachedMicrosoftSessionToken;
    cachedMicrosoftSessionToken = null;
    cachedMicrosoftUser = null;
    try {
      await fetch('/api/auth/microsoft/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch {
      // Best-effort server revocation
    }
  }
  cachedGmailAccessToken = null;
  if (auth.currentUser) {
    await signOut(auth);
  }
}

let voiceLinkerAuth: ReturnType<typeof getAuth> | null = null;

function getVoiceLinkerAuth() {
  if (!voiceLinkerAuth) {
    const secondaryApp = initializeApp(firebaseConfig, 'skybill-google-voice-linker');
    voiceLinkerAuth = getAuth(secondaryApp);
  }
  return voiceLinkerAuth;
}

/**
 * Verifies and links a Google account for Google Voice calls/SMS without modifying
 * the user's primary SkyBill session (works whether signed in via Google or Microsoft).
 */
export async function linkGoogleAccountForVoice(): Promise<{
  email: string;
  displayName: string;
  googleUid: string;
}> {
  const secondaryAuth = getVoiceLinkerAuth();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const result = await signInWithPopup(secondaryAuth, provider);
  const email = result.user.email || '';
  const displayName = result.user.displayName || email || 'Google Voice Account';
  const googleUid = result.user.uid;
  try {
    await signOut(secondaryAuth);
  } catch {
    // non-fatal cleanup of secondary linker auth
  }
  if (!email) {
    throw new Error('Google account did not return an email address.');
  }
  return { email, displayName, googleUid };
}
