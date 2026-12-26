// GET /api/deposits/history
// Returns the authenticated user's own OxaPay deposit records and authoritative server wallet balance.

import { authenticateUserRequest } from '../_lib/auth.js';
import { createSupabaseAdmin } from '../_lib/supabaseAdmin.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed.' });

  let supabaseAdmin;
  try {
    supabaseAdmin = createSupabaseAdmin();
  } catch {
    return res.status(500).json({ error: 'Database service not configured.' });
  }

  const auth = await authenticateUserRequest(req, supabaseAdmin);
  if (!auth.authenticated || !auth.user?.id) {
    return res.status(401).json({ error: 'Authentication required.', code: 'AUTH_REQUIRED' });
  }

  try {
    const deposits = await supabaseAdmin.listDepositsForUser(auth.user.id);
    return res.status(200).json({
      success: true,
      wallet_balance: auth.user.wallet_balance,
      deposits,
    });
  } catch (err) {
    console.error('[deposits/history] Error:', err?.message);
    return res.status(500).json({ error: 'Failed to load deposit history.' });
  }
}
