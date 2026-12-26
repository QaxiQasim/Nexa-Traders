// POST /api/auth/logout — Clears the HttpOnly server session cookie.
import { clearUserSessionCookie } from '../_lib/auth.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(200).end();
  clearUserSessionCookie(res);
  return res.status(200).json({ success: true });
}
