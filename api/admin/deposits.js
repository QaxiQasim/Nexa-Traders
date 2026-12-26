// GET & POST /api/admin/deposits
// Secure server-side Admin Deposit Management & Manual Review endpoint.
// - Requires verified admin session cookie
// - GET: returns all OxaPay deposits + aggregate financial metrics
// - POST action='review': marks a deposit reviewed with admin notes
// - POST action='recheck': queries OxaPay GET /v1/payment/{track_id} and confirms Paid deposits atomically

import { assertSameOriginRequest, authenticateAdminRequest } from '../_lib/auth.js';
import { createSupabaseAdmin } from '../_lib/supabaseAdmin.js';
import {
  extractConfirmedPaymentDetails,
  fetchOxaPayPaymentInfo,
  getOxaPayConfig,
} from '../_lib/oxapay.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method === 'OPTIONS') return res.status(200).end();

  const auth = authenticateAdminRequest(req);
  if (!auth.authenticated) {
    return res.status(401).json({ error: 'Admin authentication required.', code: 'ADMIN_AUTH_REQUIRED' });
  }

  let supabaseAdmin;
  try {
    supabaseAdmin = createSupabaseAdmin();
  } catch {
    return res.status(500).json({ error: 'Database service not configured.' });
  }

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
}
