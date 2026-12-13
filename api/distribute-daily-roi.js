// Vercel Serverless Cron & Admin Trigger: Automated Daily ROI Distribution (06:00 AM UTC)
const SUPABASE_URL = 'https://lgveupchdsgzoyumrofj.supabase.co';
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'sb_publishable_hLwz5RxhL_olEQNyc2zRCg_vVFSg4EN';

const headers = {
  apikey: SUPABASE_KEY,
  Authorization: `Bearer ${SUPABASE_KEY}`,
  'Content-Type': 'application/json',
  Prefer: 'return=representation',
};

function getTodayUtcDate() {
  return new Date().toISOString().substring(0, 10); // YYYY-MM-DD
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,POST');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Admin-Email');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  try {
    let body = req.body;
    if (typeof body === 'string') {
      try { body = JSON.parse(body); } catch {}
    }

    const targetDate = (body && typeof body.targetDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.targetDate))
      ? body.targetDate
      : (req.query && typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date))
      ? req.query.date
      : getTodayUtcDate();

    const triggerSource = req.method === 'POST' ? 'Manual Batch Run (06:00 UTC Schedule)' : 'Automated Daily ROI Payout (06:00 UTC)';
    const cutoffIso = `${targetDate}T06:00:00.000Z`;
    const cutoffMs = Date.parse(cutoffIso);

    // 1. Fetch all active purchased packages & existing ROI transactions for idempotency check
    const [pkgRes, txRes, profRes] = await Promise.all([
      fetch(`${SUPABASE_URL}/rest/v1/purchased_packages?select=*&status=eq.ACTIVE&limit=1000`, { headers }),
      fetch(`${SUPABASE_URL}/rest/v1/transactions?select=id,user_email,type,amount,description,created_at&or=(type.eq.DAILY_ROI,type.eq.ROI_PAYOUT)&limit=2000`, { headers }),
      fetch(`${SUPABASE_URL}/rest/v1/profiles?select=id,email,full_name,wallet_balance&limit=1000`, { headers }),
    ]);

    const activePackages = pkgRes.ok ? await pkgRes.json() : [];
    const existingRoiTxs = txRes.ok ? await txRes.json() : [];
    const profiles = profRes.ok ? await profRes.json() : [];

    if (!Array.isArray(activePackages)) {
      return res.status(500).json({ success: false, error: 'Failed to load active packages from Supabase' });
    }

    // Build profile lookup map (case-insensitive email)
    const profileMap = new Map();
    if (Array.isArray(profiles)) {
      for (const p of profiles) {
        if (p && p.email) {
          profileMap.set(p.email.toLowerCase().trim(), {
            ...p,
            wallet_balance: Number(p.wallet_balance || 0),
          });
        }
      }
    }

    // Helper: check if package already credited for targetDate (100% idempotent)
    const isAlreadyCredited = (pkgId, userEmail) => {
      const tag = `[ROI-DAY:${targetDate}|PKG:${pkgId}]`.toLowerCase();
      const pkgNeedle = pkgId.toLowerCase();
      const emailLower = userEmail.toLowerCase();

      return (Array.isArray(existingRoiTxs) ? existingRoiTxs : []).some((tx) => {
        const desc = (tx.description || '').toLowerCase();
        if (desc.includes(tag)) return true;
        const txEmail = (tx.user_email || '').toLowerCase().trim();
        const txDate = typeof tx.created_at === 'string' ? tx.created_at.substring(0, 10) : '';
        return txEmail === emailLower && txDate === targetDate && desc.includes(pkgNeedle);
      });
    };

    let creditedCount = 0;
    let skippedCount = 0;
    let totalCreditedUsd = 0;
    const details = [];

    for (const pkg of activePackages) {
      const pkgId = pkg.id;
      const userEmail = (pkg.user_email || '').toLowerCase().trim();
      if (!pkgId || !userEmail) {
        skippedCount++;
        continue;
      }

      // Skip packages created AFTER targetDate's 06:00 AM UTC window
      const createdAtMs = pkg.created_at ? Date.parse(pkg.created_at) : (pkg.purchase_date ? Date.parse(`${pkg.purchase_date}T00:00:00Z`) : 0);
      if (!isNaN(createdAtMs) && createdAtMs > cutoffMs) {
        skippedCount++;
        details.push({ pkgId, userEmail, status: 'SKIPPED_PURCHASED_AFTER_CUTOFF' });
        continue;
      }

      // Idempotency check
      if (isAlreadyCredited(pkgId, userEmail)) {
        skippedCount++;
        details.push({ pkgId, userEmail, status: 'ALREADY_CREDITED' });
        continue;
      }

      const dailyRoi = Number(pkg.daily_roi || 0);
      const earnedRoi = Number(pkg.earned_roi || 0);
      const totalCap = Number(pkg.total_roi_cap || (Number(pkg.amount || 0) * 1.85));
      const remainingCap = Math.max(0, Number((totalCap - earnedRoi).toFixed(2)));

      if (remainingCap <= 0 || dailyRoi <= 0) {
        if (remainingCap <= 0) {
          await fetch(`${SUPABASE_URL}/rest/v1/purchased_packages?id=eq.${encodeURIComponent(pkgId)}`, {
            method: 'PATCH',
            headers,
            body: JSON.stringify({ remaining_roi: 0, status: 'COMPLETED' }),
          });
        }
        skippedCount++;
        details.push({ pkgId, userEmail, status: 'CAP_REACHED' });
        continue;
      }

      const payout = Number(Math.min(dailyRoi, remainingCap).toFixed(2));
      const newEarned = Number((earnedRoi + payout).toFixed(2));
      const newRemaining = Math.max(0, Number((totalCap - newEarned).toFixed(2)));
      const newStatus = newRemaining <= 0 ? 'COMPLETED' : 'ACTIVE';

      // Step A: Update package progress (strict schema columns only)
      const pkgPatch = await fetch(`${SUPABASE_URL}/rest/v1/purchased_packages?id=eq.${encodeURIComponent(pkgId)}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
          earned_roi: newEarned,
          remaining_roi: newRemaining,
          status: newStatus,
        }),
      });

      if (!pkgPatch.ok) {
        skippedCount++;
        details.push({ pkgId, userEmail, status: 'PACKAGE_UPDATE_FAILED' });
        continue;
      }

      // Step B: Credit user wallet balance in profiles
      const prof = profileMap.get(userEmail);
      const oldBal = prof ? Number(prof.wallet_balance || 0) : 0;
      const newBal = Number((oldBal + payout).toFixed(2));
      if (prof) prof.wallet_balance = newBal;

      await fetch(`${SUPABASE_URL}/rest/v1/profiles?email=ilike.${encodeURIComponent(userEmail)}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ wallet_balance: newBal }),
      });

      // Step C: Insert official DAILY_ROI transaction record
      await fetch(`${SUPABASE_URL}/rest/v1/transactions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          user_email: userEmail,
          type: 'DAILY_ROI',
          amount: payout,
          status: 'COMPLETED',
          description: `${triggerSource} — ${pkg.package_name || 'Plan'} [${pkgId}] [ROI-DAY:${targetDate}|PKG:${pkgId}]`,
        }),
      });

      creditedCount++;
      totalCreditedUsd = Number((totalCreditedUsd + payout).toFixed(2));
      details.push({
        pkgId,
        userEmail,
        packageName: pkg.package_name,
        amountCredited: payout,
        updatedWallet: newBal,
        status: 'CREDITED',
      });
    }

    return res.status(200).json({
      success: true,
      dateUtc: targetDate,
      scheduledWindow: '06:00 AM UTC',
      executedAtUtc: new Date().toISOString(),
      activePackagesChecked: activePackages.length,
      creditedCount,
      skippedCount,
      totalCreditedUsd,
      details,
    });
  } catch (err) {
    console.error('distribute-daily-roi error:', err);
    return res.status(500).json({ success: false, error: err?.message || 'Internal error distributing daily ROI' });
  }
}
