-- Nexa Traders: Server-Side Cron Execution Logging, Controlled Retry & Health Monitoring Hardening
-- Non-destructive & idempotent migration.
-- Preserves all existing users, balances, packages, deposits, referral rules, and ROI percentages.

-- 1. Structured Cron Execution Audit Log (RLS enabled, server-only)
CREATE TABLE IF NOT EXISTS public.cron_execution_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    job_name TEXT NOT NULL,
    execution_source TEXT NOT NULL DEFAULT 'pg_cron',
    target_date_utc DATE,
    status TEXT NOT NULL CHECK (status IN ('succeeded', 'failed', 'degraded')),
    attempt_count INTEGER NOT NULL DEFAULT 1,
    duration_ms INTEGER NOT NULL DEFAULT 0,
    summary JSONB NOT NULL DEFAULT '{}'::JSONB,
    error_message TEXT,
    executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cron_execution_logs_job_time
    ON public.cron_execution_logs (job_name, executed_at DESC);

ALTER TABLE public.cron_execution_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cron_execution_logs FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.cron_execution_logs TO service_role;

-- 2. Controlled-Retry & Logged Wrapper for Daily ROI Distribution (04:00 AM UTC)
CREATE OR REPLACE FUNCTION public.run_scheduled_daily_roi(
    p_target_date DATE DEFAULT NULL,
    p_execution_source TEXT DEFAULT 'pg_cron',
    p_max_attempts INTEGER DEFAULT 3
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_target_date DATE := COALESCE(p_target_date, (NOW() AT TIME ZONE 'UTC')::DATE);
    v_source TEXT := COALESCE(NULLIF(BTRIM(p_execution_source), ''), 'pg_cron');
    v_attempts_limit INTEGER := GREATEST(1, LEAST(COALESCE(p_max_attempts, 3), 5));
    v_attempt INTEGER := 0;
    v_started_at TIMESTAMPTZ := clock_timestamp();
    v_duration_ms INTEGER := 0;
    v_result JSONB := NULL;
    v_last_error TEXT := NULL;
    v_trigger_label TEXT;
BEGIN
    v_trigger_label := CASE
        WHEN v_source = 'admin_manual' THEN 'Manual Admin Batch Daily ROI Reward (04:00 AM UTC Schedule)'
        WHEN v_source = 'vercel_cron' THEN 'Automated Daily ROI Reward (04:00 AM UTC)'
        ELSE 'Automated Daily ROI Reward (04:00 AM UTC)'
    END;

    WHILE v_attempt < v_attempts_limit LOOP
        v_attempt := v_attempt + 1;
        BEGIN
            v_result := public.distribute_daily_roi_atomic(v_target_date, v_trigger_label);
            v_duration_ms := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (clock_timestamp() - v_started_at)) * 1000)::INTEGER);

            INSERT INTO public.cron_execution_logs (
                job_name,
                execution_source,
                target_date_utc,
                status,
                attempt_count,
                duration_ms,
                summary,
                error_message
            )
            VALUES (
                'nexa-daily-roi-0400-utc',
                v_source,
                v_target_date,
                'succeeded',
                v_attempt,
                v_duration_ms,
                jsonb_build_object(
                    'scheduledWindow', '04:00 AM UTC',
                    'activePackagesChecked', COALESCE((v_result->>'activePackagesChecked')::INTEGER, 0),
                    'creditedCount', COALESCE((v_result->>'creditedCount')::INTEGER, 0),
                    'skippedCount', COALESCE((v_result->>'skippedCount')::INTEGER, 0),
                    'totalCreditedUsd', COALESCE((v_result->>'totalCreditedUsd')::NUMERIC, 0)
                ),
                NULL
            );

            RETURN v_result || jsonb_build_object(
                'executionSource', v_source,
                'attemptCount', v_attempt,
                'durationMs', v_duration_ms
            );
        EXCEPTION
            WHEN lock_not_available OR serialization_failure OR deadlock_detected OR query_canceled THEN
                v_last_error := SQLSTATE || ': ' || SQLERRM;
                IF v_attempt < v_attempts_limit THEN
                    PERFORM pg_sleep(0.25 * v_attempt);
                END IF;
            WHEN OTHERS THEN
                v_last_error := SQLSTATE || ': ' || SQLERRM;
                EXIT;
        END;
    END LOOP;

    v_duration_ms := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (clock_timestamp() - v_started_at)) * 1000)::INTEGER);

    INSERT INTO public.cron_execution_logs (
        job_name,
        execution_source,
        target_date_utc,
        status,
        attempt_count,
        duration_ms,
        summary,
        error_message
    )
    VALUES (
        'nexa-daily-roi-0400-utc',
        v_source,
        v_target_date,
        'failed',
        v_attempt,
        v_duration_ms,
        jsonb_build_object('scheduledWindow', '04:00 AM UTC'),
        LEFT(COALESCE(v_last_error, 'UNKNOWN_ERROR'), 500)
    );

    RETURN jsonb_build_object(
        'ok', FALSE,
        'success', FALSE,
        'dateUtc', TO_CHAR(v_target_date, 'YYYY-MM-DD'),
        'scheduledWindow', '04:00 AM UTC',
        'executionSource', v_source,
        'attemptCount', v_attempt,
        'durationMs', v_duration_ms,
        'error', LEFT(COALESCE(v_last_error, 'UNKNOWN_ERROR'), 300)
    );
END;
$$;

REVOKE ALL ON FUNCTION public.run_scheduled_daily_roi(DATE, TEXT, INTEGER)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_scheduled_daily_roi(DATE, TEXT, INTEGER)
    TO service_role;

-- 3. Lightweight Database Health Check (Every 6 Hours) — Read-only probe + single-row timestamp refresh + audit log
-- Never generates fake users, deposits, transactions, or modifies wallet balances.
CREATE OR REPLACE FUNCTION public.run_scheduled_db_health_check(
    p_execution_source TEXT DEFAULT 'pg_cron'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_source TEXT := COALESCE(NULLIF(BTRIM(p_execution_source), ''), 'pg_cron');
    v_started_at TIMESTAMPTZ := clock_timestamp();
    v_duration_ms INTEGER := 0;
    v_probe INTEGER := 0;
    v_active_jobs INTEGER := 0;
    v_checked_at TIMESTAMPTZ;
    v_err TEXT := NULL;
BEGIN
    BEGIN
        -- Lightweight read-only connectivity probe
        SELECT 1 INTO v_probe;

        SELECT COUNT(*)
        INTO v_active_jobs
        FROM cron.job
        WHERE active = TRUE;

        -- Update single health check row id=1 (no table bloat)
        INSERT INTO public.database_health_check (id, last_checked_at, status)
        VALUES (1, NOW(), 'active')
        ON CONFLICT (id) DO UPDATE
        SET last_checked_at = NOW(),
            status = 'active'
        RETURNING last_checked_at INTO v_checked_at;

        v_duration_ms := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (clock_timestamp() - v_started_at)) * 1000)::INTEGER);

        INSERT INTO public.cron_execution_logs (
            job_name,
            execution_source,
            target_date_utc,
            status,
            attempt_count,
            duration_ms,
            summary,
            error_message
        )
        VALUES (
            'nexa-database-health-check',
            v_source,
            (NOW() AT TIME ZONE 'UTC')::DATE,
            'succeeded',
            1,
            v_duration_ms,
            jsonb_build_object(
                'database', 'connected',
                'probe', v_probe,
                'activeCronJobs', v_active_jobs,
                'lastCheckedAt', v_checked_at
            ),
            NULL
        );

        -- Keep Free Plan storage lightweight by pruning cron logs older than 90 days
        DELETE FROM public.cron_execution_logs
        WHERE executed_at < NOW() - INTERVAL '90 days';

        RETURN jsonb_build_object(
            'ok', TRUE,
            'status', 'active',
            'database', 'connected',
            'probe', v_probe,
            'activeCronJobs', v_active_jobs,
            'lastCheckedAt', v_checked_at,
            'durationMs', v_duration_ms,
            'executionSource', v_source
        );
    EXCEPTION
        WHEN OTHERS THEN
            v_err := SQLSTATE || ': ' || SQLERRM;
            v_duration_ms := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (clock_timestamp() - v_started_at)) * 1000)::INTEGER);
            BEGIN
                INSERT INTO public.cron_execution_logs (
                    job_name, execution_source, target_date_utc, status, attempt_count, duration_ms, summary, error_message
                )
                VALUES (
                    'nexa-database-health-check', v_source, (NOW() AT TIME ZONE 'UTC')::DATE,
                    'failed', 1, v_duration_ms, jsonb_build_object('database', 'error'), LEFT(v_err, 500)
                );
            EXCEPTION WHEN OTHERS THEN NULL;
            END;

            RETURN jsonb_build_object(
                'ok', FALSE,
                'status', 'error',
                'database', 'error',
                'durationMs', v_duration_ms,
                'error', LEFT(v_err, 300)
            );
    END;
END;
$$;

REVOKE ALL ON FUNCTION public.run_scheduled_db_health_check(TEXT)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_scheduled_db_health_check(TEXT)
    TO service_role;

-- 4. Strictly Read-Only Health Snapshot for External Monitoring (/api/health-db)
CREATE OR REPLACE FUNCTION public.get_db_health_readonly()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_probe INTEGER := 0;
    v_health JSONB;
    v_jobs JSONB;
    v_recent_logs JSONB;
BEGIN
    SELECT 1 INTO v_probe;

    SELECT to_jsonb(h.*)
    INTO v_health
    FROM public.database_health_check h
    WHERE h.id = 1;

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'jobid', j.jobid,
        'jobname', j.jobname,
        'schedule', j.schedule,
        'active', j.active
    ) ORDER BY j.jobid), '[]'::JSONB)
    INTO v_jobs
    FROM cron.job j;

    SELECT COALESCE(jsonb_agg(row_to_json(l)), '[]'::JSONB)
    INTO v_recent_logs
    FROM (
        SELECT job_name, execution_source, status, attempt_count, duration_ms, summary, error_message, executed_at
        FROM public.cron_execution_logs
        ORDER BY executed_at DESC
        LIMIT 6
    ) l;

    RETURN jsonb_build_object(
        'ok', TRUE,
        'probe', v_probe,
        'healthCheck', v_health,
        'cronJobs', v_jobs,
        'recentLogs', v_recent_logs
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_db_health_readonly()
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_db_health_readonly()
    TO service_role;

-- 5. Extend Secret-Gated payment_server_rpc with run_scheduled_daily_roi & get_db_health_readonly
CREATE OR REPLACE FUNCTION public.payment_server_rpc(
    p_secret TEXT,
    p_action TEXT,
    p_payload JSONB DEFAULT '{}'::JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_provided_hash TEXT;
    v_valid_key BOOLEAN := FALSE;
    v_row JSONB;
    v_rows JSONB;
    v_email TEXT;
    v_user_id UUID;
    v_order_id TEXT;
    v_track_id TEXT;
    v_event_key TEXT;
    v_deposit_id UUID;
    v_ref_code TEXT;
    v_chars TEXT := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    v_i INTEGER;
BEGIN
    IF p_secret IS NULL OR length(BTRIM(p_secret)) < 32 THEN
        RAISE EXCEPTION 'UNAUTHORIZED_SERVER_RPC' USING ERRCODE = '42501';
    END IF;

    v_provided_hash := encode(sha256(convert_to(BTRIM(p_secret), 'UTF8')), 'hex');

    SELECT EXISTS (
        SELECT 1
        FROM public.server_rpc_secrets
        WHERE id = 'payment_gateway'
          AND active = TRUE
          AND secret_hash = v_provided_hash
    )
    INTO v_valid_key;

    IF NOT v_valid_key THEN
        RAISE EXCEPTION 'UNAUTHORIZED_SERVER_RPC' USING ERRCODE = '42501';
    END IF;

    IF p_action = 'get_profile_by_id' THEN
        v_user_id := NULLIF(BTRIM(p_payload->>'user_id'), '')::UUID;
        SELECT to_jsonb(p.*) INTO v_row FROM public.profiles p WHERE p.id = v_user_id LIMIT 1;
        RETURN jsonb_build_object('ok', TRUE, 'data', v_row);

    ELSIF p_action = 'get_profile_by_email' THEN
        v_email := lower(BTRIM(COALESCE(p_payload->>'email', '')));
        IF v_email = '' THEN RETURN jsonb_build_object('ok', TRUE, 'data', NULL); END IF;
        SELECT to_jsonb(p.*) INTO v_row FROM public.profiles p WHERE lower(p.email) = v_email LIMIT 1;
        RETURN jsonb_build_object('ok', TRUE, 'data', v_row);

    ELSIF p_action = 'upsert_profile' THEN
        v_email := lower(BTRIM(COALESCE(p_payload->>'email', '')));
        IF v_email = '' THEN RETURN jsonb_build_object('ok', FALSE, 'error', 'MISSING_EMAIL'); END IF;
        SELECT to_jsonb(p.*) INTO v_row FROM public.profiles p WHERE lower(p.email) = v_email LIMIT 1;
        IF v_row IS NOT NULL THEN RETURN jsonb_build_object('ok', TRUE, 'data', v_row); END IF;
        v_ref_code := 'NEXA';
        FOR v_i IN 1..4 LOOP
            v_ref_code := v_ref_code || substr(v_chars, 1 + floor(random() * length(v_chars))::INTEGER, 1);
        END LOOP;
        INSERT INTO public.profiles (email, full_name, wallet_balance, referral_code, sponsor_email, sponsor_code, created_at)
        VALUES (
            v_email,
            COALESCE(NULLIF(BTRIM(p_payload->>'full_name'), ''), split_part(v_email, '@', 1)),
            0, v_ref_code,
            NULLIF(BTRIM(p_payload->>'sponsor_email'), ''),
            NULLIF(BTRIM(p_payload->>'sponsor_code'), ''),
            NOW()
        )
        RETURNING to_jsonb(profiles.*) INTO v_row;
        RETURN jsonb_build_object('ok', TRUE, 'data', v_row);

    ELSIF p_action = 'insert_pending_deposit' THEN
        INSERT INTO public.deposits (user_id, user_email, order_id, amount, currency, to_currency, gateway_fee, net_amount, status)
        VALUES (
            (p_payload->>'user_id')::UUID,
            lower(BTRIM(p_payload->>'user_email')),
            BTRIM(p_payload->>'order_id'),
            (p_payload->>'amount')::NUMERIC(18, 6),
            COALESCE(NULLIF(BTRIM(p_payload->>'currency'), ''), 'USD'),
            COALESCE(NULLIF(BTRIM(p_payload->>'to_currency'), ''), 'USDT'),
            COALESCE((p_payload->>'gateway_fee')::NUMERIC(18, 6), 0),
            COALESCE((p_payload->>'net_amount')::NUMERIC(18, 6), 0),
            COALESCE(NULLIF(BTRIM(p_payload->>'status'), ''), 'pending')
        )
        RETURNING to_jsonb(deposits.*) INTO v_row;
        RETURN jsonb_build_object('ok', TRUE, 'data', v_row);

    ELSIF p_action = 'update_deposit_by_order_id' THEN
        v_order_id := BTRIM(COALESCE(p_payload->>'order_id', ''));
        UPDATE public.deposits
        SET
            oxapay_track_id = CASE WHEN (p_payload ? 'oxapay_track_id') THEN NULLIF(BTRIM(p_payload->>'oxapay_track_id'), '') ELSE oxapay_track_id END,
            payment_url = CASE WHEN (p_payload ? 'payment_url') THEN NULLIF(BTRIM(p_payload->>'payment_url'), '') ELSE payment_url END,
            expires_at = CASE WHEN (p_payload ? 'expires_at') THEN NULLIF(BTRIM(p_payload->>'expires_at'), '')::TIMESTAMPTZ ELSE expires_at END,
            status = CASE WHEN (p_payload ? 'status') THEN BTRIM(p_payload->>'status') ELSE status END,
            tx_hash = CASE WHEN (p_payload ? 'tx_hash') THEN NULLIF(BTRIM(p_payload->>'tx_hash'), '') ELSE tx_hash END,
            network = CASE WHEN (p_payload ? 'network') THEN NULLIF(BTRIM(p_payload->>'network'), '') ELSE network END,
            paid_currency = CASE WHEN (p_payload ? 'paid_currency') THEN NULLIF(BTRIM(p_payload->>'paid_currency'), '') ELSE paid_currency END,
            failure_reason = CASE WHEN (p_payload ? 'failure_reason') THEN p_payload->>'failure_reason' ELSE failure_reason END,
            webhook_payload = CASE WHEN (p_payload ? 'webhook_payload') THEN p_payload->'webhook_payload' ELSE webhook_payload END,
            updated_at = NOW()
        WHERE order_id = v_order_id
        RETURNING to_jsonb(deposits.*) INTO v_row;
        RETURN jsonb_build_object('ok', TRUE, 'data', v_row);

    ELSIF p_action = 'get_deposit_by_order_id' THEN
        v_order_id := BTRIM(COALESCE(p_payload->>'order_id', ''));
        SELECT to_jsonb(d.*) INTO v_row FROM public.deposits d WHERE d.order_id = v_order_id LIMIT 1;
        RETURN jsonb_build_object('ok', TRUE, 'data', v_row);

    ELSIF p_action = 'get_deposit_by_track_id' THEN
        v_track_id := BTRIM(COALESCE(p_payload->>'track_id', ''));
        SELECT to_jsonb(d.*) INTO v_row FROM public.deposits d WHERE d.oxapay_track_id = v_track_id LIMIT 1;
        RETURN jsonb_build_object('ok', TRUE, 'data', v_row);

    ELSIF p_action = 'list_deposits_for_user' THEN
        v_user_id := (p_payload->>'user_id')::UUID;
        SELECT COALESCE(jsonb_agg(t), '[]'::JSONB) INTO v_rows FROM (
            SELECT id, order_id, oxapay_track_id, tx_hash, amount, currency, to_currency, paid_currency,
                   network, gateway_fee, net_amount, status, payment_url, expires_at, created_at, confirmed_at, failure_reason
            FROM public.deposits WHERE user_id = v_user_id ORDER BY created_at DESC LIMIT 200
        ) t;
        RETURN jsonb_build_object('ok', TRUE, 'data', v_rows);

    ELSIF p_action = 'list_all_deposits_for_admin' THEN
        SELECT COALESCE(jsonb_agg(t), '[]'::JSONB) INTO v_rows FROM (
            SELECT id, user_id, user_email, order_id, oxapay_track_id, tx_hash, amount, currency,
                   to_currency, paid_currency, network, gateway_fee, net_amount, status, payment_url,
                   expires_at, created_at, updated_at, confirmed_at, failure_reason,
                   admin_reviewed, admin_review_note, admin_reviewed_at, admin_reviewed_by
            FROM public.deposits ORDER BY created_at DESC LIMIT 1000
        ) t;
        RETURN jsonb_build_object('ok', TRUE, 'data', v_rows);

    ELSIF p_action = 'record_webhook_event' THEN
        BEGIN
            INSERT INTO public.payment_webhook_events (
                provider, event_key, order_id, oxapay_track_id, tx_hash,
                event_type, payment_status, hmac_valid, processing_status, failure_reason, payload
            )
            VALUES (
                COALESCE(NULLIF(BTRIM(p_payload->>'provider'), ''), 'oxapay'),
                BTRIM(p_payload->>'event_key'),
                NULLIF(BTRIM(p_payload->>'order_id'), ''),
                NULLIF(BTRIM(p_payload->>'oxapay_track_id'), ''),
                NULLIF(BTRIM(p_payload->>'tx_hash'), ''),
                NULLIF(BTRIM(p_payload->>'event_type'), ''),
                NULLIF(BTRIM(p_payload->>'payment_status'), ''),
                COALESCE((p_payload->>'hmac_valid')::BOOLEAN, FALSE),
                COALESCE(NULLIF(BTRIM(p_payload->>'processing_status'), ''), 'received'),
                p_payload->>'failure_reason',
                COALESCE(p_payload->'payload', '{}'::JSONB)
            )
            RETURNING to_jsonb(payment_webhook_events.*) INTO v_row;
            RETURN jsonb_build_object('ok', TRUE, 'duplicate', FALSE, 'data', v_row);
        EXCEPTION
            WHEN unique_violation THEN
                RETURN jsonb_build_object('ok', TRUE, 'duplicate', TRUE, 'data', NULL);
        END;

    ELSIF p_action = 'update_webhook_event' THEN
        v_event_key := BTRIM(COALESCE(p_payload->>'event_key', ''));
        UPDATE public.payment_webhook_events
        SET processing_status = COALESCE(NULLIF(BTRIM(p_payload->>'processing_status'), ''), processing_status),
            failure_reason = CASE WHEN (p_payload ? 'failure_reason') THEN p_payload->>'failure_reason' ELSE failure_reason END,
            processed_at = NOW()
        WHERE event_key = v_event_key;
        RETURN jsonb_build_object('ok', TRUE);

    ELSIF p_action = 'confirm_deposit_atomic' THEN
        RETURN public.confirm_oxapay_deposit(
            p_payload->>'p_order_id', p_payload->>'p_track_id', p_payload->>'p_tx_hash',
            p_payload->>'p_network', p_payload->>'p_paid_currency',
            (p_payload->>'p_gross_amount')::NUMERIC, (p_payload->>'p_gateway_fee')::NUMERIC,
            (p_payload->>'p_net_amount')::NUMERIC, COALESCE(p_payload->'p_webhook_payload', '{}'::JSONB)
        );

    ELSIF p_action = 'update_deposit_admin_review' THEN
        v_deposit_id := (p_payload->>'deposit_id')::UUID;
        UPDATE public.deposits
        SET admin_reviewed = COALESCE((p_payload->>'reviewed')::BOOLEAN, TRUE),
            admin_review_note = NULLIF(BTRIM(LEFT(COALESCE(p_payload->>'note', ''), 500)), ''),
            admin_reviewed_at = NOW(),
            admin_reviewed_by = COALESCE(NULLIF(BTRIM(p_payload->>'admin_email'), ''), 'admin'),
            updated_at = NOW()
        WHERE id = v_deposit_id
        RETURNING to_jsonb(deposits.*) INTO v_row;
        RETURN jsonb_build_object('ok', TRUE, 'data', v_row);

    ELSIF p_action = 'activate_package_atomic' THEN
        RETURN public.activate_package_atomic(
            p_payload->>'user_email', p_payload->>'package_id', p_payload->>'package_name',
            (p_payload->>'amount')::NUMERIC, (p_payload->>'daily_roi')::NUMERIC, (p_payload->>'total_roi_cap')::NUMERIC,
            COALESCE((p_payload->>'duration_days')::INTEGER, 180), COALESCE(p_payload->>'payment_method', 'WALLET'),
            p_payload->>'promo_code', p_payload->>'tx_hash',
            p_payload->>'fallback_sponsor_email', p_payload->>'fallback_sponsor_code'
        );

    ELSIF p_action = 'distribute_daily_roi_atomic' THEN
        RETURN public.run_scheduled_daily_roi(
            NULLIF(BTRIM(COALESCE(p_payload->>'target_date', '')), '')::DATE,
            COALESCE(NULLIF(BTRIM(p_payload->>'execution_source'), ''), 'vercel_cron'),
            3
        );

    ELSIF p_action = 'get_db_health_readonly' THEN
        RETURN public.get_db_health_readonly();

    ELSIF p_action = 'run_scheduled_db_health_check' THEN
        RETURN public.run_scheduled_db_health_check(
            COALESCE(NULLIF(BTRIM(p_payload->>'execution_source'), ''), 'health_endpoint')
        );

    ELSE
        RETURN jsonb_build_object('ok', FALSE, 'error', 'UNKNOWN_RPC_ACTION');
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.payment_server_rpc(TEXT, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.payment_server_rpc(TEXT, TEXT, JSONB) TO anon, authenticated, service_role;

-- 6. Update Existing pg_cron Jobs In-Place (Zero Duplicates)
DO $$
DECLARE
    v_job_id BIGINT;
BEGIN
    FOR v_job_id IN
        SELECT jobid FROM cron.job WHERE jobname IN ('nexa-database-health-check', 'nexa-daily-roi-0400-utc')
    LOOP
        PERFORM cron.unschedule(v_job_id);
    END LOOP;

    PERFORM cron.schedule(
        'nexa-database-health-check',
        '0 */6 * * *',
        'SELECT public.run_scheduled_db_health_check(''pg_cron'');'
    );

    PERFORM cron.schedule(
        'nexa-daily-roi-0400-utc',
        '0 4 * * *',
        'SELECT public.run_scheduled_daily_roi((NOW() AT TIME ZONE ''UTC'')::DATE, ''pg_cron'', 3);'
    );
END;
$$;
