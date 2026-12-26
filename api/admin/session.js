// POST /api/admin/session — Server-side Admin login & HttpOnly session cookie issuance.
// DELETE /api/admin/session — Clears Admin session cookie.

import {
  assertSameOriginRequest,
  clearAdminSessionCookie,
  setAdminSessionCookie,
  verifyAdminCredentials,
} from '../_lib/auth.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, private');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method === 'OPTIONS') return res.status(200).end();

  if (req.method === 'DELETE') {
    clearAdminSessionCookie(res);
    return res.status(200).json({ success: true });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  const originCheck = assertSameOriginRequest(req);
  if (!originCheck.allowed) {
    return res.status(403).json({ error: 'Forbidden request origin.', code: 'FORBIDDEN_ORIGIN' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = {}; }
  }

  const { email, password } = body || {};
  if (!verifyAdminCredentials(email, password)) {
    return res.status(401).json({ error: 'Invalid administrator credentials.' });
  }

  try {
    setAdminSessionCookie(res, { email });
  } catch {
    return res.status(500).json({ error: 'Admin session secret is not configured.' });
  }

  return res.status(200).json({
    success: true,
    email: String(email).trim().toLowerCase(),
  });
}
