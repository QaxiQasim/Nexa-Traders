// Vercel Serverless Cron & Admin Trigger: Automated Daily ROI Distribution (04:00 AM UTC)
// Runs atomically & idempotently via Postgres distribute_daily_roi_atomic().
// Also backed by native Supabase pg_cron ('nexa-daily-roi-0400-utc', '0 4 * * *') so
// daily rewards are credited reliably once per day at 04:00 AM UTC with zero duplicates.

import { assertSameOriginRequest, authenticateAdminRequest } from './_lib/auth.js';
import { createSupabaseAdmin } from './_lib/supabaseAdmin.js';

function getTodayUtcDate() {
  return new Date().toISOString().substring(0, 10);
}

function isAuthorizedCronOrAdmin(req) {
  // 1. Vercel Cron header (injected by Vercel infrastructure on scheduled runs)
  const vercelCronHeader = req.headers?.['x-vercel-cron'] || req.headers?.['X-Vercel-Cron'];
  if (vercelCronHeader) {
    return { authorized: true, source: 'vercel_cron' };
  }

  // 2. Bearer CRON_SECRET if configured
  const cronSecret = (process.env.CRON_SECRET || '').trim();
  const authHeader = String(req.headers?.authorization || req.headers?.Authorization || '');
  if (cronSecret && authHeader === `Bearer ${cronSecret}`) {
    return { authorized: true, source: 'cron_secret' };
  }

  // 3. Authenticated Admin session cookie (for manual batch trigger in Admin Dashboard)
  const adminAuth = authenticateAdminRequest(req);
  if (adminAuth.authenticated) {
    return { authorized: true, source: 'admin_manual', adminEmail: adminAuth.admin.email };
  }

  return { authorized: false };
}

export function createDistributeDailyRoiHandler(deps = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'GET' && req.method !== 'POST') {
      return res.status(405).json({ success: false, error: 'Method not allowed' });
    }

    if (req.method === 'POST') {
      const originCheck = assertSameOriginRequest(req);
      if (!originCheck.allowed) {
        return res.status(403).json({ success: false, error: 'Forbidden request origin.', code: 'FORBIDDEN_ORIGIN' });
      }
    }

    const authCheck = deps.authorize ? deps.authorize(req) : isAuthorizedCronOrAdmin(req);
    if (!authCheck.authorized) {
      return res.status(401).json({
        success: false,
        error: 'Unauthorized. Only scheduled 04:00 AM UTC cron or signed-in administrators may trigger Daily ROI distribution.',
        code: 'UNAUTHORIZED',
      });
    }

    let supabaseAdmin;
    try {
      supabaseAdmin = deps.supabaseAdmin || createSupabaseAdmin();
    } catch {
      return res.status(500).json({ success: false, error: 'Database service is not configured on the server.' });
    }

    try {
      let body = req.body;
      if (typeof body === 'string') {
        try { body = JSON.parse(body); } catch {}
      }

      const targetDate =
        body && typeof body.targetDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.targetDate)
          ? body.targetDate
          : req.query && typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
          ? req.query.date
          : getTodayUtcDate();

      const triggerSource =
        authCheck.source === 'admin_manual'
          ? 'Manual Admin Batch Daily ROI Reward (04:00 AM UTC Schedule)'
          : 'Automated Daily ROI Reward (04:00 AM UTC)';

      const result = await supabaseAdmin.distributeDailyRoiAtomic({
        targetDate,
        triggerSource,
      });

      if (!result || result.ok !== true) {
        return res.status(500).json({
          success: false,
          error: result?.error || 'Daily ROI distribution RPC failed.',
        });
      }

      return res.status(200).json({
        success: true,
        dateUtc: result.dateUtc || targetDate,
        scheduledWindow: '04:00 AM UTC',
        executedAtUtc: result.executedAtUtc || new Date().toISOString(),
        activePackagesChecked: Number(result.activePackagesChecked || 0),
        creditedCount: Number(result.creditedCount || 0),
        skippedCount: Number(result.skippedCount || 0),
        totalCreditedUsd: Number(result.totalCreditedUsd || 0),
        details: Array.isArray(result.details) ? result.details : [],
      });
    } catch (err) {
      console.error('[distribute-daily-roi] Error:', err?.message);
      return res.status(500).json({
        success: false,
        error: 'Internal error distributing daily ROI.',
      });
    }
  };
}

export default createDistributeDailyRoiHandler();
