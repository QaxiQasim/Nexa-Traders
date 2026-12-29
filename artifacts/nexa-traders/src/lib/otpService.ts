// Nexa Traders OTP Email & Server Session Service
// SECURITY: All email delivery and OTP verification execute strictly on the server (/api/send-otp, /api/auth/verify-otp).
// Zero API keys or secrets exist in client-side code.

export function generateOtpCode(): string {
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    const arr = new Uint32Array(1);
    window.crypto.getRandomValues(arr);
    return String(100000 + (arr[0] % 900000));
  }
  return Math.floor(100000 + Math.random() * 900000).toString();
}

export async function sendOtpEmail(email: string, otpCode: string, name: string = 'Trader'): Promise<boolean> {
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
      }),
    });

    if (apiRes.ok) {
      const apiData = await apiRes.json().catch(() => null);
      if (apiData?.success) {
        if (apiData.otpToken && typeof window !== 'undefined') {
          try {
            sessionStorage.setItem('nexa_otp_challenge', String(apiData.otpToken));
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

export async function establishServerOtpSession(params: {
  email: string;
  otpCode: string;
  fullName?: string;
  sponsorEmail?: string;
  sponsorCode?: string;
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
