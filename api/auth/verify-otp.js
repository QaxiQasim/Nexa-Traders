// POST /api/auth/verify-otp
// Consolidated secure server-side Authentication & Password Recovery endpoint
// (keeps Vercel Hobby function count <= 12):
// - action='logout' / DELETE: clears HttpOnly user session cookie
// - action='check_login': validates account exists & verifies scrypt password_hash before sending Login OTP
// - action='verify_reset_otp': verifies reset_password Email OTP and issues short-lived signed resetToken
// - action='reset_password': validates resetToken, hashes new password with scrypt, updates profiles.password_hash
// - default (login/register OTP verification): verifies auth OTP, creates/resolves profile (saving password_hash), issues HttpOnly nexa_session cookie

import {
  assertSameOriginRequest,
  clearUserSessionCookie,
  createPasswordResetToken,
  hashPassword,
  setUserSessionCookie,
  verifyOtpChallenge,
  verifyPasswordHash,
  verifyPasswordResetToken,
} from '../_lib/auth.js';
import { createSupabaseAdmin } from '../_lib/supabaseAdmin.js';

export function createVerifyOtpHandler(deps = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (req.method === 'OPTIONS') return res.status(200).end();

    // Support /api/auth/logout (rewritten via vercel.json)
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
    body = body && typeof body === 'object' ? body : {};

    const action = String(body.action || req.query?.action || 'verify_otp').trim().toLowerCase();

    let supabaseAdmin;
    try {
      supabaseAdmin = deps.supabaseAdmin || createSupabaseAdmin();
    } catch {
      return res.status(500).json({ error: 'Server authentication service is not configured.' });
    }

    // === 1. CHECK LOGIN CREDENTIALS (before sending Login OTP) ===
    if (action === 'check_login') {
      const cleanEmail = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      if (!cleanEmail || !cleanEmail.includes('@')) {
        return res.status(400).json({ ok: false, error: 'Please enter a valid email address.', code: 'INVALID_EMAIL' });
      }
      if (password.length < 6) {
        return res.status(400).json({ ok: false, error: 'Password must be at least 6 characters.', code: 'INVALID_PASSWORD' });
      }

      try {
        const creds = await supabaseAdmin.authGetCredentialsByEmail(cleanEmail);
        if (!creds) {
          return res.status(404).json({
            ok: false,
            error: `Invalid Login: No account exists with email "${cleanEmail}". Please Sign Up first to create your account.`,
            code: 'ACCOUNT_NOT_FOUND',
          });
        }

        // If user already has a stored scrypt password_hash, verify it strictly!
        if (creds.password_hash) {
          const matched = verifyPasswordHash(password, creds.password_hash);
          if (!matched) {
            return res.status(401).json({
              ok: false,
              error: 'Incorrect password. Please check your password or click "Forgot Password?" to reset it via Email OTP.',
              code: 'INVALID_PASSWORD',
            });
          }
        }

        return res.status(200).json({
          ok: true,
          full_name: creds.full_name || cleanEmail.split('@')[0],
          legacy_password_migration: !creds.password_hash,
        });
      } catch (err) {
        console.error('[auth/verify-otp] check_login error:', err?.message);
        return res.status(500).json({ ok: false, error: 'Failed to verify login credentials.' });
      }
    }

    // === 2. VERIFY PASSWORD RESET OTP (Step 2 of Forgot Password) ===
    if (action === 'verify_reset_otp') {
      const { email, otpCode, otpToken } = body;
      if (!email || !otpCode || !otpToken) {
        return res.status(400).json({ ok: false, error: 'Email, OTP code, and challenge token are required.' });
      }

      const check = verifyOtpChallenge({
        otpToken,
        email,
        otpCode,
        expectedPurpose: 'reset_password',
      });
      if (!check.valid) {
        return res.status(401).json({
          ok: false,
          error: 'Invalid or expired OTP code. Please check your email or request a new code.',
          code: check.error,
        });
      }

      try {
        const creds = await supabaseAdmin.authGetCredentialsByEmail(check.email);
        if (!creds) {
          return res.status(404).json({ ok: false, error: 'No account found for this email address.', code: 'ACCOUNT_NOT_FOUND' });
        }

        const resetToken = createPasswordResetToken({ email: check.email });
        return res.status(200).json({
          ok: true,
          email: check.email,
          resetToken,
        });
      } catch (err) {
        console.error('[auth/verify-otp] verify_reset_otp error:', err?.message);
        return res.status(500).json({ ok: false, error: 'Failed to verify password reset code.' });
      }
    }

    // === 3. COMPLETE PASSWORD RESET (Step 3 of Forgot Password) ===
    if (action === 'reset_password') {
      const { email, resetToken, newPassword } = body;
      if (!email || !resetToken || !newPassword) {
        return res.status(400).json({ ok: false, error: 'Email, reset token, and new password are required.' });
      }

      const rawPassword = String(newPassword);
      if (rawPassword.length < 6 || rawPassword.length > 128) {
        return res.status(400).json({ ok: false, error: 'New password must be between 6 and 128 characters.' });
      }

      const tokenCheck = verifyPasswordResetToken({ resetToken, email });
      if (!tokenCheck.valid) {
        return res.status(401).json({
          ok: false,
          error: 'Password reset session expired. Please request a new OTP code.',
          code: tokenCheck.error,
        });
      }

      try {
        const newHash = hashPassword(rawPassword);
        const updateRes = await supabaseAdmin.authUpdatePasswordHash(tokenCheck.email, newHash);
        if (!updateRes || updateRes.ok !== true) {
          return res.status(400).json({ ok: false, error: 'Unable to update password for this account.' });
        }

        // Clear any existing session cookie so user signs in cleanly with the new password
        clearUserSessionCookie(res);
        return res.status(200).json({
          ok: true,
          message: 'Password updated successfully! You can now sign in with your new password.',
        });
      } catch (err) {
        console.error('[auth/verify-otp] reset_password error:', err?.message);
        return res.status(500).json({ ok: false, error: 'Failed to update password. Please try again.' });
      }
    }

    // === 4. DEFAULT: LOGIN / REGISTRATION OTP VERIFICATION ===
    const { email, otpCode, otpToken, fullName, sponsorEmail, sponsorCode, password } = body;
    if (!email || !otpCode || !otpToken) {
      return res.status(400).json({ error: 'Email, OTP code, and challenge token are required.' });
    }

    const check = verifyOtpChallenge({
      otpToken,
      email,
      otpCode,
      expectedPurpose: 'auth',
    });
    if (!check.valid) {
      return res.status(401).json({ error: 'Invalid or expired OTP code.', code: check.error });
    }

    try {
      let passwordHash = null;
      if (typeof password === 'string' && password.length >= 6 && password.length <= 128) {
        passwordHash = hashPassword(password);
      }

      const profile = await supabaseAdmin.upsertProfile({
        email: check.email,
        fullName,
        sponsorEmail,
        sponsorCode,
        passwordHash,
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
  };
}

export default createVerifyOtpHandler();
