// POST /api/deposits/create
// Authenticated server-side OxaPay invoice creation endpoint.
// - Requires authenticated user session (never trusts user_id or email from browser)
// - Validates amount strictly on the server
// - Generates unique order_id
// - Inserts pending deposit row BEFORE calling OxaPay
// - Calls POST https://api.oxapay.com/v1/payment/invoice with merchant_api_key header (server-only)
// - Saves oxapay_track_id, payment_url, and expires_at
// - Returns ONLY { payment_url } to the frontend

import { assertSameOriginRequest, authenticateUserRequest } from '../_lib/auth.js';
import { createSupabaseAdmin } from '../_lib/supabaseAdmin.js';
import {
  createOxaPayInvoice,
  generateDepositOrderId,
  getOxaPayConfig,
  validateDepositAmount,
} from '../_lib/oxapay.js';

export function createDepositCreateHandler(deps = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (req.method === 'OPTIONS') {
      return res.status(200).end();
    }

    if (req.method !== 'POST' && req.method !== 'GET') {
      return res.status(405).json({ error: 'Method not allowed.' });
    }

    if (req.method === 'POST') {
      const originCheck = assertSameOriginRequest(req);
      if (!originCheck.allowed) {
        return res.status(403).json({
          error: 'Forbidden request origin.',
          code: 'FORBIDDEN_ORIGIN',
        });
      }
    }

    let supabaseAdmin;
    try {
      supabaseAdmin = deps.supabaseAdmin || createSupabaseAdmin();
    } catch {
      return res.status(500).json({ error: 'Payment database service is not configured on the server.' });
    }

    // Handle GET /api/deposits/history (rewritten here to stay within Vercel Hobby function limit)
    if (req.method === 'GET') {
      const auth = deps.authenticateUser
        ? await deps.authenticateUser(req, supabaseAdmin)
        : await authenticateUserRequest(req, supabaseAdmin);
      if (!auth.authenticated || !auth.user?.id) {
        return res.status(401).json({ error: 'Authentication required.', code: 'AUTH_REQUIRED' });
      }
      try {
        const deposits = await supabaseAdmin.listDepositsForUser(auth.user.id);
        return res.status(200).json({
          success: true,
          wallet_balance: auth.user.wallet_balance,
          deposits,
        });
      } catch (err) {
        console.error('[deposits/history] Error:', err?.message);
        return res.status(500).json({ error: 'Failed to load deposit history.' });
      }
    }

    const oxaConfig = deps.getOxaPayConfig ? deps.getOxaPayConfig() : getOxaPayConfig();
    if (!oxaConfig.merchantApiKey) {
      return res.status(503).json({
        error: 'OxaPay deposit gateway is not configured yet. Please contact administrator.',
      });
    }

    // 1. Authenticate user strictly from server-verified session/JWT
    const authResult = deps.authenticateUser
      ? await deps.authenticateUser(req, supabaseAdmin)
      : await authenticateUserRequest(req, supabaseAdmin);

    if (!authResult.authenticated || !authResult.user?.id) {
      return res.status(401).json({
        error: 'Authentication required. Please sign in to create a deposit.',
        code: 'AUTH_REQUIRED',
      });
    }

    const authUser = authResult.user;

    // 2. Parse request body safely
    let body = req.body;
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body);
      } catch {
        return res.status(400).json({ error: 'Invalid JSON request body.' });
      }
    }
    body = body && typeof body === 'object' ? body : {};

    // Reject explicit user_id tampering attempts from the browser
    if (body.user_id !== undefined && String(body.user_id).trim() !== '' && String(body.user_id).trim() !== authUser.id) {
      return res.status(403).json({
        error: 'User mismatch detected. Deposit must belong to the authenticated account.',
        code: 'USER_MISMATCH',
      });
    }

    // 3. Validate amount strictly on server
    const amountCheck = validateDepositAmount(body.amount);
    if (!amountCheck.valid) {
      return res.status(400).json({ error: amountCheck.error, code: 'INVALID_AMOUNT' });
    }
    const validatedAmount = amountCheck.amount;

    // 4. Generate cryptographically unique order_id
    const orderId = deps.generateOrderId ? deps.generateOrderId() : generateDepositOrderId();

    // 5. Save pending deposit BEFORE calling OxaPay
    try {
      await supabaseAdmin.insertPendingDeposit({
        user_id: authUser.id,
        user_email: authUser.email,
        order_id: orderId,
        amount: validatedAmount,
        currency: 'USD',
        to_currency: 'USDT',
        gateway_fee: 0,
        net_amount: 0,
        status: 'pending',
      });
    } catch (dbErr) {
      console.error('[deposits/create] Failed to persist pending deposit:', dbErr?.message || 'DB_ERROR');
      return res.status(500).json({
        error: 'Could not initialize deposit record. Please try again.',
        code: 'DB_INSERT_FAILED',
      });
    }

    // 6. Call official OxaPay v1 Invoice API from server-side only
    const callbackUrl = `${oxaConfig.appUrl}/api/oxapay/webhook`;
    const returnUrl = `${oxaConfig.appUrl}/dashboard?deposit=returned&order_id=${encodeURIComponent(orderId)}`;

    let invoice;
    try {
      const createInvoiceFn = deps.createOxaPayInvoice || createOxaPayInvoice;
      invoice = await createInvoiceFn({
        amount: validatedAmount,
        orderId,
        email: authUser.email,
        description: `Nexa Traders Deposit ${orderId}`,
        callbackUrl,
        returnUrl,
        merchantApiKey: oxaConfig.merchantApiKey,
        sandbox: oxaConfig.sandbox,
        lifetimeMinutes: 60,
        fetchImpl: deps.fetchImpl,
      });
    } catch (oxaErr) {
      const safeReason = String(oxaErr?.message || 'OxaPay invoice creation failed').slice(0, 240);
      console.error('[deposits/create] OxaPay API failure for order', orderId, ':', safeReason);
      try {
        await supabaseAdmin.updateDepositByOrderId(orderId, {
          status: 'failed',
          failure_reason: safeReason,
        });
      } catch {}
      return res.status(502).json({
        error: 'Payment gateway is temporarily unavailable. Please try again shortly.',
        code: 'OXAPAY_API_FAILED',
      });
    }

    // 7. Save track_id, payment_url, and expiry time on the pending deposit
    try {
      await supabaseAdmin.updateDepositByOrderId(orderId, {
        oxapay_track_id: invoice.trackId,
        payment_url: invoice.paymentUrl,
        expires_at: invoice.expiresAt,
      });
    } catch (updateErr) {
      console.error('[deposits/create] Failed to store invoice metadata for order', orderId, ':', updateErr?.message || 'DB_ERROR');
      return res.status(500).json({
        error: 'Failed to finalize deposit session. Please try again.',
        code: 'DB_UPDATE_FAILED',
      });
    }

    // 8. Return ONLY payment_url to the frontend
    return res.status(200).json({
      payment_url: invoice.paymentUrl,
    });
  };
}

export default createDepositCreateHandler();
