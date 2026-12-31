// Nexa Traders OTP Email, Password Verification & Server Session Service
// SECURITY: All email delivery, scrypt password verification, OTP validation, and password resets
// execute strictly on the server (/api/send-otp, /api/auth/verify-otp).
// Zero API keys or secrets exist in client-side code.

export function generateOtpCode(): string {
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    const arr = new Uint32Array(1);
    window.crypto.getRandomValues(arr);
    return String(100000 + (arr[0] % 900000));
  }
  return Math.floor(100000 + Math.random() * 900000).toString();
}

export async function sendOtpEmail(
  email: string,
  otpCode: string,
  name: string = 'Trader',
  purpose: 'auth' | 'reset_password' = 'auth'
): Promise<boolean> {
  const cleanEmail = email.trim().toLowerCase();
  const cleanName = name || cleanEmail.split('@')[0];
  const formattedName = cleanName.charAt(0).toUpperCase() + cleanName.slice(1);

  try {
    const apiRes = await fetch('/api/send-otp', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: cleanEmail,
        otpCode,
        name: formattedName,
        purpose,
      }),
    });

    if (apiRes.ok) {
      const apiData = await apiRes.json().catch(() => null);
      if (apiData?.success) {
        if (apiData.otpToken && typeof window !== 'undefined') {
          try {
            const key = purpose === 'reset_password' ? 'nexa_reset_otp_challenge' : 'nexa_otp_challenge';
            sessionStorage.setItem(key, String(apiData.otpToken));
          } catch {}
        }
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

export async function verifyLoginCredentials(
  email: string,
  password: string
): Promise<{ ok: boolean; full_name?: string; code?: string; error?: string }> {
  try {
    const res = await fetch('/api/auth/verify-otp', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'check_login',
        email: email.trim().toLowerCase(),
        password,
      }),
    });
    const data = await res.json().catch(() => null);
    if (res.ok && data?.ok) {
      return { ok: true, full_name: data.full_name };
    }
    return {
      ok: false,
      code: data?.code,
      error: data?.error || `Authentication failed (HTTP ${res.status}).`,
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error verifying login credentials.' };
  }
}

export async function verifyResetPasswordOtp(
  email: string,
  otpCode: string
): Promise<{ ok: boolean; resetToken?: string; error?: string }> {
  try {
    const otpToken = typeof window !== 'undefined' ? sessionStorage.getItem('nexa_reset_otp_challenge') : null;
    if (!otpToken) {
      return { ok: false, error: 'Missing password reset OTP challenge. Please request a new code.' };
    }
    const res = await fetch('/api/auth/verify-otp', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'verify_reset_otp',
        email: email.trim().toLowerCase(),
        otpCode: otpCode.trim(),
        otpToken,
      }),
    });
    const data = await res.json().catch(() => null);
    if (res.ok && data?.ok && data?.resetToken) {
      try {
        sessionStorage.removeItem('nexa_reset_otp_challenge');
      } catch {}
      return { ok: true, resetToken: String(data.resetToken) };
    }
    return { ok: false, error: data?.error || 'Invalid or expired OTP code.' };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error verifying reset OTP.' };
  }
}

export async function completePasswordReset(
  email: string,
  resetToken: string,
  newPassword: string
): Promise<{ ok: boolean; message?: string; error?: string }> {
  try {
    const res = await fetch('/api/auth/verify-otp', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'reset_password',
        email: email.trim().toLowerCase(),
        resetToken,
        newPassword,
      }),
    });
    const data = await res.json().catch(() => null);
    if (res.ok && data?.ok) {
      return { ok: true, message: data.message };
    }
    return { ok: false, error: data?.error || 'Failed to update password.' };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error updating password.' };
  }
}

export async function establishServerOtpSession(params: {
  email: string;
  otpCode: string;
  fullName?: string;
  sponsorEmail?: string;
  sponsorCode?: string;
  password?: string;
}): Promise<{ ok: boolean; user?: any; error?: string }> {
  try {
    const otpToken = typeof window !== 'undefined' ? sessionStorage.getItem('nexa_otp_challenge') : null;
    if (!otpToken) {
      return { ok: false, error: 'Missing server OTP challenge token.' };
    }
    const res = await fetch('/api/auth/verify-otp', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: params.email.trim().toLowerCase(),
        otpCode: params.otpCode.trim(),
        otpToken,
        fullName: params.fullName,
        sponsorEmail: params.sponsorEmail,
        sponsorCode: params.sponsorCode,
        password: params.password,
      }),
    });
    const resData = await res.json().catch(() => null);
    if (res.ok) {
      try {
        sessionStorage.removeItem('nexa_otp_challenge');
      } catch {}
      return { ok: true, user: resData?.user || null };
    }
    return { ok: false, error: resData?.error || `HTTP ${res.status}` };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error establishing secure session' };
  }
}
