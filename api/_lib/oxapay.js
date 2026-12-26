// Official OxaPay v1 API client & HMAC-SHA512 webhook verifier.
// Docs: https://docs.oxapay.com/
// SECURITY: Never logs, prints, or returns OXAPAY_MERCHANT_API_KEY anywhere.

import crypto from 'crypto';

const OXAPAY_API_BASE = 'https://api.oxapay.com/v1';
const OXAPAY_TIMEOUT_MS = 12000;
const DEFAULT_APP_URL = 'https://www.nexatraders.io';

export const MIN_DEPOSIT_USD = 1;
export const MAX_DEPOSIT_USD = 100000;

export function redactSensitiveText(input, secrets = []) {
  let out = String(input || '');
  for (const s of secrets) {
    const clean = String(s || '').trim();
    if (clean.length >= 6) {
      out = out.split(clean).join('[REDACTED]');
    }
  }
  return out;
}

export function getOxaPayConfig() {
  const merchantApiKey = (process.env.OXAPAY_MERCHANT_API_KEY || '').trim();
  const sandbox = String(process.env.OXAPAY_SANDBOX || 'false').trim().toLowerCase() === 'true';
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || DEFAULT_APP_URL).trim().replace(/\/+$/, '');
  return {
    merchantApiKey,
    sandbox,
    appUrl,
  };
}

export function validateDepositAmount(rawAmount) {
  if (rawAmount === null || rawAmount === undefined || rawAmount === '') {
    return { valid: false, error: 'Deposit amount is required.' };
  }
  const num = Number(rawAmount);
  if (!Number.isFinite(num) || Number.isNaN(num)) {
    return { valid: false, error: 'Deposit amount must be a valid number.' };
  }
  const rounded = Math.round(num * 100) / 100;
  if (Math.abs(num - rounded) > 1e-6) {
    return { valid: false, error: 'Deposit amount can have at most 2 decimal places.' };
  }
  if (rounded < MIN_DEPOSIT_USD) {
    return { valid: false, error: `Minimum deposit amount is $${MIN_DEPOSIT_USD} USD.` };
  }
  if (rounded > MAX_DEPOSIT_USD) {
    return { valid: false, error: `Maximum single deposit amount is $${MAX_DEPOSIT_USD.toLocaleString()} USD.` };
  }
  return { valid: true, amount: rounded };
}

export function generateDepositOrderId() {
  const rand = crypto.randomBytes(6).toString('hex').toUpperCase();
  return `NXD-${Date.now()}-${rand}`;
}

/**
 * Verifies OxaPay HMAC-SHA512 signature against the EXACT raw unparsed POST body.
 */
export function verifyOxaPayHmac(rawBodyBuffer, hmacHeader, merchantApiKey) {
  if (!rawBodyBuffer || !Buffer.isBuffer(rawBodyBuffer) || rawBodyBuffer.length === 0) {
    return false;
  }
  if (typeof hmacHeader !== 'string' || !hmacHeader.trim()) {
    return false;
  }
  if (typeof merchantApiKey !== 'string' || !merchantApiKey.trim()) {
    return false;
  }
  const provided = hmacHeader.trim().toLowerCase();
  if (!/^[a-f0-9]{128}$/.test(provided)) {
    return false;
  }
  const expected = crypto
    .createHmac('sha512', merchantApiKey.trim())
    .update(rawBodyBuffer)
    .digest('hex')
    .toLowerCase();

  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Calls official OxaPay v1 Invoice API:
 * POST https://api.oxapay.com/v1/payment/invoice
 */
export async function createOxaPayInvoice({
  amount,
  orderId,
  email,
  description,
  callbackUrl,
  returnUrl,
  merchantApiKey,
  sandbox = false,
  lifetimeMinutes = 60,
  fetchImpl = globalThis.fetch,
}) {
  if (!merchantApiKey) {
    throw new Error('OXAPAY_MERCHANT_API_KEY_NOT_CONFIGURED');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), OXAPAY_TIMEOUT_MS);

  try {
    const res = await fetchImpl(`${OXAPAY_API_BASE}/payment/invoice`, {
      method: 'POST',
      headers: {
        merchant_api_key: merchantApiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        amount,
        currency: 'USD',
        to_currency: 'USDT',
        lifetime: lifetimeMinutes,
        fee_paid_by_payer: 0,
        under_paid_coverage: 0,
        auto_withdrawal: false,
        mixed_payment: true,
        callback_url: callbackUrl,
        return_url: returnUrl,
        order_id: orderId,
        email,
        description,
        sandbox: Boolean(sandbox),
      }),
      signal: controller.signal,
    });

    const json = await res.json().catch(() => null);
    const data = json?.data || null;

    if (!res.ok || !data || !data.payment_url || !data.track_id) {
      const safeMsg = redactSensitiveText(
        json?.message || json?.error?.message || `OxaPay invoice error (HTTP ${res.status})`,
        [merchantApiKey]
      );
      throw new Error(safeMsg.slice(0, 240));
    }

    const expiredAtIso = data.expired_at
      ? new Date(Number(data.expired_at) * 1000).toISOString()
      : new Date(Date.now() + lifetimeMinutes * 60 * 1000).toISOString();

    return {
      trackId: String(data.track_id),
      paymentUrl: String(data.payment_url),
      expiresAt: expiredAtIso,
    };
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Independently confirms payment details from OxaPay before crediting any wallet:
 * GET https://api.oxapay.com/v1/payment/{track_id}
 */
export async function fetchOxaPayPaymentInfo({
  trackId,
  merchantApiKey,
  fetchImpl = globalThis.fetch,
}) {
  if (!merchantApiKey) {
    throw new Error('OXAPAY_MERCHANT_API_KEY_NOT_CONFIGURED');
  }
  if (!trackId) {
    throw new Error('MISSING_TRACK_ID');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), OXAPAY_TIMEOUT_MS);

  try {
    const res = await fetchImpl(`${OXAPAY_API_BASE}/payment/${encodeURIComponent(String(trackId))}`, {
      method: 'GET',
      headers: {
        merchant_api_key: merchantApiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      signal: controller.signal,
    });

    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.data) {
      const safeMsg = redactSensitiveText(
        json?.message || `OxaPay payment inquiry failed (HTTP ${res.status})`,
        [merchantApiKey]
      );
      throw new Error(safeMsg.slice(0, 240));
    }

    return json.data;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Extracts normalized transaction details (TXID, network, paid currency, gross, fee, net)
 * from a confirmed OxaPay v1 payment object.
 */
export function extractConfirmedPaymentDetails(confirmedData, fallbackWebhookPayload = {}) {
  const txs = Array.isArray(confirmedData?.txs) && confirmedData.txs.length > 0
    ? confirmedData.txs
    : (Array.isArray(fallbackWebhookPayload?.txs) ? fallbackWebhookPayload.txs : []);

  // Prefer confirmed tx entry if multiple exist
  const primaryTx =
    txs.find((t) => String(t?.status || '').toLowerCase() === 'confirmed') ||
    txs[0] ||
    null;

  const txHash = String(
    primaryTx?.tx_hash ||
    confirmedData?.tx_hash ||
    fallbackWebhookPayload?.tx_hash ||
    ''
  ).trim() || null;

  const network = String(
    primaryTx?.network ||
    confirmedData?.network ||
    fallbackWebhookPayload?.network ||
    ''
  ).trim() || null;

  const paidCurrency = String(
    primaryTx?.currency ||
    confirmedData?.pay_currency ||
    fallbackWebhookPayload?.pay_currency ||
    confirmedData?.currency ||
    'USDT'
  ).trim().toUpperCase();

  const grossAmount = Number(
    confirmedData?.amount ?? fallbackWebhookPayload?.amount ?? 0
  );

  // If OxaPay auto_convert converted the payment into USDT, compute exact gateway fee & net USDT amount
  const autoConvertUsdt =
    primaryTx?.auto_convert &&
    primaryTx.auto_convert.processed &&
    String(primaryTx.auto_convert.currency || '').toUpperCase() === 'USDT' &&
    Number(primaryTx.auto_convert.amount) > 0
      ? Number(primaryTx.auto_convert.amount)
      : null;

  const explicitFeeUsd = Number(confirmedData?.fee_usd ?? 0);
  const rawFee = Number(confirmedData?.fee ?? primaryTx?.fee ?? 0);

  let gatewayFee = 0;
  let netAmount = grossAmount;

  if (autoConvertUsdt !== null && grossAmount > 0) {
    // Net credited is the exact USDT received from OxaPay (capped at grossAmount if exchange rate floated upward)
    netAmount = Math.min(grossAmount, Math.round(autoConvertUsdt * 1e6) / 1e6);
    gatewayFee = Math.max(0, Math.round((grossAmount - netAmount) * 1e6) / 1e6);
  } else if (explicitFeeUsd > 0 && explicitFeeUsd < grossAmount) {
    gatewayFee = Math.round(explicitFeeUsd * 1e6) / 1e6;
    netAmount = Math.max(0, Math.round((grossAmount - gatewayFee) * 1e6) / 1e6);
  } else if (
    rawFee > 0 &&
    rawFee < grossAmount &&
    ['USD', 'USDT', 'USDC'].includes(paidCurrency)
  ) {
    gatewayFee = Math.round(rawFee * 1e6) / 1e6;
    netAmount = Math.max(0, Math.round((grossAmount - gatewayFee) * 1e6) / 1e6);
  } else {
    gatewayFee = 0;
    netAmount = Math.max(0, Math.round(grossAmount * 1e6) / 1e6);
  }

  return {
    txHash,
    network,
    paidCurrency,
    grossAmount: Math.round(grossAmount * 1e6) / 1e6,
    gatewayFee,
    netAmount,
  };
}
