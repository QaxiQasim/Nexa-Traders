// Server-side Supabase Service Role client for OxaPay deposit & wallet operations.
// Strictly uses SUPABASE_SERVICE_ROLE_KEY on the server; never exposed to browser.

const DEFAULT_SUPABASE_URL = 'https://lgveupchdsgzoyumrofj.supabase.co';

export function createSupabaseAdmin(options = {}) {
  const supabaseUrl = (
    options.supabaseUrl ||
    process.env.SUPABASE_URL ||
    DEFAULT_SUPABASE_URL
  ).replace(/\/+$/, '');
  const serviceRoleKey = (
    options.serviceRoleKey ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    ''
  ).trim();
  const fetchImpl = options.fetchImpl || globalThis.fetch;

  if (!serviceRoleKey) {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY_NOT_CONFIGURED');
  }

  const baseHeaders = {
    apikey: serviceRoleKey,
    Authorization: `Bearer ${serviceRoleKey}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
    Prefer: 'return=representation',
  };

  async function request(path, init = {}) {
    const res = await fetchImpl(`${supabaseUrl}${path}`, {
      ...init,
      headers: {
        ...baseHeaders,
        ...(init.headers || {}),
      },
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = { raw: text };
    }
    return { ok: res.ok, status: res.status, data: json };
  }

  return {
    async verifySupabaseJwt(jwt) {
      try {
        const res = await fetchImpl(`${supabaseUrl}/auth/v1/user`, {
          method: 'GET',
          headers: {
            apikey: serviceRoleKey,
            Authorization: `Bearer ${jwt}`,
          },
        });
        if (!res.ok) return null;
        return await res.json();
      } catch {
        return null;
      }
    },

    async getProfileById(userId) {
      const res = await request(`/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}&limit=1`, {
        method: 'GET',
      });
      if (!res.ok || !Array.isArray(res.data) || res.data.length === 0) return null;
      return res.data[0];
    },

    async getProfileByEmail(email) {
      const clean = String(email || '').trim().toLowerCase();
      if (!clean) return null;
      const res = await request(`/rest/v1/profiles?email=ilike.${encodeURIComponent(clean)}&limit=1`, {
        method: 'GET',
      });
      if (!res.ok || !Array.isArray(res.data) || res.data.length === 0) return null;
      return res.data[0];
    },

    async upsertProfile({ email, fullName, sponsorEmail, sponsorCode }) {
      const clean = String(email || '').trim().toLowerCase();
      const existing = await this.getProfileByEmail(clean);
      if (existing) return existing;

      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      let code = 'NEXA';
      for (let i = 0; i < 4; i++) code += chars[Math.floor(Math.random() * chars.length)];

      const res = await request('/rest/v1/profiles', {
        method: 'POST',
        body: JSON.stringify({
          email: clean,
          full_name: fullName || clean.split('@')[0],
          wallet_balance: 0,
          referral_code: code,
          sponsor_email: sponsorEmail || null,
          sponsor_code: sponsorCode || null,
          created_at: new Date().toISOString(),
        }),
      });
      if (!res.ok) {
        throw new Error(`PROFILE_CREATE_FAILED_${res.status}`);
      }
      return Array.isArray(res.data) ? res.data[0] : res.data;
    },

    async insertPendingDeposit(record) {
      const res = await request('/rest/v1/deposits', {
        method: 'POST',
        body: JSON.stringify(record),
      });
      if (!res.ok) {
        throw new Error(`DEPOSIT_INSERT_FAILED_${res.status}`);
      }
      return Array.isArray(res.data) ? res.data[0] : res.data;
    },

    async updateDepositByOrderId(orderId, patch) {
      const res = await request(`/rest/v1/deposits?order_id=eq.${encodeURIComponent(orderId)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          ...patch,
          updated_at: new Date().toISOString(),
        }),
      });
      if (!res.ok) {
        throw new Error(`DEPOSIT_UPDATE_FAILED_${res.status}`);
      }
      return Array.isArray(res.data) ? res.data[0] : res.data;
    },

    async getDepositByOrderId(orderId) {
      const res = await request(`/rest/v1/deposits?order_id=eq.${encodeURIComponent(orderId)}&limit=1`, {
        method: 'GET',
      });
      if (!res.ok || !Array.isArray(res.data) || res.data.length === 0) return null;
      return res.data[0];
    },

    async getDepositByTrackId(trackId) {
      const res = await request(`/rest/v1/deposits?oxapay_track_id=eq.${encodeURIComponent(String(trackId))}&limit=1`, {
        method: 'GET',
      });
      if (!res.ok || !Array.isArray(res.data) || res.data.length === 0) return null;
      return res.data[0];
    },

    async listDepositsForUser(userId) {
      const res = await request(
        `/rest/v1/deposits?select=id,order_id,oxapay_track_id,tx_hash,amount,currency,to_currency,paid_currency,network,gateway_fee,net_amount,status,payment_url,expires_at,created_at,confirmed_at,failure_reason&user_id=eq.${encodeURIComponent(userId)}&order=created_at.desc&limit=200`,
        { method: 'GET' }
      );
      if (!res.ok) {
        throw new Error(`DEPOSIT_LIST_FAILED_${res.status}`);
      }
      return Array.isArray(res.data) ? res.data : [];
    },

    async listAllDepositsForAdmin() {
      const res = await request(
        '/rest/v1/deposits?select=id,user_id,user_email,order_id,oxapay_track_id,tx_hash,amount,currency,to_currency,paid_currency,network,gateway_fee,net_amount,status,payment_url,expires_at,created_at,updated_at,confirmed_at,failure_reason,admin_reviewed,admin_review_note,admin_reviewed_at,admin_reviewed_by&order=created_at.desc&limit=1000',
        { method: 'GET' }
      );
      if (!res.ok) {
        throw new Error(`ADMIN_DEPOSIT_LIST_FAILED_${res.status}`);
      }
      return Array.isArray(res.data) ? res.data : [];
    },

    async recordWebhookEvent(eventRow) {
      const res = await request('/rest/v1/payment_webhook_events', {
        method: 'POST',
        headers: {
          Prefer: 'return=representation',
        },
        body: JSON.stringify(eventRow),
      });
      if (res.status === 409) {
        return { duplicate: true, row: null };
      }
      if (!res.ok) {
        // Postgres unique violation via PostgREST may return 409 or 400 with code 23505
        if (res.data?.code === '23505') {
          return { duplicate: true, row: null };
        }
        throw new Error(`WEBHOOK_EVENT_INSERT_FAILED_${res.status}`);
      }
      return { duplicate: false, row: Array.isArray(res.data) ? res.data[0] : res.data };
    },

    async updateWebhookEvent(eventKey, patch) {
      await request(`/rest/v1/payment_webhook_events?event_key=eq.${encodeURIComponent(eventKey)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          ...patch,
          processed_at: new Date().toISOString(),
        }),
      });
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
      const res = await request('/rest/v1/rpc/confirm_oxapay_deposit', {
        method: 'POST',
        body: JSON.stringify({
          p_order_id: orderId,
          p_track_id: trackId ? String(trackId) : null,
          p_tx_hash: txHash || null,
          p_network: network || null,
          p_paid_currency: paidCurrency || null,
          p_gross_amount: grossAmount,
          p_gateway_fee: gatewayFee,
          p_net_amount: netAmount,
          p_webhook_payload: webhookPayload || {},
        }),
      });
      if (!res.ok) {
        throw new Error(`CONFIRM_DEPOSIT_RPC_FAILED_${res.status}`);
      }
      return res.data;
    },

    async updateDepositAdminReview(depositId, { reviewed, note, adminEmail }) {
      const res = await request(`/rest/v1/deposits?id=eq.${encodeURIComponent(depositId)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          admin_reviewed: Boolean(reviewed),
          admin_review_note: note ? String(note).trim().slice(0, 500) : null,
          admin_reviewed_at: new Date().toISOString(),
          admin_reviewed_by: adminEmail || 'admin',
          updated_at: new Date().toISOString(),
        }),
      });
      if (!res.ok) {
        throw new Error(`ADMIN_REVIEW_UPDATE_FAILED_${res.status}`);
      }
      return Array.isArray(res.data) ? res.data[0] : res.data;
    },
  };
}
