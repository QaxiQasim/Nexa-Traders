// Vercel Serverless Cron & Admin Trigger: Automated Daily ROI Distribution (04:00 AM UTC)
// Executes atomically & idempotently via Postgres run_scheduled_daily_roi() -> distribute_daily_roi_atomic().
// Primary schedule: Native Supabase pg_cron ('nexa-daily-roi-0400-utc', '0 4 * * *').
// Secondary backup: Vercel Cron ('0 4 * * *' in vercel.json) calling this endpoint.
// Operates completely independently of user logins, website visits, or open browser tabs.

import crypto from 'crypto';
import { assertSameOriginRequest, authenticateAdminRequest } from './_lib/auth.js';
import { createSupabaseAdmin } from './_lib/supabaseAdmin.js';

function getTodayUtcDate() {
  return new Date().toISOString().substring(0, 10);
}

function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function isAuthorizedCronOrAdmin(req) {
  const cronSecret = (process.env.CRON_SECRET || '').trim();
  const authHeader = String(req.headers?.authorization || req.headers?.Authorization || '');
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  // 1. Bearer CRON_SECRET (sent automatically by Vercel Cron when CRON_SECRET is configured)
  if (cronSecret && bearerToken && timingSafeEqualStr(bearerToken, cronSecret)) {
    return { authorized: true, source: 'vercel_cron' };
  }

  // 2. Vercel Cron infrastructure header (when CRON_SECRET is not separately set)
  const vercelCronHeader = req.headers?.['x-vercel-cron'] || req.headers?.['X-Vercel-Cron'];
  if (vercelCronHeader && !cronSecret) {
    return { authorized: true, source: 'vercel_cron' };
  }

  // 3. Authenticated Admin session cookie (manual batch run from Admin ROI Monitor)
  const adminAuth = authenticateAdminRequest(req);
  if (adminAuth.authenticated) {
    return { authorized: true, source: 'admin_manual', adminEmail: adminAuth.admin.email };
  }

  return { authorized: false };
}

export function createDistributeDailyRoiHandler(deps = {}) {
  const maxAttempts = Number(deps.maxAttempts || 3);
  const retryDelayMs = deps.retryDelayMs !== undefined ? Number(deps.retryDelayMs) : 400;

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

    // Controlled retry loop (100% safe because Postgres distribute_daily_roi_atomic is idempotent per package + UTC date)
    let lastError = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const result = await supabaseAdmin.distributeDailyRoiAtomic({
          targetDate,
          triggerSource,
          executionSource: authCheck.source,
        });

        if (result && result.ok === true) {
          return res.status(200).json({
            success: true,
            dateUtc: result.dateUtc || targetDate,
            scheduledWindow: '04:00 AM UTC',
            executionSource: result.executionSource || authCheck.source,
            attemptCount: attempt,
            executedAtUtc: result.executedAtUtc || new Date().toISOString(),
            activePackagesChecked: Number(result.activePackagesChecked || 0),
            creditedCount: Number(result.creditedCount || 0),
            skippedCount: Number(result.skippedCount || 0),
            totalCreditedUsd: Number(result.totalCreditedUsd || 0),
            details: Array.isArray(result.details) ? result.details : [],
          });
        }

        lastError = new Error(result?.error || 'Daily ROI distribution RPC returned unsuccessful result.');
      } catch (err) {
        lastError = err;
        console.error(`[distribute-daily-roi] Attempt ${attempt}/${maxAttempts} failed:`, err?.message || 'UNKNOWN');
      }

      if (attempt < maxAttempts && retryDelayMs > 0) {
        await new Promise((r) => setTimeout(r, retryDelayMs * attempt));
      }
    }

    return res.status(503).json({
      success: false,
      error: 'Daily ROI distribution failed after retries; safe to retry without duplicate payouts.',
      attempts: maxAttempts,
      reason: String(lastError?.message || 'TRANSIENT_FAILURE').slice(0, 200),
    });
  };
}

export default createDistributeDailyRoiHandler();
