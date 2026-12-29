// GET & POST /api/user/data (also handles rewritten POST /api/claim-txhash)
// Secure server-side gateway for authenticated User Dashboard operations & minimal pre-login checks.
//
// Security Guarantees:
// - NEVER trusts client-supplied user_id, email, or wallet_balance for authenticated operations.
// - Enforces HttpOnly signed session cookie (`nexa_session`) via authenticateUserRequest().
// - Prevents cross-user data access (user can only view own records or verified 3-level downline packages).
// - Prevents unauthorized modifications to wallet_balance, ROI, referrals, packages, deposits, or KYC status.
// - Enforces OWASP Origin / Sec-Fetch-Site CSRF validation on all state-changing POST operations.

import { assertSameOriginRequest, authenticateUserRequest } from '../_lib/auth.js';
import { createSupabaseAdmin } from '../_lib/supabaseAdmin.js';

const globalClaimedSet = new Set();

export function createUserDataHandler(deps = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (req.method === 'OPTIONS') return res.status(200).end();

    let supabaseAdmin;
    try {
      supabaseAdmin = deps.supabaseAdmin || createSupabaseAdmin();
    } catch {
      return res.status(500).json({ ok: false, error: 'Database service is not configured on the server.' });
    }

    const queryAction = String(req.query?.action || '').trim().toLowerCase();
    const isClaimTxHashPath =
      queryAction === 'claim_txhash' || String(req.url || '').includes('claim-txhash');

    // === GET HANDLERS ===
    if (req.method === 'GET') {
      // 1. Minimal Public Pre-Login Actions (zero balances, zero bulk PII)
      if (queryAction === 'check_account') {
        const email = String(req.query?.email || '').trim().toLowerCase();
        if (!email || !email.includes('@')) {
          return res.status(200).json({ ok: true, exists: false, full_name: null });
        }
        try {
          const info = await supabaseAdmin.publicCheckAccountExists(email);
          return res.status(200).json({
            ok: true,
            exists: Boolean(info?.exists),
            full_name: info?.full_name || null,
          });
        } catch (err) {
          console.error('[user/data] check_account error:', err?.message);
          return res.status(500).json({ ok: false, error: 'Failed to verify account status.' });
        }
      }

      if (queryAction === 'lookup_referral') {
        const code = String(req.query?.code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
        if (!code || code.length < 4) {
          return res.status(200).json({ ok: true, sponsor: null });
        }
        try {
          const sponsor = await supabaseAdmin.publicLookupReferralCode(code);
          return res.status(200).json({ ok: true, sponsor: sponsor || null });
        } catch (err) {
          console.error('[user/data] lookup_referral error:', err?.message);
          return res.status(500).json({ ok: false, error: 'Failed to lookup referral code.' });
        }
      }

      // 2. Authenticated User Data Reads (strictly bound to signed server session!)
      const auth = deps.authenticateUser
        ? await deps.authenticateUser(req, supabaseAdmin)
        : await authenticateUserRequest(req, supabaseAdmin);

      if (!auth.authenticated) {
        return res.status(401).json({
          ok: false,
          error: 'Authentication required. Please sign in to access your account data.',
          code: 'AUTH_REQUIRED',
        });
      }

      const authEmail = auth.user.email;

      try {
        if (queryAction === 'profile') {
          const profile = await supabaseAdmin.getProfileByEmail(authEmail);
          return res.status(200).json({ ok: true, profile: profile || null });
        }

        if (queryAction === 'packages') {
          const memberEmail = String(req.query?.member_email || '').trim().toLowerCase();
          const result = await supabaseAdmin.userGetPackages(authEmail, memberEmail || null);
          if (result && result.ok === false && result.error === 'FORBIDDEN_CROSS_USER_ACCESS') {
            return res.status(403).json({
              ok: false,
              error: 'Access denied. You may only view packages belonging to your account or your referral downline.',
              code: 'FORBIDDEN_CROSS_USER_ACCESS',
            });
          }
          return res.status(200).json({
            ok: true,
            packages: Array.isArray(result?.data) ? result.data : [],
          });
        }

        if (queryAction === 'transactions') {
          const transactions = await supabaseAdmin.userGetTransactions(authEmail);
          return res.status(200).json({ ok: true, transactions });
        }

        if (queryAction === 'kyc') {
          const kyc = await supabaseAdmin.userGetKyc(authEmail);
          return res.status(200).json({ ok: true, kyc });
        }

        if (queryAction === 'referrals') {
          const referrals = await supabaseAdmin.userGetReferrals(authEmail);
          return res.status(200).json({ ok: true, ...referrals });
        }

        if (queryAction === 'check_txhash') {
          const txHash = String(req.query?.txHash || '').trim().toLowerCase();
          if (!txHash || !txHash.startsWith('0x') || txHash.length !== 66) {
            return res.status(200).json({ ok: true, used: false });
          }
          const used = globalClaimedSet.has(txHash) || (await supabaseAdmin.checkTxHashClaimed(txHash));
          return res.status(200).json({ ok: true, used });
        }

        return res.status(400).json({ ok: false, error: 'Unsupported action.' });
      } catch (err) {
        console.error(`[user/data] GET ${queryAction} error:`, err?.message);
        return res.status(500).json({ ok: false, error: 'Failed to load account data.' });
      }
    }

    // === POST HANDLERS (Authenticated + CSRF protected) ===
    if (req.method === 'POST') {
      const originCheck = assertSameOriginRequest(req);
      if (!originCheck.allowed) {
        return res.status(403).json({ ok: false, error: 'Forbidden request origin.', code: 'FORBIDDEN_ORIGIN' });
      }

      const auth = deps.authenticateUser
        ? await deps.authenticateUser(req, supabaseAdmin)
        : await authenticateUserRequest(req, supabaseAdmin);

      if (!auth.authenticated) {
        return res.status(401).json({
          ok: false,
          error: 'Authentication required. Please sign in to continue.',
          code: 'AUTH_REQUIRED',
        });
      }

      let body = req.body;
      if (typeof body === 'string') {
        try { body = JSON.parse(body); } catch { body = {}; }
      }
      body = body && typeof body === 'object' ? body : {};

      const action = isClaimTxHashPath
        ? 'claim_txhash'
        : String(body.action || queryAction || '').trim().toLowerCase();

      const authEmail = auth.user.email;

      try {
        if (action === 'update_profile') {
          // Only full_name and avatar_url are ever accepted; wallet_balance, kyc_status, sponsor are IGNORED.
          const avatarUrl = typeof body.avatarUrl === 'string' ? body.avatarUrl : null;
          if (avatarUrl && avatarUrl.length > 7_000_000) {
            return res.status(400).json({ ok: false, error: 'Avatar image exceeds maximum allowed size.' });
          }
          const updated = await supabaseAdmin.userUpdateProfileSafe(authEmail, {
            fullName: typeof body.fullName === 'string' ? body.fullName : null,
            avatarUrl,
          });
          return res.status(200).json({ ok: true, profile: updated });
        }

        if (action === 'upsert_kyc') {
          const docNumber = String(body.idNumber || body.documentNumber || '').trim();
          const docType = String(body.idType || body.documentType || 'PASSPORT').trim().toUpperCase();
          const docUrl = typeof body.documentImage === 'string' ? body.documentImage : (typeof body.documentUrl === 'string' ? body.documentUrl : null);
          if (!docNumber) {
            return res.status(400).json({ ok: false, error: 'Document serial / identification number is required.' });
          }
          if (docUrl && docUrl.length > 14_000_000) {
            return res.status(400).json({ ok: false, error: 'KYC document image exceeds maximum allowed size.' });
          }
          const result = await supabaseAdmin.userUpsertKyc(authEmail, {
            fullName: typeof body.fullName === 'string' ? body.fullName : null,
            country: typeof body.country === 'string' ? body.country : null,
            documentType: docType,
            documentNumber: docNumber,
            documentUrl: docUrl,
          });
          return res.status(200).json({ ok: Boolean(result?.ok !== false), status: 'PENDING' });
        }

        if (action === 'request_withdrawal') {
          const amount = Number(body.amount);
          const walletAddress = String(body.walletAddress || body.wallet_address || '').trim();
          if (!Number.isFinite(amount) || amount < 15) {
            return res.status(400).json({ ok: false, error: 'Minimum withdrawal amount is $15.00 USDT (BEP20).' });
          }
          if (walletAddress.length < 10 || walletAddress.length > 128) {
            return res.status(400).json({ ok: false, error: 'Please enter a valid BEP20 (BNB Smart Chain) wallet address.' });
          }
          const result = await supabaseAdmin.userRequestWithdrawal(authEmail, {
            amount,
            walletAddress,
          });
          if (!result || result.ok !== true) {
            return res.status(400).json({
              ok: false,
              error: result?.error || 'Could not process withdrawal request.',
            });
          }
          return res.status(200).json({
            ok: true,
            wallet_balance: Number(result.wallet_balance),
            transaction: result.transaction,
          });
        }

        if (action === 'claim_txhash') {
          const cleanHash = String(body.txHash || '').trim().toLowerCase();
          if (!cleanHash || !cleanHash.startsWith('0x') || cleanHash.length !== 66) {
            return res.status(400).json({ claimed: true, error: 'Invalid BEP20 TxHash format.' });
          }
          if (globalClaimedSet.has(cleanHash)) {
            return res.status(200).json({
              claimed: true,
              error: `TxHash (${cleanHash.substring(0, 10)}...) has ALREADY been claimed on this platform. Duplicate claims are strictly prohibited.`,
            });
          }
          const usedInDb = await supabaseAdmin.checkTxHashClaimed(cleanHash);
          if (usedInDb) {
            globalClaimedSet.add(cleanHash);
            return res.status(200).json({
              claimed: true,
              error: 'TxHash has ALREADY been claimed on this platform. Replay usage is strictly blocked.',
            });
          }
          globalClaimedSet.add(cleanHash);
          return res.status(200).json({ claimed: false, message: 'TxHash is clean and unclaimed.' });
        }

        return res.status(400).json({ ok: false, error: 'Unsupported action.' });
      } catch (err) {
        console.error(`[user/data] POST ${action} error:`, err?.message);
        return res.status(500).json({ ok: false, error: 'Failed to process account request.' });
      }
    }

    return res.status(405).json({ ok: false, error: 'Method not allowed.' });
  };
}

export default createUserDataHandler();
