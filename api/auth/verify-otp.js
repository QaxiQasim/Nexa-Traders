// POST /api/auth/verify-otp
// Verifies the server-signed OTP challenge, resolves/creates the Supabase profile,
// and issues an HttpOnly Secure SameSite=Lax user session cookie (`nexa_session`).

import {
  assertSameOriginRequest,
  clearUserSessionCookie,
  setUserSessionCookie,
  verifyOtpChallenge,
} from '../_lib/auth.js';
import { createSupabaseAdmin } from '../_lib/supabaseAdmin.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, private');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method === 'OPTIONS') return res.status(200).end();

  // Support /api/auth/logout (rewritten via vercel.json) to keep Vercel Hobby function count <= 12
  if (
    req.method === 'DELETE' ||
    req.query?.action === 'logout' ||
    String(req.url || '').includes('logout')
  ) {
    clearUserSessionCookie(res);
    return res.status(200).json({ success: true });
  }

  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed.' });

  const originCheck = assertSameOriginRequest(req);
  if (!originCheck.allowed) {
    return res.status(403).json({ error: 'Forbidden request origin.', code: 'FORBIDDEN_ORIGIN' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = {}; }
  }

  const { email, otpCode, otpToken, fullName, sponsorEmail, sponsorCode } = body || {};
  if (!email || !otpCode || !otpToken) {
    return res.status(400).json({ error: 'Email, OTP code, and challenge token are required.' });
  }

  const check = verifyOtpChallenge({ otpToken, email, otpCode });
  if (!check.valid) {
    return res.status(401).json({ error: 'Invalid or expired OTP code.', code: check.error });
  }

  let supabaseAdmin;
  try {
    supabaseAdmin = createSupabaseAdmin();
  } catch {
    return res.status(500).json({ error: 'Server authentication service is not configured.' });
  }

  try {
    const profile = await supabaseAdmin.upsertProfile({
      email: check.email,
      fullName,
      sponsorEmail,
      sponsorCode,
    });

    setUserSessionCookie(res, {
      userId: profile.id,
      email: profile.email,
    });

    return res.status(200).json({
      success: true,
      user: {
        id: profile.id,
        email: profile.email,
        full_name: profile.full_name,
        wallet_balance: Number(profile.wallet_balance || 0),
        referral_code: profile.referral_code,
      },
    });
  } catch (err) {
    console.error('[auth/verify-otp] Profile error:', err?.message);
    return res.status(500).json({ error: 'Failed to finalize secure session.' });
  }
}
