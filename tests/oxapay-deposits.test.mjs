// Comprehensive Automated Security & Integration Test Suite for Nexa Traders OxaPay Deposit System
// Covers all 12 required scenarios + non-invoice callback isolation + secret-leak checks.

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { createDepositCreateHandler } from '../api/deposits/create.js';
import { createOxaPayWebhookHandler } from '../api/oxapay/webhook.js';
import { verifyOxaPayHmac, redactSensitiveText } from '../api/_lib/oxapay.js';
import { createSupabaseAdmin } from '../api/_lib/supabaseAdmin.js';
import { createOtpChallenge, hashPassword, verifyAdminCredentials, verifyPasswordHash } from '../api/_lib/auth.js';
import { createVerifyOtpHandler } from '../api/auth/verify-otp.js';
import { createPackageActivateHandler, getDirectReferralRate, resolveCanonicalPlan } from '../api/packages/activate.js';
import { createDistributeDailyRoiHandler } from '../api/distribute-daily-roi.js';
import { createHealthDbHandler } from '../api/health-db.js';
import { createUserDataHandler } from '../api/user/data.js';
import { createAdminDepositsHandler } from '../api/admin/deposits.js';

const TEST_MERCHANT_KEY = 'TEST-FAKE-OXAPAY-KEY-DO-NOT-USE-IN-PROD-0000';

function signOxaPay(rawString, key = TEST_MERCHANT_KEY) {
  return crypto.createHmac('sha512', key).update(Buffer.from(rawString, 'utf8')).digest('hex');
}

function createMockRes() {
  const headers = {};
  let statusCode = 200;
  let body = null;
  return {
    setHeader(k, v) { headers[k.toLowerCase()] = v; },
    status(code) { statusCode = code; return this; },
    json(data) { body = data; return this; },
    send(data) { body = data; return this; },
    end() { return this; },
    get result() { return { statusCode, headers, body }; },
  };
}

/**
 * In-memory atomic Supabase simulator mirroring public.profiles, public.deposits,
 * public.wallet_transactions, public.payment_webhook_events, and RPC confirm_oxapay_deposit.
 */
function createMockSupabase(options = {}) {
  const profiles = new Map([
    [
      '11111111-1111-4111-8111-111111111111',
      { id: '11111111-1111-4111-8111-111111111111', email: 'alice@example.com', full_name: 'Alice', wallet_balance: 50 },
    ],
    [
      '22222222-2222-4222-8222-222222222222',
      { id: '22222222-2222-4222-8222-222222222222', email: 'bob@example.com', full_name: 'Bob', wallet_balance: 10 },
    ],
  ]);
  const deposits = new Map(); // order_id -> row
  const walletTransactions = [];
  const webhookEvents = new Map(); // event_key -> row

  return {
    state: { profiles, deposits, walletTransactions, webhookEvents },

    async getProfileById(id) {
      return profiles.get(id) || null;
    },
    async getProfileByEmail(email) {
      const clean = String(email || '').toLowerCase();
      for (const p of profiles.values()) {
        if (p.email.toLowerCase() === clean) return p;
      }
      return null;
    },
    async insertPendingDeposit(record) {
      if (options.failDepositInsert) throw new Error('SIMULATED_DB_INSERT_ERROR');
      if (deposits.has(record.order_id)) throw new Error('DUPLICATE_ORDER_ID');
      const row = {
        id: crypto.randomUUID(),
        oxapay_track_id: null,
        tx_hash: null,
        network: null,
        paid_currency: null,
        payment_url: null,
        expires_at: null,
        confirmed_at: null,
        failure_reason: null,
        webhook_payload: null,
        created_at: new Date().toISOString(),
        ...record,
      };
      deposits.set(record.order_id, row);
      return row;
    },
    async updateDepositByOrderId(orderId, patch) {
      const row = deposits.get(orderId);
      if (!row) throw new Error('DEPOSIT_NOT_FOUND');
      Object.assign(row, patch, { updated_at: new Date().toISOString() });
      return row;
    },
    async getDepositByOrderId(orderId) {
      return deposits.get(orderId) || null;
    },
    async getDepositByTrackId(trackId) {
      for (const d of deposits.values()) {
        if (String(d.oxapay_track_id) === String(trackId)) return d;
      }
      return null;
    },
    async recordWebhookEvent(eventRow) {
      if (webhookEvents.has(eventRow.event_key)) {
        return { duplicate: true, row: null };
      }
      const saved = { id: crypto.randomUUID(), ...eventRow };
      webhookEvents.set(eventRow.event_key, saved);
      return { duplicate: false, row: saved };
    },
    async updateWebhookEvent(eventKey, patch) {
      const ev = webhookEvents.get(eventKey);
      if (ev) Object.assign(ev, patch);
    },
    async confirmDepositAtomicRpc({
      orderId,
      trackId,
      txHash,
      network,
      paidCurrency,
      grossAmount,
      gatewayFee,
      netAmount,
      webhookPayload,
    }) {
      if (options.failAtomicRpc) {
        throw new Error('SIMULATED_SUPABASE_TX_ROLLBACK');
      }
      const dep = deposits.get(orderId);
      if (!dep) return { ok: false, error: 'DEPOSIT_NOT_FOUND' };
      if (dep.status === 'confirmed') {
        return { ok: true, idempotent: true, already_confirmed: true, deposit_id: dep.id, net_amount: dep.net_amount };
      }
      if (txHash) {
        for (const other of deposits.values()) {
          if (other.id !== dep.id && other.status === 'confirmed' && other.tx_hash?.toLowerCase() === txHash.toLowerCase()) {
            dep.status = 'failed';
            dep.failure_reason = 'DUPLICATE_TX_HASH';
            return { ok: false, error: 'DUPLICATE_TX_HASH' };
          }
        }
      }
      const prof = profiles.get(dep.user_id);
      if (!prof) return { ok: false, error: 'USER_PROFILE_NOT_FOUND' };

      const before = prof.wallet_balance;
      const after = Math.round((before + netAmount) * 100) / 100;

      // Enforce UNIQUE(deposit_id) on wallet_transactions
      if (walletTransactions.some((t) => t.deposit_id === dep.id)) {
        throw new Error('UNIQUE_VIOLATION_DEPOSIT_ID');
      }

      dep.status = 'confirmed';
      dep.oxapay_track_id = trackId || dep.oxapay_track_id;
      dep.tx_hash = txHash;
      dep.network = network;
      dep.paid_currency = paidCurrency;
      dep.gateway_fee = gatewayFee;
      dep.net_amount = netAmount;
      dep.confirmed_at = new Date().toISOString();
      dep.webhook_payload = webhookPayload;
      dep.failure_reason = null;

      walletTransactions.push({
        id: crypto.randomUUID(),
        user_id: prof.id,
        deposit_id: dep.id,
        order_id: dep.order_id,
        oxapay_track_id: dep.oxapay_track_id,
        tx_hash: txHash,
        gross_amount: grossAmount,
        gateway_fee: gatewayFee,
        net_amount: netAmount,
        network,
        balance_before: before,
        balance_after: after,
      });

      prof.wallet_balance = after;

      return {
        ok: true,
        idempotent: false,
        already_confirmed: false,
        deposit_id: dep.id,
        balance_before: before,
        balance_after: after,
        net_amount: netAmount,
      };
    },
  };
}

function makeConfig() {
  return {
    merchantApiKey: TEST_MERCHANT_KEY,
    sandbox: false,
    appUrl: 'https://www.nexatraders.io',
  };
}

test('1. Successful payment: creates invoice securely, confirms via OxaPay API, credits wallet once with net amount & fee', async () => {
  const db = createMockSupabase();
  let capturedOxaPayload = null;
  let capturedOxaHeaders = null;

  const createHandler = createDepositCreateHandler({
    supabaseAdmin: db,
    getOxaPayConfig: makeConfig,
    authenticateUser: async () => ({
      authenticated: true,
      user: { id: '11111111-1111-4111-8111-111111111111', email: 'alice@example.com', wallet_balance: 50 },
    }),
    generateOrderId: () => 'NXD-TEST-001',
    fetchImpl: async (url, init) => {
      assert.equal(url, 'https://api.oxapay.com/v1/payment/invoice');
      capturedOxaHeaders = init.headers;
      capturedOxaPayload = JSON.parse(init.body);
      // Verify pending deposit already exists BEFORE OxaPay completes
      assert.equal(db.state.deposits.get('NXD-TEST-001')?.status, 'pending');
      return {
        ok: true,
        status: 200,
        json: async () => ({
          status: 200,
          data: {
            track_id: '9001001',
            payment_url: 'https://pay.oxapay.com/12345/9001001',
            expired_at: Math.floor(Date.now() / 1000) + 3600,
          },
        }),
      };
    },
  });

  const createRes = createMockRes();
  await createHandler({ method: 'POST', body: { amount: 100 } }, createRes);
  assert.equal(createRes.result.statusCode, 200);
  // Returns ONLY payment_url to frontend
  assert.deepEqual(Object.keys(createRes.result.body), ['payment_url']);
  assert.equal(createRes.result.body.payment_url, 'https://pay.oxapay.com/12345/9001001');
  // Verify server-side OxaPay params
  assert.equal(capturedOxaHeaders.merchant_api_key, TEST_MERCHANT_KEY);
  assert.equal(capturedOxaPayload.currency, 'USD');
  assert.equal(capturedOxaPayload.to_currency, 'USDT');
  assert.equal(capturedOxaPayload.sandbox, false);
  assert.equal(capturedOxaPayload.order_id, 'NXD-TEST-001');

  // Now send valid HMAC-SHA512 "Paid" webhook
  const webhookBody = JSON.stringify({
    track_id: '9001001',
    type: 'invoice',
    status: 'Paid',
    amount: 100,
    currency: 'USD',
    order_id: 'NXD-TEST-001',
    email: 'alice@example.com',
    network: 'BSC',
    pay_currency: 'USDT',
    txs: [{ tx_hash: '0xabc123confirmedtx', network: 'BSC', currency: 'USDT', status: 'confirmed', fee: 1.5 }],
  });

  const webhookHandler = createOxaPayWebhookHandler({
    supabaseAdmin: db,
    getOxaPayConfig: makeConfig,
    fetchImpl: async (url) => {
      assert.equal(url, 'https://api.oxapay.com/v1/payment/9001001');
      return {
        ok: true,
        status: 200,
        json: async () => ({
          status: 200,
          data: {
            track_id: '9001001',
            type: 'invoice',
            status: 'Paid',
            amount: 100,
            currency: 'USD',
            pay_currency: 'USDT',
            network: 'BSC',
            fee: 1.5,
            order_id: 'NXD-TEST-001',
            email: 'alice@example.com',
            txs: [
              {
                tx_hash: '0xabc123confirmedtx',
                network: 'BSC',
                currency: 'USDT',
                status: 'confirmed',
                auto_convert: { processed: true, amount: 98.5, currency: 'USDT' },
              },
            ],
          },
        }),
      };
    },
  });

  const whRes = createMockRes();
  await webhookHandler(
    { method: 'POST', headers: { hmac: signOxaPay(webhookBody) }, rawBody: Buffer.from(webhookBody, 'utf8') },
    whRes
  );

  assert.equal(whRes.result.statusCode, 200);
  assert.equal(whRes.result.body, 'OK');

  const dep = db.state.deposits.get('NXD-TEST-001');
  assert.equal(dep.status, 'confirmed');
  assert.equal(dep.tx_hash, '0xabc123confirmedtx');
  assert.equal(dep.network, 'BSC');
  assert.equal(dep.gateway_fee, 1.5);
  assert.equal(dep.net_amount, 98.5);
  assert.equal(db.state.profiles.get('11111111-1111-4111-8111-111111111111').wallet_balance, 148.5);
  assert.equal(db.state.walletTransactions.length, 1);
});

test('2. Pending / Paying payment: updates deposit to paying and NEVER credits wallet', async () => {
  const db = createMockSupabase();
  await db.insertPendingDeposit({
    user_id: '11111111-1111-4111-8111-111111111111',
    user_email: 'alice@example.com',
    order_id: 'NXD-PAYING-001',
    oxapay_track_id: '9001002',
    amount: 100,
    currency: 'USD',
    to_currency: 'USDT',
    status: 'pending',
  });

  const body = JSON.stringify({
    track_id: '9001002',
    type: 'invoice',
    status: 'Paying',
    amount: 100,
    currency: 'USD',
    order_id: 'NXD-PAYING-001',
    network: 'TRC20',
  });

  const webhookHandler = createOxaPayWebhookHandler({
    supabaseAdmin: db,
    getOxaPayConfig: makeConfig,
    fetchImpl: async () => {
      throw new Error('Should NOT call OxaPay confirmation for Paying status');
    },
  });

  const res = createMockRes();
  await webhookHandler({ method: 'POST', headers: { hmac: signOxaPay(body) }, rawBody: Buffer.from(body) }, res);
  assert.equal(res.result.statusCode, 200);
  assert.equal(res.result.body, 'OK');
  assert.equal(db.state.deposits.get('NXD-PAYING-001').status, 'paying');
  assert.equal(db.state.profiles.get('11111111-1111-4111-8111-111111111111').wallet_balance, 50);
  assert.equal(db.state.walletTransactions.length, 0);
});

test('3. Expired invoice: marks deposit expired and NEVER credits wallet', async () => {
  const db = createMockSupabase();
  await db.insertPendingDeposit({
    user_id: '11111111-1111-4111-8111-111111111111',
    user_email: 'alice@example.com',
    order_id: 'NXD-EXP-001',
    oxapay_track_id: '9001003',
    amount: 75,
    currency: 'USD',
    status: 'pending',
  });

  const body = JSON.stringify({
    track_id: '9001003',
    type: 'invoice',
    status: 'Expired',
    amount: 75,
    currency: 'USD',
    order_id: 'NXD-EXP-001',
  });

  const webhookHandler = createOxaPayWebhookHandler({ supabaseAdmin: db, getOxaPayConfig: makeConfig });
  const res = createMockRes();
  await webhookHandler({ method: 'POST', headers: { hmac: signOxaPay(body) }, rawBody: Buffer.from(body) }, res);

  assert.equal(res.result.statusCode, 200);
  assert.equal(db.state.deposits.get('NXD-EXP-001').status, 'expired');
  assert.equal(db.state.profiles.get('11111111-1111-4111-8111-111111111111').wallet_balance, 50);
});

test('4. Failed payment: marks deposit failed and NEVER credits wallet', async () => {
  const db = createMockSupabase();
  await db.insertPendingDeposit({
    user_id: '11111111-1111-4111-8111-111111111111',
    user_email: 'alice@example.com',
    order_id: 'NXD-FAIL-001',
    oxapay_track_id: '9001004',
    amount: 120,
    currency: 'USD',
    status: 'pending',
  });

  const body = JSON.stringify({
    track_id: '9001004',
    type: 'invoice',
    status: 'Failed',
    amount: 120,
    currency: 'USD',
    order_id: 'NXD-FAIL-001',
  });

  const webhookHandler = createOxaPayWebhookHandler({ supabaseAdmin: db, getOxaPayConfig: makeConfig });
  const res = createMockRes();
  await webhookHandler({ method: 'POST', headers: { hmac: signOxaPay(body) }, rawBody: Buffer.from(body) }, res);

  assert.equal(res.result.statusCode, 200);
  assert.equal(db.state.deposits.get('NXD-FAIL-001').status, 'failed');
  assert.equal(db.state.profiles.get('11111111-1111-4111-8111-111111111111').wallet_balance, 50);
});

test('5. Underpaid payment: marks deposit underpaid and NEVER credits wallet', async () => {
  const db = createMockSupabase();
  await db.insertPendingDeposit({
    user_id: '11111111-1111-4111-8111-111111111111',
    user_email: 'alice@example.com',
    order_id: 'NXD-UNDER-001',
    oxapay_track_id: '9001005',
    amount: 200,
    currency: 'USD',
    status: 'pending',
  });

  const body = JSON.stringify({
    track_id: '9001005',
    type: 'invoice',
    status: 'Underpaid',
    amount: 150,
    currency: 'USD',
    order_id: 'NXD-UNDER-001',
  });

  const webhookHandler = createOxaPayWebhookHandler({ supabaseAdmin: db, getOxaPayConfig: makeConfig });
  const res = createMockRes();
  await webhookHandler({ method: 'POST', headers: { hmac: signOxaPay(body) }, rawBody: Buffer.from(body) }, res);

  assert.equal(res.result.statusCode, 200);
  assert.equal(db.state.deposits.get('NXD-UNDER-001').status, 'underpaid');
  assert.equal(db.state.profiles.get('11111111-1111-4111-8111-111111111111').wallet_balance, 50);
});

test('6. Invalid HMAC signature: rejected with HTTP 401 and logged', async () => {
  const db = createMockSupabase();
  const body = JSON.stringify({
    track_id: '9001006',
    type: 'invoice',
    status: 'Paid',
    amount: 500,
    currency: 'USD',
    order_id: 'NXD-FORGED-001',
  });

  assert.equal(verifyOxaPayHmac(Buffer.from(body), '0'.repeat(128), TEST_MERCHANT_KEY), false);

  const webhookHandler = createOxaPayWebhookHandler({ supabaseAdmin: db, getOxaPayConfig: makeConfig });
  const res = createMockRes();
  await webhookHandler({ method: 'POST', headers: { hmac: 'deadbeef'.repeat(16) }, rawBody: Buffer.from(body) }, res);

  assert.equal(res.result.statusCode, 401);
  assert.equal(db.state.walletTransactions.length, 0);
  const logged = [...db.state.webhookEvents.values()][0];
  assert.equal(logged.hmac_valid, false);
  assert.equal(logged.processing_status, 'rejected_invalid_hmac');
});

test('7. Duplicate webhook: idempotent, wallet credited strictly ONCE', async () => {
  const db = createMockSupabase();
  await db.insertPendingDeposit({
    user_id: '11111111-1111-4111-8111-111111111111',
    user_email: 'alice@example.com',
    order_id: 'NXD-DUP-001',
    oxapay_track_id: '9001007',
    amount: 100,
    currency: 'USD',
    status: 'pending',
  });

  const confirmMock = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      data: {
        track_id: '9001007',
        type: 'invoice',
        status: 'Paid',
        amount: 100,
        currency: 'USD',
        network: 'BSC',
        order_id: 'NXD-DUP-001',
        email: 'alice@example.com',
        txs: [{ tx_hash: '0xunique_dup_test_hash', network: 'BSC', currency: 'USDT', status: 'confirmed' }],
      },
    }),
  });

  const webhookHandler = createOxaPayWebhookHandler({ supabaseAdmin: db, getOxaPayConfig: makeConfig, fetchImpl: confirmMock });

  const body1 = JSON.stringify({ track_id: '9001007', type: 'invoice', status: 'Paid', amount: 100, currency: 'USD', order_id: 'NXD-DUP-001' });
  const body2 = JSON.stringify({ track_id: '9001007', type: 'invoice', status: 'Paid', amount: 100, currency: 'USD', order_id: 'NXD-DUP-001', retry: 2 });

  const r1 = createMockRes();
  await webhookHandler({ method: 'POST', headers: { hmac: signOxaPay(body1) }, rawBody: Buffer.from(body1) }, r1);
  // Exact replay
  const r2 = createMockRes();
  await webhookHandler({ method: 'POST', headers: { hmac: signOxaPay(body1) }, rawBody: Buffer.from(body1) }, r2);
  // Second distinct callback for same order
  const r3 = createMockRes();
  await webhookHandler({ method: 'POST', headers: { hmac: signOxaPay(body2) }, rawBody: Buffer.from(body2) }, r3);

  assert.equal(r1.result.statusCode, 200);
  assert.equal(r2.result.statusCode, 200);
  assert.equal(r3.result.statusCode, 200);
  assert.equal(db.state.profiles.get('11111111-1111-4111-8111-111111111111').wallet_balance, 150);
  assert.equal(db.state.walletTransactions.length, 1);
});

test('8. Duplicate TXID across different orders: strictly blocked from double crediting', async () => {
  const db = createMockSupabase();
  await db.insertPendingDeposit({
    user_id: '11111111-1111-4111-8111-111111111111',
    user_email: 'alice@example.com',
    order_id: 'NXD-TX1',
    oxapay_track_id: '9001008',
    amount: 50,
    currency: 'USD',
    status: 'pending',
  });
  await db.insertPendingDeposit({
    user_id: '22222222-2222-4222-8222-222222222222',
    user_email: 'bob@example.com',
    order_id: 'NXD-TX2',
    oxapay_track_id: '9001009',
    amount: 50,
    currency: 'USD',
    status: 'pending',
  });

  const sharedTxHash = '0xreplayed_tx_hash_99999999';
  const webhookHandler = createOxaPayWebhookHandler({
    supabaseAdmin: db,
    getOxaPayConfig: makeConfig,
    fetchImpl: async (url) => {
      const isSecond = url.endsWith('9001009');
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: {
            track_id: isSecond ? '9001009' : '9001008',
            type: 'invoice',
            status: 'Paid',
            amount: 50,
            currency: 'USD',
            order_id: isSecond ? 'NXD-TX2' : 'NXD-TX1',
            email: isSecond ? 'bob@example.com' : 'alice@example.com',
            txs: [{ tx_hash: sharedTxHash, network: 'BSC', currency: 'USDT', status: 'confirmed' }],
          },
        }),
      };
    },
  });

  const b1 = JSON.stringify({ track_id: '9001008', type: 'invoice', status: 'Paid', order_id: 'NXD-TX1', amount: 50, currency: 'USD' });
  const b2 = JSON.stringify({ track_id: '9001009', type: 'invoice', status: 'Paid', order_id: 'NXD-TX2', amount: 50, currency: 'USD' });

  await webhookHandler({ method: 'POST', headers: { hmac: signOxaPay(b1) }, rawBody: Buffer.from(b1) }, createMockRes());
  await webhookHandler({ method: 'POST', headers: { hmac: signOxaPay(b2) }, rawBody: Buffer.from(b2) }, createMockRes());

  // Alice credited once, Bob strictly blocked!
  assert.equal(db.state.profiles.get('11111111-1111-4111-8111-111111111111').wallet_balance, 100);
  assert.equal(db.state.profiles.get('22222222-2222-4222-8222-222222222222').wallet_balance, 10);
  assert.equal(db.state.deposits.get('NXD-TX2').status, 'failed');
  assert.equal(db.state.deposits.get('NXD-TX2').failure_reason, 'DUPLICATE_TX_HASH');
});

test('9. Amount mismatch: rejected when OxaPay confirmed amount differs from stored order amount', async () => {
  const db = createMockSupabase();
  await db.insertPendingDeposit({
    user_id: '11111111-1111-4111-8111-111111111111',
    user_email: 'alice@example.com',
    order_id: 'NXD-MISMATCH-001',
    oxapay_track_id: '9001010',
    amount: 500,
    currency: 'USD',
    status: 'pending',
  });

  const webhookHandler = createOxaPayWebhookHandler({
    supabaseAdmin: db,
    getOxaPayConfig: makeConfig,
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          track_id: '9001010',
          type: 'invoice',
          status: 'Paid',
          amount: 100, // Mismatch! Expected 500
          currency: 'USD',
          order_id: 'NXD-MISMATCH-001',
          email: 'alice@example.com',
          txs: [{ tx_hash: '0xmismatch_hash', network: 'BSC', currency: 'USDT', status: 'confirmed' }],
        },
      }),
    }),
  });

  const body = JSON.stringify({ track_id: '9001010', type: 'invoice', status: 'Paid', order_id: 'NXD-MISMATCH-001', amount: 100, currency: 'USD' });
  await webhookHandler({ method: 'POST', headers: { hmac: signOxaPay(body) }, rawBody: Buffer.from(body) }, createMockRes());

  assert.equal(db.state.deposits.get('NXD-MISMATCH-001').status, 'underpaid');
  assert.equal(db.state.profiles.get('11111111-1111-4111-8111-111111111111').wallet_balance, 50);
  assert.equal(db.state.walletTransactions.length, 0);
});

test('10. User mismatch & unauthenticated access: rejected at deposit creation and webhook confirmation', async () => {
  const db = createMockSupabase();

  // 10a. Unauthenticated create -> 401
  const unauthCreate = createDepositCreateHandler({
    supabaseAdmin: db,
    getOxaPayConfig: makeConfig,
    authenticateUser: async () => ({ authenticated: false, error: 'AUTHENTICATION_REQUIRED' }),
  });
  const r1 = createMockRes();
  await unauthCreate({ method: 'POST', body: { amount: 50 } }, r1);
  assert.equal(r1.result.statusCode, 401);

  // 10b. Authenticated Alice attempting to forge Bob's user_id -> 403
  const forgeCreate = createDepositCreateHandler({
    supabaseAdmin: db,
    getOxaPayConfig: makeConfig,
    authenticateUser: async () => ({
      authenticated: true,
      user: { id: '11111111-1111-4111-8111-111111111111', email: 'alice@example.com', wallet_balance: 50 },
    }),
  });
  const r2 = createMockRes();
  await forgeCreate({ method: 'POST', body: { amount: 50, user_id: '22222222-2222-4222-8222-222222222222' } }, r2);
  assert.equal(r2.result.statusCode, 403);
  assert.equal(r2.result.body.code, 'USER_MISMATCH');

  // 10c. Webhook confirmed email mismatch -> rejected
  await db.insertPendingDeposit({
    user_id: '11111111-1111-4111-8111-111111111111',
    user_email: 'alice@example.com',
    order_id: 'NXD-USERMIS-001',
    oxapay_track_id: '9001011',
    amount: 50,
    currency: 'USD',
    status: 'pending',
  });
  const wh = createOxaPayWebhookHandler({
    supabaseAdmin: db,
    getOxaPayConfig: makeConfig,
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          track_id: '9001011',
          type: 'invoice',
          status: 'Paid',
          amount: 50,
          currency: 'USD',
          order_id: 'NXD-USERMIS-001',
          email: 'attacker@evil.com',
        },
      }),
    }),
  });
  const wb = JSON.stringify({ track_id: '9001011', type: 'invoice', status: 'Paid', order_id: 'NXD-USERMIS-001' });
  await wh({ method: 'POST', headers: { hmac: signOxaPay(wb) }, rawBody: Buffer.from(wb) }, createMockRes());
  assert.equal(db.state.deposits.get('NXD-USERMIS-001').status, 'failed');
  assert.equal(db.state.deposits.get('NXD-USERMIS-001').failure_reason, 'USER_EMAIL_MISMATCH');
  assert.equal(db.state.profiles.get('11111111-1111-4111-8111-111111111111').wallet_balance, 50);
});

test('11. OxaPay API failure: marks pending deposit failed, returns 502, never leaks API key', async () => {
  const db = createMockSupabase();
  const createHandler = createDepositCreateHandler({
    supabaseAdmin: db,
    getOxaPayConfig: makeConfig,
    authenticateUser: async () => ({
      authenticated: true,
      user: { id: '11111111-1111-4111-8111-111111111111', email: 'alice@example.com', wallet_balance: 50 },
    }),
    generateOrderId: () => 'NXD-OXAFAIL-001',
    fetchImpl: async () => ({
      ok: false,
      status: 500,
      json: async () => ({ message: 'Upstream OxaPay outage' }),
    }),
  });

  const res = createMockRes();
  await createHandler({ method: 'POST', body: { amount: 100 } }, res);

  assert.equal(res.result.statusCode, 502);
  assert.equal(res.result.body.code, 'OXAPAY_API_FAILED');
  assert.equal(JSON.stringify(res.result.body).includes(TEST_MERCHANT_KEY), false);
  assert.equal(db.state.deposits.get('NXD-OXAFAIL-001').status, 'failed');
  assert.match(db.state.deposits.get('NXD-OXAFAIL-001').failure_reason, /Upstream OxaPay outage/);
});

test('12. Supabase atomic transaction failure: returns HTTP 500 for safe retry, wallet remains untouched', async () => {
  const db = createMockSupabase({ failAtomicRpc: true });
  await db.insertPendingDeposit({
    user_id: '11111111-1111-4111-8111-111111111111',
    user_email: 'alice@example.com',
    order_id: 'NXD-DBFAIL-001',
    oxapay_track_id: '9001012',
    amount: 100,
    currency: 'USD',
    status: 'pending',
  });

  const wh = createOxaPayWebhookHandler({
    supabaseAdmin: db,
    getOxaPayConfig: makeConfig,
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          track_id: '9001012',
          type: 'invoice',
          status: 'Paid',
          amount: 100,
          currency: 'USD',
          order_id: 'NXD-DBFAIL-001',
          email: 'alice@example.com',
          txs: [{ tx_hash: '0xdbfail_hash', network: 'BSC', currency: 'USDT', status: 'confirmed' }],
        },
      }),
    }),
  });

  const body = JSON.stringify({ track_id: '9001012', type: 'invoice', status: 'Paid', order_id: 'NXD-DBFAIL-001' });
  const res = createMockRes();
  await wh({ method: 'POST', headers: { hmac: signOxaPay(body) }, rawBody: Buffer.from(body) }, res);

  assert.equal(res.result.statusCode, 500);
  assert.equal(db.state.profiles.get('11111111-1111-4111-8111-111111111111').wallet_balance, 50);
  assert.equal(db.state.deposits.get('NXD-DBFAIL-001').status, 'pending');
  assert.equal(db.state.walletTransactions.length, 0);
});

test('13. Non-invoice callbacks (e.g., payout) are strictly ignored for wallet crediting', async () => {
  const db = createMockSupabase();
  const body = JSON.stringify({
    track_id: '9001013',
    type: 'payout',
    status: 'Paid',
    amount: 999,
    currency: 'USD',
    order_id: 'NXD-PAYOUT-TEST',
  });

  const wh = createOxaPayWebhookHandler({ supabaseAdmin: db, getOxaPayConfig: makeConfig });
  const res = createMockRes();
  await wh({ method: 'POST', headers: { hmac: signOxaPay(body) }, rawBody: Buffer.from(body) }, res);

  assert.equal(res.result.statusCode, 200);
  assert.equal(res.result.body, 'OK');
  assert.equal(db.state.walletTransactions.length, 0);
});

test('14. Supabase server client supports service_role mode, secret-gated RPC gateway mode, and fails closed when unconfigured', async () => {
  // 14a. Fail closed when neither serviceRoleKey nor rpcSecret is provided
  assert.throws(
    () => createSupabaseAdmin({ serviceRoleKey: '', rpcSecret: '' }),
    /SUPABASE_SERVICE_ROLE_KEY_NOT_CONFIGURED/
  );

  // 14b. RPC gateway mode routes through payment_server_rpc with p_secret
  let capturedUrl = '';
  let capturedBody = null;
  const rpcClient = createSupabaseAdmin({
    supabaseUrl: 'https://example.supabase.co',
    serviceRoleKey: '',
    rpcSecret: 'nxd_rpc_test_secret_value_for_unit_test_123456',
    anonKey: 'test-anon-key',
    fetchImpl: async (url, init) => {
      capturedUrl = url;
      capturedBody = JSON.parse(init.body);
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          ok: true,
          data: { id: '11111111-1111-4111-8111-111111111111', email: 'alice@example.com', wallet_balance: 75 },
        }),
      };
    },
  });

  assert.equal(rpcClient.mode, 'server_rpc_gateway');
  const prof = await rpcClient.getProfileByEmail('Alice@Example.com');
  assert.equal(capturedUrl, 'https://example.supabase.co/rest/v1/rpc/payment_server_rpc');
  assert.equal(capturedBody.p_action, 'get_profile_by_email');
  assert.equal(capturedBody.p_payload.email, 'alice@example.com');
  assert.equal(capturedBody.p_secret, 'nxd_rpc_test_secret_value_for_unit_test_123456');
  assert.equal(prof.wallet_balance, 75);

  // 14c. Service role mode takes priority when both are provided
  const srClient = createSupabaseAdmin({
    supabaseUrl: 'https://example.supabase.co',
    serviceRoleKey: 'test-service-role-key',
    rpcSecret: 'nxd_rpc_test_secret_value_for_unit_test_123456',
    fetchImpl: async () => ({ ok: true, status: 200, text: async () => '[]' }),
  });
  assert.equal(srClient.mode, 'service_role');
});

test('15. Zero-leak security hardening: CSRF origin block, secret redaction, fail-closed admin auth, and zero hardcoded secrets in source', async () => {
  // 15a. Cross-origin POST to /api/deposits/create rejected with 403
  const db = createMockSupabase();
  const createHandler = createDepositCreateHandler({
    supabaseAdmin: db,
    getOxaPayConfig: makeConfig,
    authenticateUser: async () => ({
      authenticated: true,
      user: { id: '11111111-1111-4111-8111-111111111111', email: 'alice@example.com', wallet_balance: 50 },
    }),
  });
  const evilRes = createMockRes();
  await createHandler(
    { method: 'POST', headers: { origin: 'https://evil-phishing-site.example' }, body: { amount: 100 } },
    evilRes
  );
  assert.equal(evilRes.result.statusCode, 403);
  assert.equal(evilRes.result.body.code, 'FORBIDDEN_ORIGIN');

  // 15b. Redaction strips merchant API key if echoed in upstream errors
  const redacted = redactSensitiveText(`Error with key ${TEST_MERCHANT_KEY} failed`, [TEST_MERCHANT_KEY]);
  assert.equal(redacted.includes(TEST_MERCHANT_KEY), false);
  assert.equal(redacted.includes('[REDACTED]'), true);

  // 15c. Admin credentials fail closed when server env vars are missing
  const prevEmail = process.env.ADMIN_EMAIL;
  const prevPass = process.env.ADMIN_PASSWORD;
  delete process.env.ADMIN_EMAIL;
  delete process.env.ADMIN_PASSWORD;
  try {
    assert.equal(verifyAdminCredentials('admin@nexatraders.io', 'anything'), false);
  } finally {
    if (prevEmail !== undefined) process.env.ADMIN_EMAIL = prevEmail;
    if (prevPass !== undefined) process.env.ADMIN_PASSWORD = prevPass;
  }

  // 15d. Scan frontend & API source directories to prove zero hardcoded secrets or public payment keys exist
  const rootDir = process.cwd();
  const scanDirs = [
    path.join(rootDir, 'artifacts', 'nexa-traders', 'src'),
    path.join(rootDir, 'artifacts', 'nexa-traders', 'api'),
    path.join(rootDir, 'api'),
  ];
  const forbiddenPatterns = [
    /re_[A-Za-z0-9_]{24,}/,
    /ghp_[A-Za-z0-9]{20,}/,
    /sb_secret_[A-Za-z0-9_-]{12,}/,
    /nxd_rpc_[a-f0-9]{32,}/,
    /ADMIN_PASSWORD\s*\|\|\s*['"][^'"]+['"]/,
    /NEXT_PUBLIC_OXAPAY/,
    /VITE_OXAPAY/,
    /VITE_RESEND_API_KEY/,
    /VITE_SUPABASE_SERVICE/,
    /merchant_api_key['"]?\s*[:=]\s*['"][A-Z0-9-]{16,}['"]/,
  ];

  function walkFiles(dir) {
    const out = [];
    if (!fs.existsSync(dir)) return out;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walkFiles(full));
      else if (/\.(ts|tsx|js|mjs|cjs|json)$/.test(entry.name)) out.push(full);
    }
    return out;
  }

  for (const dir of scanDirs) {
    for (const file of walkFiles(dir)) {
      const content = fs.readFileSync(file, 'utf8');
      for (const rx of forbiddenPatterns) {
        assert.equal(rx.test(content), false, `Forbidden secret pattern ${rx} found in ${file}`);
      }
    }
  }
});

test('16. Package activation enforces canonical plan pricing & atomically credits sponsor 10% direct referral income', async () => {
  // Canonical plan checks across all 6 tiers (30% monthly rate, 6 months, unlimited active slots)
  assert.equal(resolveCanonicalPlan('UnknownPlan', 100, null).valid, false);
  assert.equal(resolveCanonicalPlan('Rise', 10, null).valid, false);

  const spark = resolveCanonicalPlan('Spark', 100, null);
  assert.equal(spark.valid, true);
  assert.equal(spark.dailyRoi, 1.00);
  assert.equal(spark.totalRoiCap, 175);
  assert.equal(spark.durationDays, 180);

  const boost = resolveCanonicalPlan('Boost', 300, null);
  assert.equal(boost.valid, true);
  assert.equal(boost.dailyRoi, 3.00);
  assert.equal(boost.totalRoiCap, 540);

  const pulse = resolveCanonicalPlan('Pulse', 500, null);
  assert.equal(pulse.valid, true);
  assert.equal(pulse.dailyRoi, 5.10);
  assert.equal(pulse.totalRoiCap, 925);

  const riseWithRetiredPromo = resolveCanonicalPlan('Rise', 1000, 'CRYPTOEXPODUBAI');
  assert.equal(riseWithRetiredPromo.valid, true);
  assert.equal(riseWithRetiredPromo.dailyRoi, 10.50);
  assert.equal(riseWithRetiredPromo.totalRoiCap, 1900); // Retired promo grants 0% extra cap
  assert.equal(riseWithRetiredPromo.promoCode, null);

  const titan = resolveCanonicalPlan('Titan', 5000, null);
  assert.equal(titan.valid, true);
  assert.equal(titan.dailyRoi, 54.10);
  assert.equal(titan.totalRoiCap, 9750);

  const supreme = resolveCanonicalPlan('Supreme', 10000, null);
  assert.equal(supreme.valid, true);
  assert.equal(supreme.dailyRoi, 111.10);
  assert.equal(supreme.totalRoiCap, 20000);

  let capturedRpcArgs = null;
  const handler = createPackageActivateHandler({
    authenticateUser: async () => ({
      authenticated: true,
      user: { id: '22222222-2222-4222-8222-222222222222', email: 'bob@example.com', wallet_balance: 10200 },
    }),
    supabaseAdmin: {
      async activatePackageAtomic(args) {
        capturedRpcArgs = args;
        return {
          ok: true,
          idempotent: false,
          package: { id: args.packageId, package_name: args.packageName, amount: args.amount, daily_roi: args.dailyRoi, status: 'ACTIVE' },
          wallet_balance: 200,
          purchase_tx_id: 'tx-purchase-1',
          referral_credited: true,
          sponsor_email: 'alice@example.com',
          referral_bonus_amount: 175,
          referral_raw_amount: 1000,
          referral_lapsed_amount: 825,
          sponsor_new_balance: 225,
        };
      },
    },
  });

  const res = createMockRes();
  await handler({ method: 'POST', body: { planName: 'Supreme', amount: 10000, paymentMethod: 'WALLET' } }, res);
  assert.equal(res.result.statusCode, 200);
  assert.equal(res.result.body.ok, true);
  assert.equal(res.result.body.wallet_balance, 200);
  assert.equal(res.result.body.referral_credited, true);
  assert.equal(res.result.body.referral_bonus_amount, 175);
  assert.equal(res.result.body.referral_raw_amount, 1000);
  assert.equal(res.result.body.referral_lapsed_amount, 825);
  assert.equal(res.result.body.daily_roi_schedule, '04:00 AM UTC');
  assert.equal(capturedRpcArgs.userEmail, 'bob@example.com');
  assert.equal(capturedRpcArgs.amount, 10000);
  assert.equal(capturedRpcArgs.dailyRoi, 111.10);
  assert.equal(capturedRpcArgs.totalRoiCap, 20000);
});

test('17. Daily ROI distribution enforces 04:00 AM UTC schedule and blocks unauthorized calls', async () => {
  // Unauthorized request -> 401
  const unauthHandler = createDistributeDailyRoiHandler({
    authorize: () => ({ authorized: false }),
    supabaseAdmin: { async distributeDailyRoiAtomic() { throw new Error('Should not execute'); } },
  });
  const rUnauth = createMockRes();
  await unauthHandler({ method: 'GET', headers: {}, query: {} }, rUnauth);
  assert.equal(rUnauth.result.statusCode, 401);

  // Authorized cron trigger -> 200 with 04:00 AM UTC schedule
  let capturedDate = null;
  const cronHandler = createDistributeDailyRoiHandler({
    authorize: () => ({ authorized: true, source: 'vercel_cron' }),
    supabaseAdmin: {
      async distributeDailyRoiAtomic({ targetDate, triggerSource }) {
        capturedDate = targetDate;
        return {
          ok: true,
          dateUtc: targetDate,
          scheduledWindow: '04:00 AM UTC',
          activePackagesChecked: 1,
          creditedCount: 1,
          skippedCount: 0,
          totalCreditedUsd: 10.83,
          details: [{ pkgId: 'PKG-1', userEmail: 'bob@example.com', amountCredited: 10.83, status: 'CREDITED' }],
          triggerSource,
        };
      },
    },
  });
  const rOk = createMockRes();
  await cronHandler({ method: 'GET', headers: { 'x-vercel-cron': '1' }, query: { date: '2026-12-28' } }, rOk);
  assert.equal(rOk.result.statusCode, 200);
  assert.equal(rOk.result.body.success, true);
  assert.equal(rOk.result.body.scheduledWindow, '04:00 AM UTC');
  assert.equal(rOk.result.body.totalCreditedUsd, 10.83);
  assert.equal(capturedDate, '2026-12-28');
});

test('18. Scheduled automation retry recovery & read-only DB health check authentication', async () => {
  // 18a. Daily ROI handler retries cleanly after transient error without duplicating payouts
  let attempts = 0;
  const retryHandler = createDistributeDailyRoiHandler({
    authorize: () => ({ authorized: true, source: 'vercel_cron' }),
    maxAttempts: 3,
    retryDelayMs: 0,
    supabaseAdmin: {
      async distributeDailyRoiAtomic({ targetDate }) {
        attempts++;
        if (attempts < 2) throw new Error('TRANSIENT_NETWORK_BLIP');
        return {
          ok: true,
          dateUtc: targetDate,
          scheduledWindow: '04:00 AM UTC',
          activePackagesChecked: 2,
          creditedCount: 2,
          skippedCount: 0,
          totalCreditedUsd: 11.86,
          details: [],
        };
      },
    },
  });
  const rRetry = createMockRes();
  await retryHandler({ method: 'GET', headers: {}, query: { date: '2026-12-29' } }, rRetry);
  assert.equal(rRetry.result.statusCode, 200);
  assert.equal(rRetry.result.body.attemptCount, 2);
  assert.equal(attempts, 2);

  // 18b. Read-only /api/health-db rejects unauthorized (401), returns 200 when healthy, 503 when DB down
  const healthOk = createHealthDbHandler({
    expectedSecret: 'test-health-secret-value-12345',
    retryDelayMs: 0,
    supabaseAdmin: {
      async getDbHealthReadonly() {
        return {
          ok: true,
          probe: 1,
          healthCheck: { id: 1, status: 'active' },
          cronJobs: [{ jobname: 'nexa-daily-roi-0400-utc', schedule: '0 4 * * *', active: true }],
          recentLogs: [],
        };
      },
    },
  });

  const hUnauth = createMockRes();
  await healthOk({ method: 'GET', headers: {} }, hUnauth);
  assert.equal(hUnauth.result.statusCode, 401);

  const hAuth = createMockRes();
  await healthOk({ method: 'GET', headers: { authorization: 'Bearer test-health-secret-value-12345' } }, hAuth);
  assert.equal(hAuth.result.statusCode, 200);
  assert.equal(hAuth.result.body.database, 'connected');
  assert.equal(hAuth.result.body.readOnly, true);

  const healthDown = createHealthDbHandler({
    expectedSecret: 'test-health-secret-value-12345',
    retryDelayMs: 0,
    supabaseAdmin: {
      async getDbHealthReadonly() {
        throw new Error('CONNECTION_REFUSED');
      },
    },
  });
  const hDown = createMockRes();
  await healthDown({ method: 'GET', headers: { authorization: 'Bearer test-health-secret-value-12345' } }, hDown);
  assert.equal(hDown.result.statusCode, 503);
  assert.equal(hDown.result.body.database, 'unreachable');
});

test('19. User data API: strict session auth, cross-user isolation, CSRF & anti-tampering', async () => {
  let capturedUpdatePayload = null;
  let capturedWithdrawalPayload = null;
  const mockDb = {
    async publicCheckAccountExists(email) {
      return email === 'alice@example.com' ? { exists: true, full_name: 'Alice' } : { exists: false, full_name: null };
    },
    async publicLookupReferralCode(code) {
      return code === 'NEXA1234' ? { referral_code: 'NEXA1234', full_name: 'Alice', email: 'alice@example.com' } : null;
    },
    async getProfileByEmail(email) {
      return { id: '11111111-1111-4111-8111-111111111111', email, full_name: 'Alice', wallet_balance: 100 };
    },
    async userGetPackages(authEmail, memberEmail) {
      if (memberEmail && memberEmail === 'stranger@example.com') {
        return { ok: false, error: 'FORBIDDEN_CROSS_USER_ACCESS' };
      }
      return { ok: true, data: [{ id: 'PKG-1', user_email: authEmail, amount: 100 }] };
    },
    async userUpdateProfileSafe(authEmail, fields) {
      capturedUpdatePayload = { authEmail, ...fields };
      return { id: '11111111-1111-4111-8111-111111111111', email: authEmail, full_name: fields.fullName || 'Alice', wallet_balance: 100 };
    },
    async userRequestWithdrawal(authEmail, payload) {
      capturedWithdrawalPayload = { authEmail, ...payload };
      return { ok: true, wallet_balance: 80, transaction: { id: 'tx-uuid-1', amount: -20, status: 'PENDING' } };
    },
  };

  // 19a. Unauthenticated user cannot read profile, packages, transactions, or submit withdrawal
  const unauthHandler = createUserDataHandler({
    supabaseAdmin: mockDb,
    authenticateUser: async () => ({ authenticated: false, error: 'AUTHENTICATION_REQUIRED' }),
  });

  const rUnauthProfile = createMockRes();
  await unauthHandler({ method: 'GET', query: { action: 'profile' }, headers: {} }, rUnauthProfile);
  assert.equal(rUnauthProfile.result.statusCode, 401);

  const rUnauthWithdraw = createMockRes();
  await unauthHandler({ method: 'POST', headers: { host: 'www.nexatraders.io', origin: 'https://www.nexatraders.io' }, body: { action: 'request_withdrawal', amount: 20, walletAddress: '0x1234567890abcdef' } }, rUnauthWithdraw);
  assert.equal(rUnauthWithdraw.result.statusCode, 401);

  // 19b. Minimal public check_account returns ONLY exists + full_name (never wallet_balance)
  const rPublic = createMockRes();
  await unauthHandler({ method: 'GET', query: { action: 'check_account', email: 'alice@example.com' }, headers: {} }, rPublic);
  assert.equal(rPublic.result.statusCode, 200);
  assert.equal(rPublic.result.body.exists, true);
  assert.equal(rPublic.result.body.wallet_balance, undefined);

  // 19c. Authenticated Alice blocked from reading stranger's packages (403)
  const aliceHandler = createUserDataHandler({
    supabaseAdmin: mockDb,
    authenticateUser: async () => ({ authenticated: true, user: { id: '11111111-1111-4111-8111-111111111111', email: 'alice@example.com' } }),
  });
  const rCrossUser = createMockRes();
  await aliceHandler({ method: 'GET', query: { action: 'packages', member_email: 'stranger@example.com' }, headers: {} }, rCrossUser);
  assert.equal(rCrossUser.result.statusCode, 403);
  assert.equal(rCrossUser.result.body.code, 'FORBIDDEN_CROSS_USER_ACCESS');

  // 19d. Cross-site CSRF POST rejected (403)
  const rCsrf = createMockRes();
  await aliceHandler({ method: 'POST', headers: { host: 'www.nexatraders.io', origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' }, body: { action: 'update_profile', fullName: 'Hacked' } }, rCsrf);
  assert.equal(rCsrf.result.statusCode, 403);

  // 19e. Forged wallet_balance / email in update_profile is stripped; only authEmail + fullName/avatarUrl passed
  const rUpdate = createMockRes();
  await aliceHandler({
    method: 'POST',
    headers: { host: 'www.nexatraders.io', origin: 'https://www.nexatraders.io' },
    body: { action: 'update_profile', email: 'bob@example.com', wallet_balance: 999999, kyc_status: 'APPROVED', fullName: 'Alice Updated' },
  }, rUpdate);
  assert.equal(rUpdate.result.statusCode, 200);
  assert.equal(capturedUpdatePayload.authEmail, 'alice@example.com');
  assert.equal(capturedUpdatePayload.fullName, 'Alice Updated');
  assert.equal('wallet_balance' in capturedUpdatePayload, false);

  // 19f. Withdrawal binds to authenticated Alice (never forged email) and enforces >= $15 minimum
  const rWithdrawLow = createMockRes();
  await aliceHandler({
    method: 'POST',
    headers: { host: 'www.nexatraders.io', origin: 'https://www.nexatraders.io' },
    body: { action: 'request_withdrawal', amount: 5, walletAddress: '0x1234567890abcdef' },
  }, rWithdrawLow);
  assert.equal(rWithdrawLow.result.statusCode, 400);

  const rWithdrawOk = createMockRes();
  await aliceHandler({
    method: 'POST',
    headers: { host: 'www.nexatraders.io', origin: 'https://www.nexatraders.io' },
    body: { action: 'request_withdrawal', user_email: 'bob@example.com', amount: 20, walletAddress: '0x1234567890abcdef' },
  }, rWithdrawOk);
  assert.equal(rWithdrawOk.result.statusCode, 200);
  assert.equal(capturedWithdrawalPayload.authEmail, 'alice@example.com');
  assert.equal(rWithdrawOk.result.body.wallet_balance, 80);
});

test('20. Admin data API: server-side admin cookie enforcement, CSRF & atomic mutations', async () => {
  let capturedAdminAction = null;
  const mockDb = {
    async adminGetDashboardBundle() {
      return { ok: true, users: [{ email: 'alice@example.com' }], transactions: [], packages: [], kyc: [], audit_logs: [] };
    },
    async adminUpdateWithdrawal(payload) {
      capturedAdminAction = payload;
      return { ok: true, refunded_amount: 20, wallet_balance: 100 };
    },
  };

  // 20a. Unauthenticated caller blocked with 401
  const unauthAdmin = createAdminDepositsHandler({
    supabaseAdmin: mockDb,
    authenticateAdmin: () => ({ authenticated: false, error: 'ADMIN_AUTH_REQUIRED' }),
  });
  const rUnauth = createMockRes();
  await unauthAdmin({ method: 'GET', url: '/api/admin/data?action=bundle', query: { scope: 'admin_data', action: 'bundle' }, headers: {} }, rUnauth);
  assert.equal(rUnauth.result.statusCode, 401);

  // 20b. Authenticated admin succeeds and uses verified cookie email (ignoring spoofed body adminEmail)
  const authAdmin = createAdminDepositsHandler({
    supabaseAdmin: mockDb,
    authenticateAdmin: () => ({ authenticated: true, admin: { email: 'admin@nexatraders.io' } }),
  });
  const rBundle = createMockRes();
  await authAdmin({ method: 'GET', url: '/api/admin/data?action=bundle', query: { scope: 'admin_data', action: 'bundle' }, headers: {} }, rBundle);
  assert.equal(rBundle.result.statusCode, 200);
  assert.equal(rBundle.result.body.users.length, 1);

  const rMutate = createMockRes();
  await authAdmin({
    method: 'POST',
    url: '/api/admin/data',
    query: { scope: 'admin_data' },
    headers: { host: 'www.nexatraders.io', origin: 'https://www.nexatraders.io' },
    body: { action: 'update_withdrawal', txId: 'tx-1', status: 'REJECTED', userEmail: 'alice@example.com', amount: 20, adminEmail: 'spoofed@evil.com' },
  }, rMutate);
  assert.equal(rMutate.result.statusCode, 200);
  assert.equal(capturedAdminAction.adminEmail, 'admin@nexatraders.io');

  // 20c. Cross-site CSRF POST to admin endpoint blocked (403)
  const rAdminCsrf = createMockRes();
  await authAdmin({
    method: 'POST',
    url: '/api/admin/data',
    query: { scope: 'admin_data' },
    headers: { host: 'www.nexatraders.io', origin: 'https://evil.example' },
    body: { action: 'update_withdrawal', txId: 'tx-1', status: 'COMPLETED' },
  }, rAdminCsrf);
  assert.equal(rAdminCsrf.result.statusCode, 403);
});

test('21. Tiered direct referral income: 7% for $100/$300/$500 and 10% for $1,000/$5,000/$10,000 (hidden from UI)', async () => {
  // 7% tier (< $1,000)
  assert.equal(getDirectReferralRate(100), 0.07);
  assert.equal(getDirectReferralRate(300), 0.07);
  assert.equal(getDirectReferralRate(500), 0.07);
  assert.equal(Math.round(100 * getDirectReferralRate(100) * 100) / 100, 7);
  assert.equal(Math.round(300 * getDirectReferralRate(300) * 100) / 100, 21);
  assert.equal(Math.round(500 * getDirectReferralRate(500) * 100) / 100, 35);

  // 10% tier (>= $1,000)
  assert.equal(getDirectReferralRate(1000), 0.10);
  assert.equal(getDirectReferralRate(5000), 0.10);
  assert.equal(getDirectReferralRate(10000), 0.10);
  assert.equal(Math.round(1000 * getDirectReferralRate(1000) * 100) / 100, 100);
  assert.equal(Math.round(5000 * getDirectReferralRate(5000) * 100) / 100, 500);
  assert.equal(Math.round(10000 * getDirectReferralRate(10000) * 100) / 100, 1000);

  // Verify no referral percentage rates are displayed in user-facing frontend code
  const uiFiles = [
    path.resolve('artifacts/nexa-traders/src/App.tsx'),
    path.resolve('artifacts/nexa-traders/src/components/UserDashboard.tsx'),
    path.resolve('artifacts/nexa-traders/src/data/content.ts'),
  ];
  for (const f of uiFiles) {
    const src = fs.readFileSync(f, 'utf8');
    assert.equal(/10%\s*(direct|bonus|referral)/i.test(src), false, `Found exposed 10% referral text in ${f}`);
    assert.equal(/7%\s*(direct|bonus|referral)/i.test(src), false, `Found exposed 7% referral text in ${f}`);
  }
});

test('22. Forgot Password & Password Auth: OTP purpose isolation, scrypt reset, old password rejected, new password works', async () => {
  const prevSecret = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = 'test-session-secret-for-password-reset-suite-123456';
  try {
    const userStore = new Map([
      [
        'alice@example.com',
        {
          id: '11111111-1111-4111-8111-111111111111',
          email: 'alice@example.com',
          full_name: 'Alice',
          wallet_balance: 250,
          referral_code: 'NEXA1234',
          password_hash: hashPassword('OldPass123'),
        },
      ],
      [
        'legacy@example.com',
        {
          id: '33333333-3333-4333-8333-333333333333',
          email: 'legacy@example.com',
          full_name: 'Legacy User',
          wallet_balance: 50,
          referral_code: 'NEXA9999',
          password_hash: null,
        },
      ],
    ]);

    const mockDb = {
      async authGetCredentialsByEmail(email) {
        return userStore.get(email.toLowerCase()) || null;
      },
      async authUpdatePasswordHash(email, newHash) {
        const u = userStore.get(email.toLowerCase());
        if (!u) return { ok: false, error: 'USER_PROFILE_NOT_FOUND' };
        u.password_hash = newHash;
        return { ok: true, data: { ...u, password_hash: undefined } };
      },
      async upsertProfile({ email, passwordHash }) {
        const u = userStore.get(email.toLowerCase());
        if (u && !u.password_hash && passwordHash) {
          u.password_hash = passwordHash;
        }
        return u;
      },
    };

    const handler = createVerifyOtpHandler({ supabaseAdmin: mockDb });
    const sameOriginHeaders = { host: 'www.nexatraders.io', origin: 'https://www.nexatraders.io' };

    // 22a. Wrong password rejected on check_login
    const rWrong = createMockRes();
    await handler({ method: 'POST', headers: sameOriginHeaders, body: { action: 'check_login', email: 'alice@example.com', password: 'WrongPassword' } }, rWrong);
    assert.equal(rWrong.result.statusCode, 401);
    assert.equal(rWrong.result.body.code, 'INVALID_PASSWORD');

    // 22b. Correct old password passes check_login
    const rOldOk = createMockRes();
    await handler({ method: 'POST', headers: sameOriginHeaders, body: { action: 'check_login', email: 'alice@example.com', password: 'OldPass123' } }, rOldOk);
    assert.equal(rOldOk.result.statusCode, 200);
    assert.equal(rOldOk.result.body.ok, true);

    // 22c. Login OTP token cannot be replayed for password reset
    const loginOtpToken = createOtpChallenge({ email: 'alice@example.com', otpCode: '123456', purpose: 'auth' });
    const rWrongPurpose = createMockRes();
    await handler({ method: 'POST', headers: sameOriginHeaders, body: { action: 'verify_reset_otp', email: 'alice@example.com', otpCode: '123456', otpToken: loginOtpToken } }, rWrongPurpose);
    assert.equal(rWrongPurpose.result.statusCode, 401);
    assert.equal(rWrongPurpose.result.body.code, 'OTP_PURPOSE_MISMATCH');

    // 22d. Valid reset_password OTP issues resetToken
    const resetOtpToken = createOtpChallenge({ email: 'alice@example.com', otpCode: '654321', purpose: 'reset_password' });
    const rResetOtpOk = createMockRes();
    await handler({ method: 'POST', headers: sameOriginHeaders, body: { action: 'verify_reset_otp', email: 'alice@example.com', otpCode: '654321', otpToken: resetOtpToken } }, rResetOtpOk);
    assert.equal(rResetOtpOk.result.statusCode, 200);
    assert.equal(rResetOtpOk.result.body.ok, true);
    const resetToken = rResetOtpOk.result.body.resetToken;
    assert.ok(resetToken && resetToken.includes('.'));

    // 22e. Update password using verified resetToken
    const rUpdatePwd = createMockRes();
    await handler({ method: 'POST', headers: sameOriginHeaders, body: { action: 'reset_password', email: 'alice@example.com', resetToken, newPassword: 'NewSecurePass99!' } }, rUpdatePwd);
    assert.equal(rUpdatePwd.result.statusCode, 200);
    assert.equal(rUpdatePwd.result.body.ok, true);
    assert.equal(verifyPasswordHash('NewSecurePass99!', userStore.get('alice@example.com').password_hash), true);

    // 22f. Old password is now REJECTED, and new password SUCCEEDS!
    const rOldRejected = createMockRes();
    await handler({ method: 'POST', headers: sameOriginHeaders, body: { action: 'check_login', email: 'alice@example.com', password: 'OldPass123' } }, rOldRejected);
    assert.equal(rOldRejected.result.statusCode, 401);

    const rNewAccepted = createMockRes();
    await handler({ method: 'POST', headers: sameOriginHeaders, body: { action: 'check_login', email: 'alice@example.com', password: 'NewSecurePass99!' } }, rNewAccepted);
    assert.equal(rNewAccepted.result.statusCode, 200);

    // 22g. Legacy user without stored password_hash can still pass check_login and auto-migrates hash on OTP verify
    const rLegacy = createMockRes();
    await handler({ method: 'POST', headers: sameOriginHeaders, body: { action: 'check_login', email: 'legacy@example.com', password: 'LegacyFirstPass1' } }, rLegacy);
    assert.equal(rLegacy.result.statusCode, 200);
    assert.equal(rLegacy.result.body.legacy_password_migration, true);
  } finally {
    if (prevSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = prevSecret;
  }
});
