// Server-side cryptographic session & OTP authentication utilities.
// Never exposes signing secrets to the client.

import crypto from 'crypto';

export const USER_SESSION_COOKIE = 'nexa_session';
export const ADMIN_SESSION_COOKIE = 'nexa_admin_session';

const USER_SESSION_TTL_SEC = 7 * 24 * 60 * 60; // 7 days
const ADMIN_SESSION_TTL_SEC = 12 * 60 * 60; // 12 hours
const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
const PASSWORD_RESET_TTL_MS = 10 * 60 * 1000; // 10 minutes

export function hashPassword(password) {
  const raw = String(password || '');
  if (raw.length < 6 || raw.length > 128) {
    throw new Error('INVALID_PASSWORD_LENGTH');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(raw, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPasswordHash(password, storedHash) {
  if (typeof password !== 'string' || typeof storedHash !== 'string' || !storedHash) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derivedHex = crypto.scryptSync(password, salt, 64).toString('hex');
    return timingSafeEqualHex(derivedHex, expectedHex);
  } catch {
    return false;
  }
}

export function getAllowedCorsOrigin(req) {
  const rawOrigin = req?.headers?.origin || req?.headers?.Origin || '';
  if (typeof rawOrigin !== 'string' || !rawOrigin.trim()) return null;

  let parsedOrigin;
  try {
    parsedOrigin = new URL(rawOrigin.trim()).origin.toLowerCase();
  } catch {
    return null;
  }

  const allowed = new Set([
    'https://www.nexatraders.io',
    'https://nexatraders.io',
  ]);

  const configuredAppUrl = (process.env.NEXT_PUBLIC_APP_URL || '').trim();
  if (configuredAppUrl) {
    try {
      allowed.add(new URL(configuredAppUrl).origin.toLowerCase());
    } catch {}
  }

  const reqHost = String(req?.headers?.host || req?.headers?.Host || '').trim().toLowerCase();
  if (reqHost) {
    allowed.add(`https://${reqHost}`);
    if (process.env.NODE_ENV !== 'production' && process.env.VERCEL !== '1') {
      allowed.add(`http://${reqHost}`);
    }
  }

  if (process.env.NODE_ENV !== 'production' && process.env.VERCEL !== '1') {
    if (parsedOrigin.startsWith('http://localhost:') || parsedOrigin.startsWith('http://127.0.0.1:')) {
      return parsedOrigin;
    }
  }

  return allowed.has(parsedOrigin) ? parsedOrigin : null;
}

/**
 * Defense-in-depth CSRF protection for state-changing browser endpoints.
 * Rejects cross-site requests via Origin and Sec-Fetch-Site headers.
 */
export function assertSameOriginRequest(req) {
  const secFetchSite = String(req?.headers?.['sec-fetch-site'] || '').trim().toLowerCase();
  if (secFetchSite === 'cross-site') {
    return { allowed: false, error: 'CROSS_SITE_REQUEST_FORBIDDEN' };
  }

  const rawOrigin = req?.headers?.origin || req?.headers?.Origin || '';
  if (typeof rawOrigin === 'string' && rawOrigin.trim()) {
    const matched = getAllowedCorsOrigin(req);
    if (!matched) {
      return { allowed: false, error: 'FORBIDDEN_ORIGIN' };
    }
  }

  return { allowed: true };
}

function getSigningSecret() {
  const secret = (
    process.env.SESSION_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.CRON_SECRET ||
    process.env.HEALTH_CHECK_SECRET ||
    ''
  ).trim();
  if (!secret) {
    throw new Error('SERVER_SESSION_SECRET_NOT_CONFIGURED');
  }
  return crypto.createHash('sha256').update(`nexa-traders-v1:${secret}`).digest();
}

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlDecode(str) {
  if (typeof str !== 'string' || !str) return null;
  const padLen = (4 - (str.length % 4)) % 4;
  const base64 = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
  try {
    return Buffer.from(base64, 'base64');
  } catch {
    return null;
  }
}

export function timingSafeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a.trim().toLowerCase(), 'utf8');
  const bufB = Buffer.from(b.trim().toLowerCase(), 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function signToken(payload) {
  const key = getSigningSecret();
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const sig = crypto.createHmac('sha256', key).update(encodedPayload).digest('hex');
  return `${encodedPayload}.${sig}`;
}

export function verifyToken(token) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, providedSig] = parts;
  if (!encodedPayload || !providedSig) return null;

  let key;
  try {
    key = getSigningSecret();
  } catch {
    return null;
  }

  const expectedSig = crypto.createHmac('sha256', key).update(encodedPayload).digest('hex');
  if (!timingSafeEqualHex(providedSig, expectedSig)) return null;

  const decoded = base64UrlDecode(encodedPayload);
  if (!decoded) return null;

  try {
    const data = JSON.parse(decoded.toString('utf8'));
    if (data && typeof data.exp === 'number' && Date.now() > data.exp) {
      return null;
    }
    return data;
  } catch {
    return null;
  }
}

export function createOtpChallenge({ email, otpCode, purpose = 'auth' }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanOtp = String(otpCode || '').trim();
  const cleanPurpose = purpose === 'reset_password' ? 'reset_password' : 'auth';
  const nonce = crypto.randomBytes(12).toString('hex');
  const key = getSigningSecret();
  const otpHash = crypto
    .createHmac('sha256', key)
    .update(`${cleanEmail}:${cleanOtp}:${cleanPurpose}:${nonce}`)
    .digest('hex');

  return signToken({
    typ: 'otp',
    purpose: cleanPurpose,
    email: cleanEmail,
    nonce,
    otpHash,
    exp: Date.now() + OTP_TTL_MS,
  });
}

export function verifyOtpChallenge({ otpToken, email, otpCode, expectedPurpose = 'auth' }) {
  const payload = verifyToken(otpToken);
  if (!payload || payload.typ !== 'otp') {
    return { valid: false, error: 'OTP_EXPIRED_OR_INVALID' };
  }
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanOtp = String(otpCode || '').trim();
  const tokenPurpose = payload.purpose || 'auth';
  if (expectedPurpose && tokenPurpose !== expectedPurpose) {
    return { valid: false, error: 'OTP_PURPOSE_MISMATCH' };
  }
  if (!cleanEmail || payload.email !== cleanEmail) {
    return { valid: false, error: 'OTP_EMAIL_MISMATCH' };
  }
  const key = getSigningSecret();
  // Support both new purpose-bound HMAC and legacy tokens issued before purpose was added
  const expectedHash = payload.purpose
    ? crypto.createHmac('sha256', key).update(`${cleanEmail}:${cleanOtp}:${tokenPurpose}:${payload.nonce}`).digest('hex')
    : crypto.createHmac('sha256', key).update(`${cleanEmail}:${cleanOtp}:${payload.nonce}`).digest('hex');

  if (!timingSafeEqualHex(payload.otpHash, expectedHash)) {
    return { valid: false, error: 'INVALID_OTP_CODE' };
  }
  return { valid: true, email: cleanEmail, purpose: tokenPurpose };
}

export function createPasswordResetToken({ email }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  return signToken({
    typ: 'pwd_reset',
    email: cleanEmail,
    nonce: crypto.randomBytes(12).toString('hex'),
    exp: Date.now() + PASSWORD_RESET_TTL_MS,
  });
}

export function verifyPasswordResetToken({ resetToken, email }) {
  const payload = verifyToken(resetToken);
  if (!payload || payload.typ !== 'pwd_reset') {
    return { valid: false, error: 'RESET_TOKEN_EXPIRED_OR_INVALID' };
  }
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail || payload.email !== cleanEmail) {
    return { valid: false, error: 'RESET_TOKEN_EMAIL_MISMATCH' };
  }
  return { valid: true, email: cleanEmail };
}

export function parseCookies(req) {
  const header = req?.headers?.cookie || req?.headers?.Cookie || '';
  const cookies = {};
  if (typeof header !== 'string' || !header) return cookies;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) {
      try {
        cookies[k] = decodeURIComponent(v);
      } catch {
        cookies[k] = v;
      }
    }
  }
  return cookies;
}

function buildCookieHeader(name, value, maxAgeSec) {
  const isProd = process.env.NODE_ENV === 'production' || process.env.VERCEL === '1';
  const attrs = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSec}`,
  ];
  if (isProd) attrs.push('Secure');
  return attrs.join('; ');
}

export function setUserSessionCookie(res, { userId, email }) {
  const token = signToken({
    typ: 'user',
    uid: String(userId),
    email: String(email).trim().toLowerCase(),
    iat: Date.now(),
    exp: Date.now() + USER_SESSION_TTL_SEC * 1000,
  });
  res.setHeader('Set-Cookie', buildCookieHeader(USER_SESSION_COOKIE, token, USER_SESSION_TTL_SEC));
  return token;
}

export function clearUserSessionCookie(res) {
  res.setHeader('Set-Cookie', buildCookieHeader(USER_SESSION_COOKIE, '', 0));
}

export function setAdminSessionCookie(res, { email }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const token = signToken({
    typ: 'admin',
    email: cleanEmail,
    iat: Date.now(),
    exp: Date.now() + ADMIN_SESSION_TTL_SEC * 1000,
  });
  res.setHeader('Set-Cookie', buildCookieHeader(ADMIN_SESSION_COOKIE, token, ADMIN_SESSION_TTL_SEC));
  return token;
}

export function clearAdminSessionCookie(res) {
  res.setHeader('Set-Cookie', buildCookieHeader(ADMIN_SESSION_COOKIE, '', 0));
}

export function verifyAdminCredentials(email, password) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const expectedEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const expectedPassword = (process.env.ADMIN_PASSWORD || '').trim();

  // Fail closed when server admin credentials are not configured in environment variables
  if (!expectedEmail || !expectedPassword || !cleanEmail || !password) {
    return false;
  }

  const providedEmailBuf = Buffer.from(cleanEmail, 'utf8');
  const expectedEmailBuf = Buffer.from(expectedEmail, 'utf8');
  if (providedEmailBuf.length !== expectedEmailBuf.length || !crypto.timingSafeEqual(providedEmailBuf, expectedEmailBuf)) {
    return false;
  }

  const providedPassBuf = Buffer.from(String(password), 'utf8');
  const expectedPassBuf = Buffer.from(expectedPassword, 'utf8');
  if (providedPassBuf.length !== expectedPassBuf.length) return false;
  return crypto.timingSafeEqual(providedPassBuf, expectedPassBuf);
}

/**
 * Authenticates a user request strictly on the server.
 * Supports:
 * 1) Signed HttpOnly `nexa_session` cookie (issued by server OTP verification)
 * 2) Bearer token (either Supabase Auth JWT validated via /auth/v1/user, or signed server user token)
 *
 * NEVER trusts user_id or email supplied in request body or query params.
 */
export async function authenticateUserRequest(req, supabaseAdmin) {
  const cookies = parseCookies(req);
  const authHeader = req?.headers?.authorization || req?.headers?.Authorization || '';
  const bearerToken =
    typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : '';

  let verifiedEmail = '';
  let verifiedUid = '';

  // 1. Check signed server session cookie first
  if (cookies[USER_SESSION_COOKIE]) {
    const session = verifyToken(cookies[USER_SESSION_COOKIE]);
    if (session && session.typ === 'user' && session.uid && session.email) {
      verifiedUid = String(session.uid);
      verifiedEmail = String(session.email).trim().toLowerCase();
    }
  }

  // 2. Fallback: Bearer token (signed session token or Supabase Auth JWT)
  if (!verifiedUid && bearerToken) {
    const signed = verifyToken(bearerToken);
    if (signed && signed.typ === 'user' && signed.uid && signed.email) {
      verifiedUid = String(signed.uid);
      verifiedEmail = String(signed.email).trim().toLowerCase();
    } else if (supabaseAdmin && typeof supabaseAdmin.verifySupabaseJwt === 'function') {
      const sbUser = await supabaseAdmin.verifySupabaseJwt(bearerToken);
      if (sbUser && sbUser.email) {
        verifiedEmail = String(sbUser.email).trim().toLowerCase();
        verifiedUid = sbUser.id ? String(sbUser.id) : '';
      }
    }
  }

  if (!verifiedEmail && !verifiedUid) {
    return { authenticated: false, error: 'AUTHENTICATION_REQUIRED' };
  }

  // Always resolve authoritative profile from Supabase
  const profile = verifiedUid
    ? await supabaseAdmin.getProfileById(verifiedUid)
    : await supabaseAdmin.getProfileByEmail(verifiedEmail);

  if (!profile || !profile.id) {
    return { authenticated: false, error: 'USER_PROFILE_NOT_FOUND' };
  }

  // Ensure email matches the profile on record (prevents stale/cross-user tokens)
  if (verifiedEmail && String(profile.email || '').trim().toLowerCase() !== verifiedEmail) {
    return { authenticated: false, error: 'SESSION_USER_MISMATCH' };
  }

  return {
    authenticated: true,
    user: {
      id: String(profile.id),
      email: String(profile.email).trim().toLowerCase(),
      full_name: profile.full_name || '',
      wallet_balance: Number(profile.wallet_balance || 0),
    },
  };
}

export function authenticateAdminRequest(req) {
  const cookies = parseCookies(req);
  const authHeader = req?.headers?.authorization || req?.headers?.Authorization || '';
  const bearerToken =
    typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : '';

  const token = cookies[ADMIN_SESSION_COOKIE] || bearerToken;
  if (!token) {
    return { authenticated: false, error: 'ADMIN_AUTH_REQUIRED' };
  }
  const session = verifyToken(token);
  if (!session || session.typ !== 'admin' || !session.email) {
    return { authenticated: false, error: 'ADMIN_SESSION_INVALID' };
  }
  return {
    authenticated: true,
    admin: {
      email: String(session.email).trim().toLowerCase(),
    },
  };
}
