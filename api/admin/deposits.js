// GET & POST /api/admin/deposits AND /api/admin/data (rewritten via vercel.json)
// Secure server-side Admin Management endpoint (consolidated to stay within Vercel Hobby 12-function limit).
// - Strictly requires verified HttpOnly admin session cookie (`nexa_admin_session`)
// - Enforces OWASP Origin / Sec-Fetch-Site CSRF protection on all POST mutations
// - scope='admin_data': full admin dashboard data bundle, User 360, atomic withdrawal/KYC/manual ROI actions
// - default scope: OxaPay deposits overview, manual review, and payment verification recheck

import { assertSameOriginRequest, authenticateAdminRequest } from '../_lib/auth.js';
import { createSupabaseAdmin } from '../_lib/supabaseAdmin.js';
import {
  extractConfirmedPaymentDetails,
  fetchOxaPayPaymentInfo,
  getOxaPayConfig,
} from '../_lib/oxapay.js';

export function createAdminDepositsHandler(deps = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (req.method === 'OPTIONS') return res.status(200).end();

    const auth = deps.authenticateAdmin ? deps.authenticateAdmin(req) : authenticateAdminRequest(req);
    if (!auth.authenticated) {
      return res.status(401).json({ error: 'Admin authentication required.', code: 'ADMIN_AUTH_REQUIRED' });
    }

    let supabaseAdmin;
    try {
      supabaseAdmin = deps.supabaseAdmin || createSupabaseAdmin();
    } catch {
      return res.status(500).json({ error: 'Database service not configured.' });
    }

    const isAdminDataScope =
      String(req.query?.scope || '').trim().toLowerCase() === 'admin_data' ||
      String(req.url || '').includes('/api/admin/data');

    // === ADMIN DATA SCOPE (/api/admin/data) ===
    if (isAdminDataScope) {
      if (req.method === 'GET') {
        const action = String(req.query?.action || 'bundle').trim().toLowerCase();
        try {
          if (action === 'bundle') {
            const bundle = await supabaseAdmin.adminGetDashboardBundle();
            return res.status(200).json({
              ok: true,
              users: Array.isArray(bundle?.users) ? bundle.users : [],
              transactions: Array.isArray(bundle?.transactions) ? bundle.transactions : [],
              packages: Array.isArray(bundle?.packages) ? bundle.packages : [],
              kyc: Array.isArray(bundle?.kyc) ? bundle.kyc : [],
              audit_logs: Array.isArray(bundle?.audit_logs) ? bundle.audit_logs : [],
            });
          }

          if (action === 'user360') {
            const email = String(req.query?.email || '').trim().toLowerCase();
            if (!email) {
              return res.status(400).json({ ok: false, error: 'email query parameter is required.' });
            }
            const data = await supabaseAdmin.adminGetUser360(email);
            return res.status(200).json({ ok: true, ...data });
          }

          return res.status(400).json({ ok: false, error: 'Unsupported admin data action.' });
        } catch (err) {
          console.error(`[admin/data] GET ${action} error:`, err?.message);
          return res.status(500).json({ ok: false, error: 'Failed to load administrative records.' });
        }
      }

      if (req.method === 'POST') {
        const originCheck = assertSameOriginRequest(req);
        if (!originCheck.allowed) {
          return res.status(403).json({ ok: false, error: 'Forbidden request origin.', code: 'FORBIDDEN_ORIGIN' });
        }

        let body = req.body;
        if (typeof body === 'string') {
          try { body = JSON.parse(body); } catch { body = {}; }
        }
        body = body && typeof body === 'object' ? body : {};
        const action = String(body.action || '').trim().toLowerCase();

        try {
          if (action === 'update_withdrawal') {
            const result = await supabaseAdmin.adminUpdateWithdrawal({
              txId: body.txId,
              status: body.status,
              userEmail: body.userEmail,
              amount: body.amount,
              adminEmail: auth.admin.email,
            });
            if (!result?.ok) {
              return res.status(400).json({ ok: false, error: result?.error || 'Failed to update withdrawal status.' });
            }
            return res.status(200).json(result);
          }

          if (action === 'update_kyc') {
            const result = await supabaseAdmin.adminUpdateKyc({
              kycId: body.kycId,
              status: body.status,
              userEmail: body.userEmail,
              rejectionReason: body.rejectionReason,
              adminEmail: auth.admin.email,
            });
            if (!result?.ok) {
              return res.status(400).json({ ok: false, error: result?.error || 'Failed to update KYC status.' });
            }
            return res.status(200).json(result);
          }

          if (action === 'manual_roi_credit') {
            const result = await supabaseAdmin.adminManualRoiCredit({
              pkgId: body.pkgId,
              customAmount: body.customAmount,
              targetDate: body.targetDate,
              customNote: body.customNote,
              adminEmail: auth.admin.email,
            });
            if (!result?.ok && !result?.success) {
              return res.status(400).json({ ok: false, success: false, message: result?.message || 'Failed to credit ROI.' });
            }
            return res.status(200).json(result);
          }

          if (action === 'log_audit') {
            const result = await supabaseAdmin.adminLogAudit({
              adminEmail: auth.admin.email,
              action: String(body.auditAction || 'ADMIN_ACTION'),
              targetUser: body.targetUser || null,
              details: body.details || null,
            });
            return res.status(200).json({ ok: Boolean(result?.ok !== false) });
          }

          return res.status(400).json({ ok: false, error: 'Unsupported admin mutation action.' });
        } catch (err) {
          console.error(`[admin/data] POST ${action} error:`, err?.message);
          return res.status(500).json({ ok: false, error: 'Failed to execute administrative action.' });
        }
      }

      return res.status(405).json({ ok: false, error: 'Method not allowed.' });
    }

    // === OXAPAY DEPOSITS SCOPE (/api/admin/deposits) ===
    if (req.method === 'GET') {
      try {
        const deposits = await supabaseAdmin.listAllDepositsForAdmin();

        const summary = {
          totalCount: deposits.length,
          totalGrossAmount: 0,
          pendingCount: 0,
          pendingAmount: 0,
          confirmedCount: 0,
          confirmedGrossAmount: 0,
          expiredCount: 0,
          failedCount: 0,
          underpaidCount: 0,
          totalGatewayFees: 0,
          totalNetCredited: 0,
        };

        for (const d of deposits) {
          const amt = Number(d.amount || 0);
          const fee = Number(d.gateway_fee || 0);
          const net = Number(d.net_amount || 0);
          const st = String(d.status || '').toLowerCase();

          summary.totalGrossAmount += amt;
          if (st === 'pending' || st === 'paying') {
            summary.pendingCount += 1;
            summary.pendingAmount += amt;
          } else if (st === 'confirmed') {
            summary.confirmedCount += 1;
            summary.confirmedGrossAmount += amt;
            summary.totalGatewayFees += fee;
            summary.totalNetCredited += net;
          } else if (st === 'expired') {
            summary.expiredCount += 1;
          } else if (st === 'underpaid') {
            summary.underpaidCount += 1;
            summary.failedCount += 1;
          } else if (st === 'failed') {
            summary.failedCount += 1;
          }
        }

        return res.status(200).json({
          success: true,
          summary: {
            ...summary,
            totalGrossAmount: Number(summary.totalGrossAmount.toFixed(2)),
            pendingAmount: Number(summary.pendingAmount.toFixed(2)),
            confirmedGrossAmount: Number(summary.confirmedGrossAmount.toFixed(2)),
            totalGatewayFees: Number(summary.totalGatewayFees.toFixed(4)),
            totalNetCredited: Number(summary.totalNetCredited.toFixed(2)),
          },
          deposits,
        });
      } catch (err) {
        console.error('[admin/deposits] GET error:', err?.message);
        return res.status(500).json({ error: 'Failed to load deposits.' });
      }
    }

    if (req.method === 'POST') {
      const originCheck = assertSameOriginRequest(req);
      if (!originCheck.allowed) {
        return res.status(403).json({ error: 'Forbidden request origin.', code: 'FORBIDDEN_ORIGIN' });
      }

      let body = req.body;
      if (typeof body === 'string') {
        try { body = JSON.parse(body); } catch { body = {}; }
      }
      const { action, depositId, orderId, reviewed, note } = body || {};

      if (action === 'review') {
        if (!depositId) {
          return res.status(400).json({ error: 'depositId is required.' });
        }
        try {
          const updated = await supabaseAdmin.updateDepositAdminReview(depositId, {
            reviewed: reviewed !== false,
            note: note || '',
            adminEmail: auth.admin.email,
          });
          return res.status(200).json({ success: true, deposit: updated });
        } catch (err) {
          console.error('[admin/deposits] review error:', err?.message);
          return res.status(500).json({ error: 'Failed to update manual review.' });
        }
      }

      if (action === 'recheck') {
        if (!orderId) {
          return res.status(400).json({ error: 'orderId is required.' });
        }
        const oxaConfig = getOxaPayConfig();
        if (!oxaConfig.merchantApiKey) {
          return res.status(503).json({ error: 'Payment gateway is not configured.' });
        }
        try {
          const deposit = await supabaseAdmin.getDepositByOrderId(orderId);
          if (!deposit) return res.status(404).json({ error: 'Deposit not found.' });
          if (!deposit.oxapay_track_id) {
            return res.status(400).json({ error: 'Deposit has no OxaPay track_id to verify.' });
          }
          if (deposit.status === 'confirmed') {
            return res.status(200).json({ success: true, status: 'confirmed', message: 'Deposit is already confirmed.' });
          }

          const confirmedData = await fetchOxaPayPaymentInfo({
            trackId: deposit.oxapay_track_id,
            merchantApiKey: oxaConfig.merchantApiKey,
          });
          const oxaStatus = String(confirmedData.status || '').toLowerCase();

          if (oxaStatus === 'paid') {
            const details = extractConfirmedPaymentDetails(confirmedData);
            const rpcResult = await supabaseAdmin.confirmDepositAtomicRpc({
              orderId: deposit.order_id,
              trackId: String(confirmedData.track_id || deposit.oxapay_track_id),
              txHash: details.txHash,
              network: details.network,
              paidCurrency: details.paidCurrency,
              grossAmount: details.grossAmount,
              gatewayFee: details.gatewayFee,
              netAmount: details.netAmount,
              webhookPayload: { manualRecheckBy: auth.admin.email, confirmed: confirmedData },
            });
            return res.status(200).json({
              success: Boolean(rpcResult?.ok),
              status: rpcResult?.ok ? 'confirmed' : deposit.status,
              result: rpcResult,
            });
          }

          if (oxaStatus === 'expired' || oxaStatus === 'failed' || oxaStatus === 'underpaid') {
            await supabaseAdmin.updateDepositByOrderId(deposit.order_id, {
              status: oxaStatus,
              failure_reason: `ADMIN_RECHECK_OXAPAY_${oxaStatus.toUpperCase()}`,
              webhook_payload: confirmedData,
            });
          }

          return res.status(200).json({
            success: true,
            oxapayStatus: confirmedData.status,
            message: `OxaPay reports status: ${confirmedData.status}`,
          });
        } catch (err) {
          console.error('[admin/deposits] recheck error:', err?.message);
          return res.status(502).json({ error: 'Failed to verify payment with OxaPay.' });
        }
      }

      return res.status(400).json({ error: 'Unsupported action.' });
    }

    return res.status(405).json({ error: 'Method not allowed.' });
  };
}

export default createAdminDepositsHandler();
