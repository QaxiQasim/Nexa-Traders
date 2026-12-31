import { assertSameOriginRequest, createOtpChallenge, getAllowedCorsOrigin } from './_lib/auth.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, private');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  const allowedOrigin = getAllowedCorsOrigin(req);
  if (allowedOrigin) {
    res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'OPTIONS,POST');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const originCheck = assertSameOriginRequest(req);
  if (!originCheck.allowed) {
    return res.status(403).json({ error: 'Forbidden request origin.', code: 'FORBIDDEN_ORIGIN' });
  }

  try {
    let body = req.body;
    if (typeof body === 'string') {
      try { body = JSON.parse(body); } catch (e) {}
    }
    
    const { email, otpCode, name, purpose } = body || {};
    if (!email || !otpCode) {
      return res.status(400).json({ error: 'Email and OTP code are required.' });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const cleanName = String(name || cleanEmail.split('@')[0]);
    const formattedName = cleanName.charAt(0).toUpperCase() + cleanName.slice(1);
    const isPasswordReset = String(purpose || '').trim().toLowerCase() === 'reset_password';
    const tokenPurpose = isPasswordReset ? 'reset_password' : 'auth';
    
    // Strictly require server-side RESEND_API_KEY environment variable (never hardcoded)
    const RESEND_API_KEY = (process.env.RESEND_API_KEY || '').trim();
    if (!RESEND_API_KEY) {
      console.error('[send-otp] RESEND_API_KEY is not configured on the server.');
      return res.status(503).json({ error: 'Email delivery service is temporarily unavailable.' });
    }

    const emailHeading = isPasswordReset ? 'Password Reset Verification Code' : 'Your Login Verification Code';
    const emailSubtitle = isPasswordReset ? 'PASSWORD RECOVERY VERIFICATION' : 'SECURITY 2FA AUTHENTICATION';
    const emailBodyCopy = isPasswordReset
      ? 'Use the 6-digit One-Time Password (OTP) below to verify your identity and create a new password for your Nexa Traders account:'
      : 'Use the 6-digit One-Time Password (OTP) below to complete your login to Nexa Traders:';
    const emailFooterNote = isPasswordReset
      ? 'If you did not request a password reset, you can safely ignore this email and keep your account secure.'
      : 'If you did not request this login attempt, please secure your account immediately.';
    const emailSubject = isPasswordReset
      ? `🔑 ${otpCode} is your Nexa Traders Password Reset OTP`
      : `🔒 ${otpCode} is your Nexa Traders Login OTP`;

    const htmlContent = `
      <div style="background-color: #060708; color: #ffffff; font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; padding: 40px 20px; text-align: center;">
        <div style="max-width: 500px; margin: 0 auto; background: #0c0f0d; border: 1px solid rgba(232, 185, 73, 0.35); border-radius: 20px; padding: 36px 28px; box-shadow: 0 10px 40px rgba(0, 0, 0, 0.8);">
          
          <div style="margin-bottom: 20px;">
            <span style="font-size: 24px; font-weight: 900; letter-spacing: 1px; color: #e8b949; text-transform: uppercase;">NEXA TRADERS</span>
            <div style="font-size: 11px; color: #888888; text-transform: uppercase; letter-spacing: 2px; margin-top: 6px; font-family: monospace;">${emailSubtitle}</div>
          </div>

          <div style="height: 1px; background: linear-gradient(90deg, transparent, rgba(232, 185, 73, 0.4), transparent); margin: 24px 0;"></div>

          <h2 style="font-size: 20px; font-weight: 800; color: #ffffff; margin-bottom: 12px; letter-spacing: -0.3px;">${emailHeading}</h2>
          
          <p style="font-size: 13px; color: #b0b0b0; line-height: 1.6; margin-bottom: 28px;">
            Hello <strong style="color: #ffffff;">${formattedName}</strong>,<br/>
            ${emailBodyCopy}
          </p>

          <div style="background: rgba(232, 185, 73, 0.08); border: 2px dashed #e8b949; border-radius: 14px; padding: 20px 24px; margin: 0 auto 28px auto; max-width: 320px;">
            <span style="font-family: 'Courier New', Courier, monospace; font-size: 36px; font-weight: 900; letter-spacing: 12px; color: #e8b949; display: block; padding-left: 12px;">${otpCode}</span>
          </div>

          <div style="background: rgba(255, 255, 255, 0.03); border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 12px; padding: 14px; margin-bottom: 28px;">
            <p style="font-size: 12px; color: #999999; margin: 0; line-height: 1.5;">
              ⏱️ Valid for <strong style="color: #e8b949;">5 minutes</strong> &nbsp;|&nbsp; 🔒 Keep this code private
            </p>
          </div>

          <div style="border-top: 1px solid rgba(255, 255, 255, 0.08); padding-top: 20px; font-size: 11px; color: #666666; line-height: 1.5;">
            ${emailFooterNote}<br/>
            &copy; ${new Date().getFullYear()} Nexa Traders. All rights reserved.
          </div>

        </div>
      </div>
    `;

    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${RESEND_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: 'Nexa Traders Security <noreply@nexatraders.io>',
        to: [cleanEmail],
        subject: emailSubject,
        html: htmlContent
      })
    });

    const data = await response.json();

    if (response.ok && data.id) {
      let otpToken = null;
      try {
        otpToken = createOtpChallenge({ email: cleanEmail, otpCode, purpose: tokenPurpose });
      } catch {
        otpToken = null;
      }
      return res.status(200).json({ success: true, id: data.id, otpToken });
    } else {
      console.error('Resend API Error:', data);
      return res.status(500).json({ error: data.message || 'Resend API error sending email.' });
    }
  } catch (err) {
    console.error('Serverless send-otp error:', err);
    return res.status(500).json({ error: 'Internal Server Error sending OTP.' });
  }
}
