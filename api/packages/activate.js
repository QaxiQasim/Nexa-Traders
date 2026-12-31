// POST /api/packages/activate
// Atomic Server-Side Package Activation & Instant Direct Referral Income Endpoint
// - Validates same-origin CSRF headers and authenticates the user strictly on the server
// - Enforces canonical package pricing, daily ROI, total ROI cap, and contract duration
// - Executes single ACID Postgres transaction (activate_package_atomic):
//   1) Verifies & deducts wallet balance atomically (for WALLET payment)
//   2) Activates the package in public.purchased_packages
//   3) Records PACKAGE_PURCHASE transaction with exact UTC timestamp
//   4) Resolves direct sponsor and instantly credits tiered direct referral income (7% for <$1,000, 10% for >=$1,000) to sponsor wallet + transaction history

import crypto from 'crypto';
import { assertSameOriginRequest, authenticateUserRequest } from '../_lib/auth.js';
import { createSupabaseAdmin } from '../_lib/supabaseAdmin.js';

// Canonical Investment Plans (6 Tiers — 30% Monthly Rate, 6-Month Duration, Unlimited Active Slots)
export const CANONICAL_PLANS = {
  spark: {
    name: 'Spark',
    min: 100,
    max: 100,
    dailyRoiFixed: 1.00,
    monthlyRatePct: 30,
    totalCapPct: 175, // 75% Total ROI -> $175 Total Return
    durationDays: 180,
  },
  boost: {
    name: 'Boost',
    min: 300,
    max: 300,
    dailyRoiFixed: 3.00,
    monthlyRatePct: 30,
    totalCapPct: 180, // 80% Total ROI -> $540 Total Return
    durationDays: 180,
  },
  pulse: {
    name: 'Pulse',
    min: 500,
    max: 500,
    dailyRoiFixed: 5.10,
    monthlyRatePct: 30,
    totalCapPct: 185, // 85% Total ROI -> $925 Total Return
    durationDays: 180,
  },
  rise: {
    name: 'Rise',
    min: 1000,
    max: 1000,
    dailyRoiFixed: 10.50,
    monthlyRatePct: 30,
    totalCapPct: 190, // 90% Total ROI -> $1,900 Total Return
    durationDays: 180,
  },
  titan: {
    name: 'Titan',
    min: 5000,
    max: 5000,
    dailyRoiFixed: 54.10,
    monthlyRatePct: 30,
    totalCapPct: 195, // 95% Total ROI -> $9,750 Total Return
    durationDays: 180,
  },
  supreme: {
    name: 'Supreme',
    min: 10000,
    max: 100000,
    dailyRoiRate: 0.01111, // $111.10/day per $10,000
    monthlyRatePct: 30,
    totalCapPct: 200, // 100% Total ROI -> $20,000 Total Return
    durationDays: 180,
  },
};

export function getDirectReferralRate(amount) {
  const num = Number(amount);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return num < 1000 ? 0.07 : 0.10;
}

export function resolveCanonicalPlan(planName, rawAmount, promoCode) {
  const key = String(planName || '').trim().toLowerCase();
  const plan = CANONICAL_PLANS[key];
  if (!plan) {
    return { valid: false, error: 'Unsupported investment package selected.' };
  }

  const parsedAmount = rawAmount !== undefined && rawAmount !== null && rawAmount !== ''
    ? Math.round(Number(rawAmount) * 100) / 100
    : plan.min;

  if (!Number.isFinite(parsedAmount) || parsedAmount < plan.min || parsedAmount > plan.max) {
    return {
      valid: false,
      error: `${plan.name} plan requires an amount between $${plan.min.toLocaleString()} and $${plan.max.toLocaleString()} USDT.`,
    };
  }

  const normalizedPromo = String(promoCode || '').trim().toUpperCase();
  const promoApplied = normalizedPromo === 'CRYPTOEXPODUBAI' ? 'CRYPTOEXPODUBAI' : null;
  const effectiveCapPct = plan.totalCapPct + (promoApplied ? 5 : 0);
  const totalRoiCap = Math.round(parsedAmount * (effectiveCapPct / 100) * 100) / 100;
  const dailyRoi = plan.dailyRoiFixed
    ? plan.dailyRoiFixed
    : Math.round(parsedAmount * plan.dailyRoiRate * 100) / 100;

  return {
    valid: true,
    planName: plan.name,
    amount: parsedAmount,
    dailyRoi,
    totalRoiCap,
    durationDays: plan.durationDays,
    promoCode: promoApplied,
  };
}

export function createPackageActivateHandler(deps = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') {
      return res.status(405).json({ ok: false, error: 'Method not allowed. Use POST.' });
    }

    const originCheck = assertSameOriginRequest(req);
    if (!originCheck.allowed) {
      return res.status(403).json({ ok: false, error: 'Forbidden request origin.', code: 'FORBIDDEN_ORIGIN' });
    }

    let supabaseAdmin;
    try {
      supabaseAdmin = deps.supabaseAdmin || createSupabaseAdmin();
    } catch {
      return res.status(500).json({ ok: false, error: 'Database service is not configured on the server.' });
    }

    const authResult = deps.authenticateUser
      ? await deps.authenticateUser(req, supabaseAdmin)
      : await authenticateUserRequest(req, supabaseAdmin);

    if (!authResult.authenticated || !authResult.user?.email) {
      return res.status(401).json({
        ok: false,
        error: 'Your secure server session is required to activate a package. Please sign in once with OTP.',
        code: 'AUTH_REQUIRED',
      });
    }

    let body = req.body;
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body);
      } catch {
        return res.status(400).json({ ok: false, error: 'Invalid JSON request body.' });
      }
    }
    body = body && typeof body === 'object' ? body : {};

    const planTerms = resolveCanonicalPlan(body.planName, body.amount, body.promoCode);
    if (!planTerms.valid) {
      return res.status(400).json({ ok: false, error: planTerms.error, code: 'INVALID_PLAN' });
    }

    const paymentMethod = String(body.paymentMethod || 'WALLET').trim().toUpperCase() === 'USDT_BEP20'
      ? 'USDT_BEP20'
      : 'WALLET';

    const txHash = paymentMethod === 'USDT_BEP20' && body.txHash
      ? String(body.txHash).trim().toLowerCase()
      : null;

    if (paymentMethod === 'USDT_BEP20' && (!txHash || !txHash.startsWith('0x') || txHash.length !== 66)) {
      return res.status(400).json({ ok: false, error: 'A valid verified 66-character BEP20 TxHash is required.' });
    }

    const packageId = (typeof body.packageId === 'string' && /^PKG-[A-Z0-9-]{4,32}$/.test(body.packageId.trim()))
      ? body.packageId.trim()
      : `PKG-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

    try {
      const rpcResult = await supabaseAdmin.activatePackageAtomic({
        userEmail: authResult.user.email,
        packageId,
        packageName: planTerms.planName,
        amount: planTerms.amount,
        dailyRoi: planTerms.dailyRoi,
        totalRoiCap: planTerms.totalRoiCap,
        durationDays: planTerms.durationDays,
        paymentMethod,
        promoCode: planTerms.promoCode,
        txHash,
        fallbackSponsorEmail: body.sponsorEmail || null,
        fallbackSponsorCode: body.sponsorCode || null,
      });

      if (!rpcResult || rpcResult.ok !== true) {
        if (rpcResult?.error === 'INSUFFICIENT_BALANCE') {
          return res.status(400).json({
            ok: false,
            code: 'INSUFFICIENT_BALANCE',
            error: `Insufficient wallet balance. Available: $${Number(rpcResult.available_balance || 0).toFixed(2)} USDT, Required: $${planTerms.amount.toFixed(2)} USDT.`,
            available_balance: Number(rpcResult.available_balance || 0),
          });
        }
        return res.status(400).json({
          ok: false,
          code: rpcResult?.error || 'ACTIVATION_FAILED',
          error: 'Unable to activate package. Please refresh your wallet balance and try again.',
        });
      }

      return res.status(200).json({
        ok: true,
        idempotent: Boolean(rpcResult.idempotent),
        package: rpcResult.package,
        wallet_balance: Number(rpcResult.wallet_balance ?? authResult.user.wallet_balance),
        purchase_tx_id: rpcResult.purchase_tx_id || null,
        referral_credited: Boolean(rpcResult.referral_credited),
        referral_bonus_amount: Number(rpcResult.referral_bonus_amount || 0),
        referral_raw_amount: Number(rpcResult.referral_raw_amount || 0),
        referral_lapsed_amount: Number(rpcResult.referral_lapsed_amount || 0),
        sponsor_email: rpcResult.sponsor_email || null,
        daily_roi_schedule: '04:00 AM UTC',
      });
    } catch (err) {
      console.error('[packages/activate] Atomic activation error:', err?.message);
      return res.status(500).json({
        ok: false,
        error: 'Server error while activating package. Your wallet balance was not modified.',
      });
    }
  };
}

export default createPackageActivateHandler();
