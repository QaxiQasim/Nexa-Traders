// POST /api/oxapay/webhook
// Secure OxaPay v1 Invoice Webhook Handler
// - Disables automatic body parsing so raw request bytes are verified with HMAC-SHA512
// - Verifies HMAC header using OXAPAY_MERCHANT_API_KEY
// - Accepts invoice callbacks only
// - Ignores "Paying" for wallet crediting
// - Confirms "Paid" payments directly with OxaPay GET /v1/payment/{track_id} before crediting
// - Verifies order_id, track_id, amount, currency, and user ownership
// - Credits wallet atomically & exactly once via Supabase RPC confirm_oxapay_deposit
// - Returns HTTP 200 with "OK" after successful handling

import crypto from 'crypto';
import { createSupabaseAdmin } from '../_lib/supabaseAdmin.js';
import {
  extractConfirmedPaymentDetails,
  fetchOxaPayPaymentInfo,
  getOxaPayConfig,
  verifyOxaPayHmac,
} from '../_lib/oxapay.js';

export const config = {
  api: {
    bodyParser: false,
  },
};

export async function readRawBody(req) {
  if (Buffer.isBuffer(req.rawBody)) return req.rawBody;
  if (typeof req.rawBody === 'string') return Buffer.from(req.rawBody, 'utf8');
  if (Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === 'string') return Buffer.from(req.body, 'utf8');

  return await new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function sendOk(res) {
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  return res.status(200).send('OK');
}

export function createOxaPayWebhookHandler(deps = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (req.method !== 'POST') {
      return res.status(405).send('Method Not Allowed');
    }

    const oxaConfig = deps.getOxaPayConfig ? deps.getOxaPayConfig() : getOxaPayConfig();
    if (!oxaConfig.merchantApiKey) {
      console.error('[oxapay/webhook] OXAPAY_MERCHANT_API_KEY is not configured.');
      return res.status(500).send('Server misconfigured');
    }

    let supabaseAdmin;
    try {
      supabaseAdmin = deps.supabaseAdmin || createSupabaseAdmin();
    } catch {
      console.error('[oxapay/webhook] SUPABASE_SERVICE_ROLE_KEY is not configured.');
      return res.status(500).send('Database misconfigured');
    }

    // 1. Read exact raw request body BEFORE JSON parsing
    let rawBuffer;
    try {
      rawBuffer = await readRawBody(req);
    } catch (err) {
      console.error('[oxapay/webhook] Failed reading raw body:', err?.message);
      return res.status(400).send('Invalid body');
    }

    if (!rawBuffer || rawBuffer.length === 0) {
      return res.status(400).send('Empty body');
    }

    // 2. Verify OxaPay HMAC-SHA512 signature
    const hmacHeader = req.headers?.hmac || req.headers?.HMAC || req.headers?.['x-oxapay-hmac'] || '';
    const hmacValid = verifyOxaPayHmac(rawBuffer, hmacHeader, oxaConfig.merchantApiKey);

    let payload = null;
    try {
      payload = JSON.parse(rawBuffer.toString('utf8'));
    } catch {
      return res.status(400).send('Malformed JSON');
    }

    if (!payload || typeof payload !== 'object') {
      return res.status(400).send('Invalid payload');
    }

    const bodyDigest = crypto.createHash('sha256').update(rawBuffer).digest('hex').slice(0, 24);
    const trackId = payload.track_id !== undefined && payload.track_id !== null ? String(payload.track_id).trim() : '';
    const orderId = payload.order_id !== undefined && payload.order_id !== null ? String(payload.order_id).trim() : '';
    const eventType = String(payload.type || '').trim();
    const paymentStatus = String(payload.status || '').trim();
    const firstTxHash = Array.isArray(payload.txs) && payload.txs[0]?.tx_hash
      ? String(payload.txs[0].tx_hash).trim()
      : (payload.tx_hash ? String(payload.tx_hash).trim() : null);

    if (!hmacValid) {
      console.warn('[oxapay/webhook] Rejected invalid HMAC signature for order:', orderId || 'unknown');
      try {
        await supabaseAdmin.recordWebhookEvent({
          provider: 'oxapay',
          event_key: `invalid:${trackId || 'none'}:${bodyDigest}`,
          order_id: orderId || null,
          oxapay_track_id: trackId || null,
          tx_hash: firstTxHash,
          event_type: eventType || null,
          payment_status: paymentStatus || null,
          hmac_valid: false,
          processing_status: 'rejected_invalid_hmac',
          failure_reason: 'INVALID_HMAC_SIGNATURE',
          payload,
        });
      } catch {}
      return res.status(401).send('Invalid HMAC signature');
    }

    // 3. Accept invoice callbacks ONLY (never process payouts or other event types)
    if (eventType.toLowerCase() !== 'invoice') {
      try {
        await supabaseAdmin.recordWebhookEvent({
          provider: 'oxapay',
          event_key: `non_invoice:${eventType}:${trackId || 'none'}:${bodyDigest}`,
          order_id: orderId || null,
          oxapay_track_id: trackId || null,
          tx_hash: firstTxHash,
          event_type: eventType || null,
          payment_status: paymentStatus || null,
          hmac_valid: true,
          processing_status: 'ignored_non_invoice',
          payload,
        });
      } catch {}
      return sendOk(res);
    }

    // 4. Record webhook event idempotently
    const eventKey = `oxapay:${trackId || 'none'}:${paymentStatus.toLowerCase()}:${firstTxHash || 'notx'}:${bodyDigest}`;
    let eventRecord;
    try {
      eventRecord = await supabaseAdmin.recordWebhookEvent({
        provider: 'oxapay',
        event_key: eventKey,
        order_id: orderId || null,
        oxapay_track_id: trackId || null,
        tx_hash: firstTxHash,
        event_type: eventType,
        payment_status: paymentStatus,
        hmac_valid: true,
        processing_status: 'received',
        payload,
      });
    } catch (dbErr) {
      console.error('[oxapay/webhook] Failed recording webhook event:', dbErr?.message);
      return res.status(500).send('Database error');
    }

    if (eventRecord.duplicate) {
      return sendOk(res);
    }

    // 5. Find local deposit record by order_id (fallback to track_id)
    let deposit = null;
    try {
      if (orderId) {
        deposit = await supabaseAdmin.getDepositByOrderId(orderId);
      }
      if (!deposit && trackId) {
        deposit = await supabaseAdmin.getDepositByTrackId(trackId);
      }
    } catch (dbErr) {
      console.error('[oxapay/webhook] Deposit lookup failed:', dbErr?.message);
      return res.status(500).send('Database error');
    }

    if (!deposit) {
      await supabaseAdmin.updateWebhookEvent(eventKey, {
        processing_status: 'ignored_unknown_order',
        failure_reason: 'DEPOSIT_ORDER_NOT_FOUND',
      });
      return sendOk(res);
    }

    // Verify order_id & track_id match the stored deposit record
    if (orderId && deposit.order_id !== orderId) {
      await supabaseAdmin.updateWebhookEvent(eventKey, {
        processing_status: 'rejected_order_mismatch',
        failure_reason: 'ORDER_ID_MISMATCH',
      });
      return sendOk(res);
    }
    if (deposit.oxapay_track_id && trackId && String(deposit.oxapay_track_id) !== trackId) {
      await supabaseAdmin.updateWebhookEvent(eventKey, {
        processing_status: 'rejected_track_mismatch',
        failure_reason: 'TRACK_ID_MISMATCH',
      });
      return sendOk(res);
    }

    const normalizedStatus = paymentStatus.toLowerCase();

    // 6. Handle non-final & failed statuses (NEVER credit wallet!)
    if (['paying', 'confirming', 'waiting', 'new'].includes(normalizedStatus)) {
      if (deposit.status === 'pending') {
        try {
          await supabaseAdmin.updateDepositByOrderId(deposit.order_id, {
            status: 'paying',
            tx_hash: firstTxHash || deposit.tx_hash || null,
            network: payload.network || deposit.network || null,
            paid_currency: payload.pay_currency || deposit.paid_currency || null,
            webhook_payload: payload,
          });
        } catch {}
      }
      await supabaseAdmin.updateWebhookEvent(eventKey, {
        processing_status: 'ignored_paying_status',
      });
      return sendOk(res);
    }

    if (normalizedStatus === 'expired') {
      if (deposit.status !== 'confirmed') {
        await supabaseAdmin.updateDepositByOrderId(deposit.order_id, {
          status: 'expired',
          failure_reason: 'INVOICE_EXPIRED',
          webhook_payload: payload,
        });
      }
      await supabaseAdmin.updateWebhookEvent(eventKey, {
        processing_status: 'marked_expired',
      });
      return sendOk(res);
    }

    if (normalizedStatus === 'underpaid') {
      if (deposit.status !== 'confirmed') {
        await supabaseAdmin.updateDepositByOrderId(deposit.order_id, {
          status: 'underpaid',
          tx_hash: firstTxHash || deposit.tx_hash || null,
          network: payload.network || deposit.network || null,
          paid_currency: payload.pay_currency || deposit.paid_currency || null,
          failure_reason: `UNDERPAID: invoice received less than expected $${deposit.amount} ${deposit.currency}`,
          webhook_payload: payload,
        });
      }
      await supabaseAdmin.updateWebhookEvent(eventKey, {
        processing_status: 'marked_underpaid',
        failure_reason: 'UNDERPAID',
      });
      return sendOk(res);
    }

    if (['failed', 'canceled', 'cancelled', 'refunded', 'refunding'].includes(normalizedStatus)) {
      if (deposit.status !== 'confirmed') {
        await supabaseAdmin.updateDepositByOrderId(deposit.order_id, {
          status: 'failed',
          failure_reason: `OXAPAY_STATUS_${paymentStatus.toUpperCase()}`,
          webhook_payload: payload,
        });
      }
      await supabaseAdmin.updateWebhookEvent(eventKey, {
        processing_status: 'marked_failed',
        failure_reason: `OXAPAY_STATUS_${paymentStatus.toUpperCase()}`,
      });
      return sendOk(res);
    }

    // Only proceed to wallet credit when status is strictly "Paid"
    if (normalizedStatus !== 'paid') {
      await supabaseAdmin.updateWebhookEvent(eventKey, {
        processing_status: 'ignored_unhandled_status',
      });
      return sendOk(res);
    }

    // If deposit is already confirmed, return 200 OK idempotently without re-crediting
    if (deposit.status === 'confirmed') {
      await supabaseAdmin.updateWebhookEvent(eventKey, {
        processing_status: 'already_confirmed_idempotent',
      });
      return sendOk(res);
    }

    // 7. Independently confirm payment directly with OxaPay before crediting!
    const effectiveTrackId = trackId || deposit.oxapay_track_id;
    let confirmedData;
    try {
      const fetchPaymentFn = deps.fetchOxaPayPaymentInfo || fetchOxaPayPaymentInfo;
      confirmedData = await fetchPaymentFn({
        trackId: effectiveTrackId,
        merchantApiKey: oxaConfig.merchantApiKey,
        fetchImpl: deps.fetchImpl,
      });
    } catch (oxaErr) {
      const reason = String(oxaErr?.message || 'OXAPAY_CONFIRMATION_FAILED').slice(0, 240);
      console.error('[oxapay/webhook] OxaPay verification inquiry failed:', reason);
      await supabaseAdmin.updateWebhookEvent(eventKey, {
        processing_status: 'retry_oxapay_confirm_failed',
        failure_reason: reason,
      });
      // Return 503 so OxaPay retries cleanly
      return res.status(503).send('Gateway confirmation temporarily unavailable');
    }

    // 8. Strictly validate confirmed OxaPay response fields against local DB deposit
    const confirmedType = String(confirmedData.type || 'invoice').toLowerCase();
    const confirmedStatus = String(confirmedData.status || '').toLowerCase();
    const confirmedOrderId = String(confirmedData.order_id || '').trim();
    const confirmedTrackId = String(confirmedData.track_id || '').trim();
    const confirmedCurrency = String(confirmedData.currency || '').trim().toUpperCase();
    const confirmedAmount = Number(confirmedData.amount || 0);
    const expectedAmount = Number(deposit.amount || 0);

    if (confirmedType !== 'invoice' || confirmedStatus !== 'paid') {
      const reason = `CONFIRMATION_STATUS_MISMATCH:${confirmedData.status || 'unknown'}`;
      await supabaseAdmin.updateWebhookEvent(eventKey, {
        processing_status: 'rejected_not_paid_on_confirm',
        failure_reason: reason,
      });
      if (confirmedStatus === 'underpaid') {
        await supabaseAdmin.updateDepositByOrderId(deposit.order_id, {
          status: 'underpaid',
          failure_reason: reason,
          webhook_payload: confirmedData,
        });
      }
      return sendOk(res);
    }

    if (confirmedOrderId !== deposit.order_id || confirmedTrackId !== String(effectiveTrackId)) {
      const reason = 'CONFIRMATION_ORDER_OR_TRACK_MISMATCH';
      await supabaseAdmin.updateDepositByOrderId(deposit.order_id, {
        status: 'failed',
        failure_reason: reason,
        webhook_payload: confirmedData,
      });
      await supabaseAdmin.updateWebhookEvent(eventKey, {
        processing_status: 'rejected_order_track_mismatch',
        failure_reason: reason,
      });
      return sendOk(res);
    }

    if (confirmedCurrency !== String(deposit.currency || 'USD').toUpperCase()) {
      const reason = `CURRENCY_MISMATCH: expected ${deposit.currency}, got ${confirmedCurrency}`;
      await supabaseAdmin.updateDepositByOrderId(deposit.order_id, {
        status: 'failed',
        failure_reason: reason,
        webhook_payload: confirmedData,
      });
      await supabaseAdmin.updateWebhookEvent(eventKey, {
        processing_status: 'rejected_currency_mismatch',
        failure_reason: reason,
      });
      return sendOk(res);
    }

    // Verify amount matches expected deposit amount (tolerance $0.01 for rounding; reject underpaid/tampered)
    if (!Number.isFinite(confirmedAmount) || confirmedAmount + 0.01 < expectedAmount || Math.abs(confirmedAmount - expectedAmount) > 0.01) {
      const isUnderpaid = confirmedAmount + 0.01 < expectedAmount;
      const reason = `${isUnderpaid ? 'UNDERPAID' : 'AMOUNT_MISMATCH'}: expected ${expectedAmount} ${deposit.currency}, confirmed ${confirmedAmount}`;
      await supabaseAdmin.updateDepositByOrderId(deposit.order_id, {
        status: isUnderpaid ? 'underpaid' : 'failed',
        failure_reason: reason,
        webhook_payload: confirmedData,
      });
      await supabaseAdmin.updateWebhookEvent(eventKey, {
        processing_status: isUnderpaid ? 'rejected_underpaid' : 'rejected_amount_mismatch',
        failure_reason: reason,
      });
      return sendOk(res);
    }

    // Verify user email matches if provided by OxaPay
    if (
      confirmedData.email &&
      String(confirmedData.email).trim().toLowerCase() !== String(deposit.user_email || '').trim().toLowerCase()
    ) {
      const reason = 'USER_EMAIL_MISMATCH';
      await supabaseAdmin.updateDepositByOrderId(deposit.order_id, {
        status: 'failed',
        failure_reason: reason,
        webhook_payload: confirmedData,
      });
      await supabaseAdmin.updateWebhookEvent(eventKey, {
        processing_status: 'rejected_user_mismatch',
        failure_reason: reason,
      });
      return sendOk(res);
    }

    // 9. Extract TXID, network, fee, net credited amount & execute atomic Supabase transaction
    const details = extractConfirmedPaymentDetails(confirmedData, payload);

    let rpcResult;
    try {
      rpcResult = await supabaseAdmin.confirmDepositAtomicRpc({
        orderId: deposit.order_id,
        trackId: confirmedTrackId,
        txHash: details.txHash,
        network: details.network,
        paidCurrency: details.paidCurrency,
        grossAmount: details.grossAmount,
        gatewayFee: details.gatewayFee,
        netAmount: details.netAmount,
        webhookPayload: {
          webhook: payload,
          confirmed: confirmedData,
        },
      });
    } catch (rpcErr) {
      const reason = String(rpcErr?.message || 'SUPABASE_ATOMIC_TX_FAILED').slice(0, 240);
      console.error('[oxapay/webhook] Atomic Supabase wallet credit failed:', reason);
      await supabaseAdmin.updateWebhookEvent(eventKey, {
        processing_status: 'failed_db_transaction',
        failure_reason: reason,
      });
      // Return 500 so OxaPay retries cleanly after transient DB failure
      return res.status(500).send('Transaction failed');
    }

    if (!rpcResult || rpcResult.ok !== true) {
      const rpcError = String(rpcResult?.error || 'ATOMIC_CONFIRM_REJECTED');
      await supabaseAdmin.updateWebhookEvent(eventKey, {
        processing_status: 'rejected_atomic_rpc',
        failure_reason: rpcError,
      });
      return sendOk(res);
    }

    await supabaseAdmin.updateWebhookEvent(eventKey, {
      processing_status: rpcResult.idempotent ? 'already_confirmed_idempotent' : 'confirmed_and_credited',
    });

    return sendOk(res);
  };
}

export default createOxaPayWebhookHandler();
