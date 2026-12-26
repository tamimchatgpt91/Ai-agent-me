import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { NextFunction, Request, Response } from 'express';

let projectId = '';
try {
  const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    projectId = cfg.projectId || '';
  }
} catch {
  projectId = '';
}

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let certCache: Record<string, string> = {};
let certCacheExpiry = 0;

async function getGoogleCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (Object.keys(certCache).length > 0 && now < certCacheExpiry) {
    return certCache;
  }
  const resp = await fetch(GOOGLE_CERTS_URL);
  if (!resp.ok) {
    throw new Error(`Failed to fetch Firebase public signing certificates (${resp.status})`);
  }
  const cc = resp.headers.get('cache-control') || '';
  const match = cc.match(/max-age=(\d+)/i);
  const maxAgeMs = match ? Math.min(Number(match[1]) * 1000, 6 * 3600 * 1000) : 3600 * 1000;
  certCache = (await resp.json()) as Record<string, string>;
  certCacheExpiry = now + maxAgeMs;
  return certCache;
}

function base64UrlDecode(str: string): Buffer {
  const pad = '='.repeat((4 - (str.length % 4)) % 4);
  return Buffer.from(str.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64');
}

export interface VerifiedUser {
  uid: string;
  email?: string;
  emailVerified?: boolean;
  name?: string;
}

export async function verifyFirebaseIdToken(token: string): Promise<VerifiedUser> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed ID token.');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(base64UrlDecode(headerB64).toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported token algorithm.');
  }
  const certs = await getGoogleCerts();
  const cert = certs[header.kid];
  if (!cert) {
    throw new Error('Unknown signing key.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const valid = verifier.verify(cert, base64UrlDecode(sigB64));
  if (!valid) {
    throw new Error('Invalid ID token signature.');
  }

  const payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf8')) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
    name?: string;
  };

  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload.sub || typeof payload.sub !== 'string') {
    throw new Error('Token missing subject UID.');
  }
  if (!payload.exp || payload.exp <= nowSec) {
    throw new Error('Token expired.');
  }
  if (projectId) {
    if (payload.aud !== projectId) {
      throw new Error('Token audience mismatch.');
    }
    if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
      throw new Error('Token issuer mismatch.');
    }
  }

  return {
    uid: payload.sub,
    email: payload.email,
    emailVerified: Boolean(payload.email_verified),
    name: payload.name,
  };
}

export interface AuthedRequest extends Request {
  user?: VerifiedUser;
}

export async function requireAuth(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please sign in to continue.' });
    return;
  }
  try {
    req.user = await verifyFirebaseIdToken(token);
    next();
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Invalid token';
    res.status(401).json({ error: `Session verification failed: ${msg}` });
  }
}

export function isValidSafeId(id: string): boolean {
  return typeof id === 'string' && id.length >= 1 && id.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id);
}
