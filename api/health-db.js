// Vercel Serverless Function: Secure External Supabase Database Health Check
// Protected by server-side HEALTH_CHECK_SECRET (or CRON_SECRET).
// Never exposes Supabase service role credentials to the frontend.
// Read-only health check — never generates fake users, deposits, transactions, or trades.

import crypto from 'crypto';

const DEFAULT_SUPABASE_URL = 'https://lgveupchdsgzoyumrofj.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY = 'sb_publishable_hLwz5RxhL_olEQNyc2zRCg_vVFSg4EN';
const DB_TIMEOUT_MS = 8000;

function timingSafeMatch(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string') return false;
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

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return res.status(405).json({
      status: 'error',
      error: 'Method not allowed. Use GET or HEAD.',
    });
  }

  // 1. Enforce server-side secret authentication (fail closed if unconfigured)
  const expectedSecret = (process.env.HEALTH_CHECK_SECRET || process.env.CRON_SECRET || '').trim();
  if (!expectedSecret) {
    console.error('[health-db] Misconfiguration: HEALTH_CHECK_SECRET (or CRON_SECRET) is not set in server environment.');
    return res.status(500).json({
      status: 'error',
      error: 'Health check secret is not configured on the server.',
    });
  }

  const providedSecret = extractProvidedSecret(req);
  if (!providedSecret || !timingSafeMatch(providedSecret, expectedSecret)) {
    return res.status(401).json({
      status: 'unauthorized',
      error: 'Invalid or missing health check authorization secret.',
    });
  }

  // 2. Check live Supabase database connectivity
  const supabaseUrl = (process.env.SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/+$/, '');
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const anonKey = (process.env.SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY).trim();

  const useServiceRole = Boolean(serviceRoleKey);
  const apiKey = useServiceRole ? serviceRoleKey : anonKey;

  // Prefer the dedicated private database_health_check table when SUPABASE_SERVICE_ROLE_KEY is set.
  // Otherwise fall back to a strictly read-only 1-row ping on public.profiles so availability is still verified.
  const targetEndpoint = useServiceRole
    ? `${supabaseUrl}/rest/v1/database_health_check?select=id,last_checked_at,status&id=eq.1`
    : `${supabaseUrl}/rest/v1/profiles?select=id&limit=1`;

  const startedAt = Date.now();
  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => controller.abort(), DB_TIMEOUT_MS);

  try {
    const dbRes = await fetch(targetEndpoint, {
      method: 'GET',
      headers: {
        apikey: apiKey,
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });

    const latencyMs = Date.now() - startedAt;

    if (!dbRes.ok) {
      const errorText = await dbRes.text().catch(() => '');
      console.error('[health-db] Supabase connectivity check failed', {
        httpStatus: dbRes.status,
        latencyMs,
        mode: useServiceRole ? 'service_role_health_table' : 'anon_read_only_ping',
        errorSnippet: errorText.slice(0, 300),
        timestampUtc: new Date().toISOString(),
      });

      return res.status(503).json({
        status: 'unavailable',
        database: 'unreachable',
        httpStatus: dbRes.status,
        latencyMs,
        checkedAtUtc: new Date().toISOString(),
        mode: useServiceRole ? 'service_role_health_table' : 'anon_read_only_ping',
        hint:
          useServiceRole && dbRes.status === 404
            ? 'Table public.database_health_check was not found. Execute supabase_health_check_migration.sql in Supabase SQL Editor.'
            : 'Supabase database check failed. Inspect server logs and Supabase project status.',
      });
    }

    const rows = await dbRes.json().catch(() => null);
    const healthRecord = useServiceRole && Array.isArray(rows) && rows.length > 0 ? rows[0] : null;

    if (useServiceRole && !healthRecord) {
      console.error('[health-db] database_health_check row id=1 missing', {
        latencyMs,
        timestampUtc: new Date().toISOString(),
      });
      return res.status(503).json({
        status: 'degraded',
        database: 'missing_health_row',
        latencyMs,
        checkedAtUtc: new Date().toISOString(),
        hint: 'Row id=1 is missing in public.database_health_check. Run Step 2 of supabase_health_check_migration.sql.',
      });
    }

    if (req.method === 'HEAD') {
      return res.status(200).end();
    }

    return res.status(200).json({
      status: 'ok',
      database: 'connected',
      latencyMs,
      checkedAtUtc: new Date().toISOString(),
      mode: useServiceRole ? 'service_role_health_table' : 'anon_read_only_ping',
      ...(healthRecord
        ? {
            healthCheck: {
              id: healthRecord.id,
              lastCheckedAt: healthRecord.last_checked_at,
              status: healthRecord.status,
            },
          }
        : {
            notice:
              'Configure SUPABASE_SERVICE_ROLE_KEY in Vercel Environment Variables to query the restricted public.database_health_check table directly.',
          }),
    });
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const isTimeout = err?.name === 'AbortError';

    console.error('[health-db] Database connection exception', {
      reason: isTimeout ? 'TIMEOUT' : err?.message || 'UNKNOWN_ERROR',
      latencyMs,
      timestampUtc: new Date().toISOString(),
    });

    return res.status(503).json({
      status: 'unavailable',
      database: isTimeout ? 'timeout' : 'connection_error',
      latencyMs,
      checkedAtUtc: new Date().toISOString(),
    });
  } finally {
    clearTimeout(timeoutHandle);
  }
}
