import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };

const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedCerts: Record<string, string> = {};
let cachedCertsExpiresAt = 0;

async function getFirebasePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  if (!forceRefresh && Object.keys(cachedCerts).length > 0 && Date.now() < cachedCertsExpiresAt) {
    return cachedCerts;
  }

  const res = await fetch(FIREBASE_CERTS_URL);
  if (!res.ok) {
    throw new Error(`Failed to fetch Firebase public certificates (${res.status}).`);
  }

  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;

  cachedCerts = (await res.json()) as Record<string, string>;
  cachedCertsExpiresAt = Date.now() + Math.max(60, maxAgeSec - 30) * 1000;
  return cachedCerts;
}

function decodeBase64UrlToBuffer(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

async function verifyFirebaseIdToken(token: string): Promise<{
  uid: string;
  email?: string;
  name?: string;
}> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed Firebase ID token.');
  }

  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(decodeBase64UrlToBuffer(headerB64).toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  const payload = JSON.parse(decodeBase64UrlToBuffer(payloadB64).toString('utf8')) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    auth_time?: number;
    email?: string;
    name?: string;
  };

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Invalid Firebase ID token header.');
  }

  let certs = await getFirebasePublicCerts(false);
  let certPem = certs[header.kid];
  if (!certPem) {
    certs = await getFirebasePublicCerts(true);
    certPem = certs[header.kid];
  }
  if (!certPem) {
    throw new Error('Unknown Firebase signing key.');
  }

  const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, 'utf8');
  const signature = decodeBase64UrlToBuffer(sigB64);
  const validSig = crypto.verify('RSA-SHA256', signingInput, certPem, signature);
  if (!validSig) {
    throw new Error('Invalid Firebase ID token signature.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${firebaseConfig.projectId}`;

  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Firebase ID token has expired.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Invalid Firebase ID token issue time.');
  }
  if (payload.aud !== firebaseConfig.projectId) {
    throw new Error('Firebase ID token audience mismatch.');
  }
  if (payload.iss !== expectedIssuer) {
    throw new Error('Firebase ID token issuer mismatch.');
  }
  if (!payload.sub || typeof payload.sub !== 'string' || payload.sub.length > 128) {
    throw new Error('Invalid Firebase ID token subject.');
  }

  return {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : undefined,
    name: typeof payload.name === 'string' ? payload.name : undefined,
  };
}

const SESSION_SIGNING_SECRET =
  process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

export interface AuthenticatedClinician {
  uid: string;
  email?: string;
  name?: string;
  authProvider: 'google' | 'microsoft';
}

export interface AuthRequest extends Request {
  user?: AuthenticatedClinician;
  rawToken?: string;
}

interface MicrosoftSessionRecord {
  uid: string;
  email: string;
  name: string;
  expiresAt: number;
}

interface MicrosoftExchangeRecord {
  sessionToken: string;
  user: AuthenticatedClinician;
  expiresAt: number;
}

const microsoftSessions = new Map<string, MicrosoftSessionRecord>();
const microsoftExchangeCodes = new Map<string, MicrosoftExchangeRecord>();

function signSessionId(sessionId: string): string {
  return crypto
    .createHmac('sha256', SESSION_SIGNING_SECRET)
    .update(sessionId)
    .digest('hex');
}

export function createMicrosoftSession(profile: {
  uid: string;
  email: string;
  name: string;
}): { sessionToken: string; user: AuthenticatedClinician } {
  const sessionId = crypto.randomBytes(24).toString('hex');
  const signature = signSessionId(sessionId);
  const sessionToken = `ms.${sessionId}.${signature}`;
  const expiresAt = Date.now() + 8 * 60 * 60 * 1000; // 8 hours

  microsoftSessions.set(sessionId, {
    uid: profile.uid,
    email: profile.email,
    name: profile.name,
    expiresAt,
  });

  return {
    sessionToken,
    user: {
      uid: profile.uid,
      email: profile.email,
      name: profile.name,
      authProvider: 'microsoft',
    },
  };
}

export function verifyMicrosoftSession(token: string): AuthenticatedClinician | null {
  if (!token.startsWith('ms.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, sessionId, providedSig] = parts;
  if (!sessionId || !providedSig) return null;

  const expectedSig = signSessionId(sessionId);
  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  const record = microsoftSessions.get(sessionId);
  if (!record || record.expiresAt <= Date.now()) {
    microsoftSessions.delete(sessionId);
    return null;
  }

  return {
    uid: record.uid,
    email: record.email,
    name: record.name,
    authProvider: 'microsoft',
  };
}

export function revokeMicrosoftSession(token: string): void {
  if (!token.startsWith('ms.')) return;
  const parts = token.split('.');
  if (parts.length === 3 && parts[1]) {
    microsoftSessions.delete(parts[1]);
  }
}

export function createMicrosoftExchangeCode(
  sessionToken: string,
  user: AuthenticatedClinician
): string {
  const code = crypto.randomBytes(24).toString('hex');
  microsoftExchangeCodes.set(code, {
    sessionToken,
    user,
    expiresAt: Date.now() + 60 * 1000, // 60s single-use TTL
  });
  return code;
}

export function consumeMicrosoftExchangeCode(
  code: string
): { sessionToken: string; user: AuthenticatedClinician } | null {
  const entry = microsoftExchangeCodes.get(code);
  microsoftExchangeCodes.delete(code);
  if (!entry || entry.expiresAt <= Date.now()) {
    return null;
  }
  return { sessionToken: entry.sessionToken, user: entry.user };
}

export async function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in with Google or Microsoft.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Missing bearer token.' });
    return;
  }

  // 1. Check Microsoft HMAC-signed session token
  if (token.startsWith('ms.')) {
    const msUser = verifyMicrosoftSession(token);
    if (!msUser) {
      res.status(401).json({ error: 'Invalid or expired Microsoft session. Please sign in again.' });
      return;
    }
    req.user = msUser;
    req.rawToken = token;
    next();
    return;
  }

  // 2. Verify Firebase Auth ID token (Google Sign-In)
  try {
    const decoded = await verifyFirebaseIdToken(token);
    req.user = {
      uid: decoded.uid,
      email: decoded.email,
      name: decoded.name,
      authProvider: 'google',
    };
    req.rawToken = token;
    next();
  } catch (err) {
    console.error('Firebase ID token verification failed:', err);
    res.status(401).json({ error: 'Invalid or expired session. Please sign in again.' });
  }
}
