// Vercel Serverless Function: Secure Read-Only Supabase Database Health Check
// Protected by server-side HEALTH_CHECK_SECRET (or CRON_SECRET).
// Executes a lightweight, strictly read-only database probe via server RPC (zero writes to user tables,
// never creates fake users, deposits, transactions, or modifies wallet balances).
// Returns HTTP 200 when healthy and HTTP 503 when database is unavailable.

import crypto from 'crypto';
import { createSupabaseAdmin } from './_lib/supabaseAdmin.js';

function timingSafeMatch(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string' || !provided || !expected) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function extractProvidedSecret(req) {
  const authHeader = req.headers?.authorization || req.headers?.Authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const customHeader = req.headers?.['x-health-secret'] || req.headers?.['X-Health-Secret'];
  if (typeof customHeader === 'string') {
    return customHeader.trim();
  }
  return '';
}

export function createHealthDbHandler(deps = {}) {
  const maxAttempts = Number(deps.maxAttempts || 2);
  const retryDelayMs = deps.retryDelayMs !== undefined ? Number(deps.retryDelayMs) : 300;

  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return res.status(405).json({
        status: 'error',
        error: 'Method not allowed. Use GET or HEAD.',
      });
    }

    // 1. Enforce server-side secret authentication (fail closed if unconfigured)
    const expectedSecret = (
      deps.expectedSecret !== undefined
        ? deps.expectedSecret
        : (process.env.HEALTH_CHECK_SECRET || process.env.CRON_SECRET || '')
    ).trim();

    if (!expectedSecret) {
      console.error('[health-db] Misconfiguration: HEALTH_CHECK_SECRET / CRON_SECRET is not set on server.');
      return res.status(500).json({
        status: 'error',
        error: 'Health check authorization is not configured on the server.',
      });
    }

    const providedSecret = extractProvidedSecret(req);
    if (!providedSecret || !timingSafeMatch(providedSecret, expectedSecret)) {
      return res.status(401).json({
        status: 'unauthorized',
        error: 'Invalid or missing health check authorization secret.',
      });
    }

    let supabaseAdmin;
    try {
      supabaseAdmin = deps.supabaseAdmin || createSupabaseAdmin();
    } catch {
      console.error('[health-db] Server database client is not configured.');
      return res.status(503).json({
        status: 'unavailable',
        database: 'misconfigured',
        checkedAtUtc: new Date().toISOString(),
      });
    }

    // 2. Execute lightweight read-only connectivity check with controlled retry
    const startedAt = Date.now();
    let lastError = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const snapshot = await supabaseAdmin.getDbHealthReadonly();
        const latencyMs = Date.now() - startedAt;

        if (snapshot && snapshot.ok === true && Number(snapshot.probe) === 1) {
          if (req.method === 'HEAD') {
            return res.status(200).end();
          }

          return res.status(200).json({
            status: 'ok',
            database: 'connected',
            readOnly: true,
            latencyMs,
            attemptCount: attempt,
            checkedAtUtc: new Date().toISOString(),
            healthCheck: snapshot.healthCheck || null,
            cronJobs: Array.isArray(snapshot.cronJobs) ? snapshot.cronJobs : [],
            recentLogs: Array.isArray(snapshot.recentLogs) ? snapshot.recentLogs : [],
          });
        }

        lastError = new Error('Unexpected health probe response.');
      } catch (err) {
        lastError = err;
        console.error(`[health-db] Connectivity attempt ${attempt}/${maxAttempts} failed:`, {
          reason: err?.message || 'UNKNOWN_ERROR',
          timestampUtc: new Date().toISOString(),
        });
      }

      if (attempt < maxAttempts && retryDelayMs > 0) {
        await new Promise((r) => setTimeout(r, retryDelayMs * attempt));
      }
    }

    const latencyMs = Date.now() - startedAt;
    return res.status(503).json({
      status: 'unavailable',
      database: 'unreachable',
      latencyMs,
      attempts: maxAttempts,
      checkedAtUtc: new Date().toISOString(),
      error: String(lastError?.message || 'DATABASE_UNAVAILABLE').slice(0, 200),
    });
  };
}

export default createHealthDbHandler();
