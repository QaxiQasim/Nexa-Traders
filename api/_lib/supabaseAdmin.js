// Server-side Supabase Payment Database client for OxaPay deposit & wallet operations.
// Priority 1: Native Supabase Service Role REST/RPC (when SUPABASE_SERVICE_ROLE_KEY is configured).
// Priority 2: Secret-authenticated SECURITY DEFINER RPC gateway (PAYMENT_DB_RPC_SECRET)
//             while keeping RLS enabled and REVOKE ALL on all payment tables.
// Strictly server-only; never exposed to browser or NEXT_PUBLIC_ variables.

const DEFAULT_SUPABASE_URL = 'https://lgveupchdsgzoyumrofj.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY = 'sb_publishable_hLwz5RxhL_olEQNyc2zRCg_vVFSg4EN';

export function createSupabaseAdmin(options = {}) {
  const supabaseUrl = (
    options.supabaseUrl ||
    process.env.SUPABASE_URL ||
    DEFAULT_SUPABASE_URL
  ).replace(/\/+$/, '');

  const serviceRoleKey = (
    options.serviceRoleKey !== undefined
      ? options.serviceRoleKey
      : (process.env.SUPABASE_SERVICE_ROLE_KEY || '')
  ).trim();

  const rpcSecret = (
    options.rpcSecret !== undefined
      ? options.rpcSecret
      : (process.env.PAYMENT_DB_RPC_SECRET || '')
  ).trim();

  const anonKey = (
    options.anonKey ||
    process.env.SUPABASE_ANON_KEY ||
    DEFAULT_SUPABASE_ANON_KEY
  ).trim();

  const fetchImpl = options.fetchImpl || globalThis.fetch;

  if (!serviceRoleKey && !rpcSecret) {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY_NOT_CONFIGURED');
  }

  const useServiceRole = Boolean(serviceRoleKey);
  const authApiKey = useServiceRole ? serviceRoleKey : anonKey;

  const serviceRoleHeaders = {
    apikey: serviceRoleKey,
    Authorization: `Bearer ${serviceRoleKey}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
    Prefer: 'return=representation',
  };

  async function requestServiceRole(path, init = {}) {
    const res = await fetchImpl(`${supabaseUrl}${path}`, {
      ...init,
      headers: {
        ...serviceRoleHeaders,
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

  async function callPaymentRpc(action, payload = {}) {
    const res = await fetchImpl(`${supabaseUrl}/rest/v1/rpc/payment_server_rpc`, {
      method: 'POST',
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${anonKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        p_secret: rpcSecret,
        p_action: action,
        p_payload: payload,
      }),
    });

    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = { raw: text };
    }

    if (!res.ok) {
      const code = json?.code || res.status;
      throw new Error(`PAYMENT_RPC_${action.toUpperCase()}_FAILED_${code}`);
    }
    return json;
  }

  return {
    mode: useServiceRole ? 'service_role' : 'server_rpc_gateway',

    async verifySupabaseJwt(jwt) {
      try {
        const res = await fetchImpl(`${supabaseUrl}/auth/v1/user`, {
          method: 'GET',
          headers: {
            apikey: authApiKey,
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
      if (!useServiceRole) {
        const result = await callPaymentRpc('get_profile_by_id', { user_id: userId });
        return result?.data || null;
      }
      const res = await requestServiceRole(`/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}&limit=1`, {
        method: 'GET',
      });
      if (!res.ok || !Array.isArray(res.data) || res.data.length === 0) return null;
      return res.data[0];
    },

    async getProfileByEmail(email) {
      const clean = String(email || '').trim().toLowerCase();
      if (!clean) return null;
      if (!useServiceRole) {
        const result = await callPaymentRpc('get_profile_by_email', { email: clean });
        return result?.data || null;
      }
      const res = await requestServiceRole(`/rest/v1/profiles?email=ilike.${encodeURIComponent(clean)}&limit=1`, {
        method: 'GET',
      });
      if (!res.ok || !Array.isArray(res.data) || res.data.length === 0) return null;
      return res.data[0];
    },

    async upsertProfile({ email, fullName, sponsorEmail, sponsorCode }) {
      const clean = String(email || '').trim().toLowerCase();
      if (!useServiceRole) {
        const result = await callPaymentRpc('upsert_profile', {
          email: clean,
          full_name: fullName || clean.split('@')[0],
          sponsor_email: sponsorEmail || null,
          sponsor_code: sponsorCode || null,
        });
        if (!result?.ok || !result?.data) {
          throw new Error(`PROFILE_CREATE_FAILED_${result?.error || 'RPC'}`);
        }
        return result.data;
      }

      const existing = await this.getProfileByEmail(clean);
      if (existing) return existing;

      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      let code = 'NEXA';
      for (let i = 0; i < 4; i++) code += chars[Math.floor(Math.random() * chars.length)];

      const res = await requestServiceRole('/rest/v1/profiles', {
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
      if (!useServiceRole) {
        const result = await callPaymentRpc('insert_pending_deposit', record);
        if (!result?.ok || !result?.data) {
          throw new Error(`DEPOSIT_INSERT_FAILED_${result?.error || 'RPC'}`);
        }
        return result.data;
      }
      const res = await requestServiceRole('/rest/v1/deposits', {
        method: 'POST',
        body: JSON.stringify(record),
      });
      if (!res.ok) {
        throw new Error(`DEPOSIT_INSERT_FAILED_${res.status}`);
      }
      return Array.isArray(res.data) ? res.data[0] : res.data;
    },

    async updateDepositByOrderId(orderId, patch) {
      if (!useServiceRole) {
        const result = await callPaymentRpc('update_deposit_by_order_id', {
          order_id: orderId,
          ...patch,
        });
        return result?.data || null;
      }
      const res = await requestServiceRole(`/rest/v1/deposits?order_id=eq.${encodeURIComponent(orderId)}`, {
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
      if (!useServiceRole) {
        const result = await callPaymentRpc('get_deposit_by_order_id', { order_id: orderId });
        return result?.data || null;
      }
      const res = await requestServiceRole(`/rest/v1/deposits?order_id=eq.${encodeURIComponent(orderId)}&limit=1`, {
        method: 'GET',
      });
      if (!res.ok || !Array.isArray(res.data) || res.data.length === 0) return null;
      return res.data[0];
    },

    async getDepositByTrackId(trackId) {
      if (!useServiceRole) {
        const result = await callPaymentRpc('get_deposit_by_track_id', { track_id: String(trackId) });
        return result?.data || null;
      }
      const res = await requestServiceRole(`/rest/v1/deposits?oxapay_track_id=eq.${encodeURIComponent(String(trackId))}&limit=1`, {
        method: 'GET',
      });
      if (!res.ok || !Array.isArray(res.data) || res.data.length === 0) return null;
      return res.data[0];
    },

    async listDepositsForUser(userId) {
      if (!useServiceRole) {
        const result = await callPaymentRpc('list_deposits_for_user', { user_id: userId });
        return Array.isArray(result?.data) ? result.data : [];
      }
      const res = await requestServiceRole(
        `/rest/v1/deposits?select=id,order_id,oxapay_track_id,tx_hash,amount,currency,to_currency,paid_currency,network,gateway_fee,net_amount,status,payment_url,expires_at,created_at,confirmed_at,failure_reason&user_id=eq.${encodeURIComponent(userId)}&order=created_at.desc&limit=200`,
        { method: 'GET' }
      );
      if (!res.ok) {
        throw new Error(`DEPOSIT_LIST_FAILED_${res.status}`);
      }
      return Array.isArray(res.data) ? res.data : [];
    },

    async listAllDepositsForAdmin() {
      if (!useServiceRole) {
        const result = await callPaymentRpc('list_all_deposits_for_admin', {});
        return Array.isArray(result?.data) ? result.data : [];
      }
      const res = await requestServiceRole(
        '/rest/v1/deposits?select=id,user_id,user_email,order_id,oxapay_track_id,tx_hash,amount,currency,to_currency,paid_currency,network,gateway_fee,net_amount,status,payment_url,expires_at,created_at,updated_at,confirmed_at,failure_reason,admin_reviewed,admin_review_note,admin_reviewed_at,admin_reviewed_by&order=created_at.desc&limit=1000',
        { method: 'GET' }
      );
      if (!res.ok) {
        throw new Error(`ADMIN_DEPOSIT_LIST_FAILED_${res.status}`);
      }
      return Array.isArray(res.data) ? res.data : [];
    },

    async recordWebhookEvent(eventRow) {
      if (!useServiceRole) {
        const result = await callPaymentRpc('record_webhook_event', eventRow);
        return {
          duplicate: Boolean(result?.duplicate),
          row: result?.data || null,
        };
      }
      const res = await requestServiceRole('/rest/v1/payment_webhook_events', {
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
        if (res.data?.code === '23505') {
          return { duplicate: true, row: null };
        }
        throw new Error(`WEBHOOK_EVENT_INSERT_FAILED_${res.status}`);
      }
      return { duplicate: false, row: Array.isArray(res.data) ? res.data[0] : res.data };
    },

    async updateWebhookEvent(eventKey, patch) {
      if (!useServiceRole) {
        await callPaymentRpc('update_webhook_event', {
          event_key: eventKey,
          ...patch,
        });
        return;
      }
      await requestServiceRole(`/rest/v1/payment_webhook_events?event_key=eq.${encodeURIComponent(eventKey)}`, {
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
      const rpcArgs = {
        p_order_id: orderId,
        p_track_id: trackId ? String(trackId) : null,
        p_tx_hash: txHash || null,
        p_network: network || null,
        p_paid_currency: paidCurrency || null,
        p_gross_amount: grossAmount,
        p_gateway_fee: gatewayFee,
        p_net_amount: netAmount,
        p_webhook_payload: webhookPayload || {},
      };

      if (!useServiceRole) {
        return await callPaymentRpc('confirm_deposit_atomic', rpcArgs);
      }

      const res = await requestServiceRole('/rest/v1/rpc/confirm_oxapay_deposit', {
        method: 'POST',
        body: JSON.stringify(rpcArgs),
      });
      if (!res.ok) {
        throw new Error(`CONFIRM_DEPOSIT_RPC_FAILED_${res.status}`);
      }
      return res.data;
    },

    async updateDepositAdminReview(depositId, { reviewed, note, adminEmail }) {
      if (!useServiceRole) {
        const result = await callPaymentRpc('update_deposit_admin_review', {
          deposit_id: depositId,
          reviewed: Boolean(reviewed),
          note: note ? String(note).trim().slice(0, 500) : null,
          admin_email: adminEmail || 'admin',
        });
        return result?.data || null;
      }
      const res = await requestServiceRole(`/rest/v1/deposits?id=eq.${encodeURIComponent(depositId)}`, {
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

    async activatePackageAtomic({
      userEmail,
      packageId,
      packageName,
      amount,
      dailyRoi,
      totalRoiCap,
      durationDays = 180,
      paymentMethod = 'WALLET',
      promoCode = null,
      txHash = null,
      fallbackSponsorEmail = null,
      fallbackSponsorCode = null,
    }) {
      const payload = {
        user_email: String(userEmail || '').trim().toLowerCase(),
        package_id: String(packageId || '').trim(),
        package_name: String(packageName || 'Arbitrage Plan').trim(),
        amount,
        daily_roi: dailyRoi,
        total_roi_cap: totalRoiCap,
        duration_days: durationDays,
        payment_method: String(paymentMethod || 'WALLET').trim().toUpperCase(),
        promo_code: promoCode || null,
        tx_hash: txHash || null,
        fallback_sponsor_email: fallbackSponsorEmail ? String(fallbackSponsorEmail).trim().toLowerCase() : null,
        fallback_sponsor_code: fallbackSponsorCode ? String(fallbackSponsorCode).trim().toUpperCase() : null,
      };

      if (!useServiceRole) {
        return await callPaymentRpc('activate_package_atomic', payload);
      }

      const res = await requestServiceRole('/rest/v1/rpc/activate_package_atomic', {
        method: 'POST',
        body: JSON.stringify({
          p_user_email: payload.user_email,
          p_package_id: payload.package_id,
          p_package_name: payload.package_name,
          p_amount: payload.amount,
          p_daily_roi: payload.daily_roi,
          p_total_roi_cap: payload.total_roi_cap,
          p_duration_days: payload.duration_days,
          p_payment_method: payload.payment_method,
          p_promo_code: payload.promo_code,
          p_tx_hash: payload.tx_hash,
          p_fallback_sponsor_email: payload.fallback_sponsor_email,
          p_fallback_sponsor_code: payload.fallback_sponsor_code,
        }),
      });
      if (!res.ok) {
        throw new Error(`ACTIVATE_PACKAGE_RPC_FAILED_${res.status}`);
      }
      return res.data;
    },

    async distributeDailyRoiAtomic({
      targetDate = null,
      triggerSource = 'Automated Daily ROI Reward (04:00 AM UTC)',
      executionSource = 'vercel_cron',
    } = {}) {
      const payload = {
        target_date: targetDate || null,
        trigger_source: triggerSource,
        execution_source: executionSource,
      };

      if (!useServiceRole) {
        return await callPaymentRpc('distribute_daily_roi_atomic', payload);
      }

      const res = await requestServiceRole('/rest/v1/rpc/run_scheduled_daily_roi', {
        method: 'POST',
        body: JSON.stringify({
          p_target_date: payload.target_date,
          p_execution_source: payload.execution_source,
          p_max_attempts: 3,
        }),
      });
      if (!res.ok) {
        throw new Error(`DISTRIBUTE_ROI_RPC_FAILED_${res.status}`);
      }
      return res.data;
    },

    async getDbHealthReadonly() {
      if (!useServiceRole) {
        return await callPaymentRpc('get_db_health_readonly', {});
      }

      const res = await requestServiceRole('/rest/v1/rpc/get_db_health_readonly', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        throw new Error(`DB_HEALTH_READONLY_RPC_FAILED_${res.status}`);
      }
      return res.data;
    },
  };
}
