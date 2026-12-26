-- Nexa Traders: Secure Server-Authenticated Payment Database RPC Gateway (Non-Destructive & Idempotent)
-- Keeps RLS enabled and REVOKE ALL on deposits, wallet_transactions, payment_webhook_events, and server_rpc_secrets.
-- Allows Vercel server-side API routes to execute whitelisted payment operations using a 256-bit
-- server-only PAYMENT_DB_RPC_SECRET (verified against its SHA-256 hash) when SUPABASE_SERVICE_ROLE_KEY
-- is not separately configured, without relaxing any table-level RLS or exposing any secrets to the browser.

-- 1. Private table holding SHA-256 hashes of server-side RPC keys (never readable by anon/authenticated)
CREATE TABLE IF NOT EXISTS public.server_rpc_secrets (
    id TEXT PRIMARY KEY,
    secret_hash TEXT NOT NULL,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.server_rpc_secrets ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.server_rpc_secrets FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.server_rpc_secrets TO service_role;

-- 2. Secret-Gated SECURITY DEFINER Gateway RPC for Server-Side Payment Operations Only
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
    -- Strict constant-structure SHA-256 secret verification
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

    -- Dispatch whitelisted actions
    IF p_action = 'get_profile_by_id' THEN
        v_user_id := NULLIF(BTRIM(p_payload->>'user_id'), '')::UUID;
        SELECT to_jsonb(p.*)
        INTO v_row
        FROM public.profiles p
        WHERE p.id = v_user_id
        LIMIT 1;
        RETURN jsonb_build_object('ok', TRUE, 'data', v_row);

    ELSIF p_action = 'get_profile_by_email' THEN
        v_email := lower(BTRIM(COALESCE(p_payload->>'email', '')));
        IF v_email = '' THEN
            RETURN jsonb_build_object('ok', TRUE, 'data', NULL);
        END IF;
        SELECT to_jsonb(p.*)
        INTO v_row
        FROM public.profiles p
        WHERE lower(p.email) = v_email
        LIMIT 1;
        RETURN jsonb_build_object('ok', TRUE, 'data', v_row);

    ELSIF p_action = 'upsert_profile' THEN
        v_email := lower(BTRIM(COALESCE(p_payload->>'email', '')));
        IF v_email = '' THEN
            RETURN jsonb_build_object('ok', FALSE, 'error', 'MISSING_EMAIL');
        END IF;

        SELECT to_jsonb(p.*)
        INTO v_row
        FROM public.profiles p
        WHERE lower(p.email) = v_email
        LIMIT 1;

        IF v_row IS NOT NULL THEN
            RETURN jsonb_build_object('ok', TRUE, 'data', v_row);
        END IF;

        v_ref_code := 'NEXA';
        FOR v_i IN 1..4 LOOP
            v_ref_code := v_ref_code || substr(v_chars, 1 + floor(random() * length(v_chars))::INTEGER, 1);
        END LOOP;

        INSERT INTO public.profiles (
            email,
            full_name,
            wallet_balance,
            referral_code,
            sponsor_email,
            sponsor_code,
            created_at
        )
        VALUES (
            v_email,
            COALESCE(NULLIF(BTRIM(p_payload->>'full_name'), ''), split_part(v_email, '@', 1)),
            0,
            v_ref_code,
            NULLIF(BTRIM(p_payload->>'sponsor_email'), ''),
            NULLIF(BTRIM(p_payload->>'sponsor_code'), ''),
            NOW()
        )
        RETURNING to_jsonb(profiles.*) INTO v_row;

        RETURN jsonb_build_object('ok', TRUE, 'data', v_row);

    ELSIF p_action = 'insert_pending_deposit' THEN
        INSERT INTO public.deposits (
            user_id,
            user_email,
            order_id,
            amount,
            currency,
            to_currency,
            gateway_fee,
            net_amount,
            status
        )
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
        SELECT to_jsonb(d.*)
        INTO v_row
        FROM public.deposits d
        WHERE d.order_id = v_order_id
        LIMIT 1;
        RETURN jsonb_build_object('ok', TRUE, 'data', v_row);

    ELSIF p_action = 'get_deposit_by_track_id' THEN
        v_track_id := BTRIM(COALESCE(p_payload->>'track_id', ''));
        SELECT to_jsonb(d.*)
        INTO v_row
        FROM public.deposits d
        WHERE d.oxapay_track_id = v_track_id
        LIMIT 1;
        RETURN jsonb_build_object('ok', TRUE, 'data', v_row);

    ELSIF p_action = 'list_deposits_for_user' THEN
        v_user_id := (p_payload->>'user_id')::UUID;
        SELECT COALESCE(jsonb_agg(t), '[]'::JSONB)
        INTO v_rows
        FROM (
            SELECT
                id,
                order_id,
                oxapay_track_id,
                tx_hash,
                amount,
                currency,
                to_currency,
                paid_currency,
                network,
                gateway_fee,
                net_amount,
                status,
                payment_url,
                expires_at,
                created_at,
                confirmed_at,
                failure_reason
            FROM public.deposits
            WHERE user_id = v_user_id
            ORDER BY created_at DESC
            LIMIT 200
        ) t;
        RETURN jsonb_build_object('ok', TRUE, 'data', v_rows);

    ELSIF p_action = 'list_all_deposits_for_admin' THEN
        SELECT COALESCE(jsonb_agg(t), '[]'::JSONB)
        INTO v_rows
        FROM (
            SELECT
                id,
                user_id,
                user_email,
                order_id,
                oxapay_track_id,
                tx_hash,
                amount,
                currency,
                to_currency,
                paid_currency,
                network,
                gateway_fee,
                net_amount,
                status,
                payment_url,
                expires_at,
                created_at,
                updated_at,
                confirmed_at,
                failure_reason,
                admin_reviewed,
                admin_review_note,
                admin_reviewed_at,
                admin_reviewed_by
            FROM public.deposits
            ORDER BY created_at DESC
            LIMIT 1000
        ) t;
        RETURN jsonb_build_object('ok', TRUE, 'data', v_rows);

    ELSIF p_action = 'record_webhook_event' THEN
        BEGIN
            INSERT INTO public.payment_webhook_events (
                provider,
                event_key,
                order_id,
                oxapay_track_id,
                tx_hash,
                event_type,
                payment_status,
                hmac_valid,
                processing_status,
                failure_reason,
                payload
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
        SET
            processing_status = COALESCE(NULLIF(BTRIM(p_payload->>'processing_status'), ''), processing_status),
            failure_reason = CASE WHEN (p_payload ? 'failure_reason') THEN p_payload->>'failure_reason' ELSE failure_reason END,
            processed_at = NOW()
        WHERE event_key = v_event_key;

        RETURN jsonb_build_object('ok', TRUE);

    ELSIF p_action = 'confirm_deposit_atomic' THEN
        RETURN public.confirm_oxapay_deposit(
            p_payload->>'p_order_id',
            p_payload->>'p_track_id',
            p_payload->>'p_tx_hash',
            p_payload->>'p_network',
            p_payload->>'p_paid_currency',
            (p_payload->>'p_gross_amount')::NUMERIC,
            (p_payload->>'p_gateway_fee')::NUMERIC,
            (p_payload->>'p_net_amount')::NUMERIC,
            COALESCE(p_payload->'p_webhook_payload', '{}'::JSONB)
        );

    ELSIF p_action = 'update_deposit_admin_review' THEN
        v_deposit_id := (p_payload->>'deposit_id')::UUID;
        UPDATE public.deposits
        SET
            admin_reviewed = COALESCE((p_payload->>'reviewed')::BOOLEAN, TRUE),
            admin_review_note = NULLIF(BTRIM(LEFT(COALESCE(p_payload->>'note', ''), 500)), ''),
            admin_reviewed_at = NOW(),
            admin_reviewed_by = COALESCE(NULLIF(BTRIM(p_payload->>'admin_email'), ''), 'admin'),
            updated_at = NOW()
        WHERE id = v_deposit_id
        RETURNING to_jsonb(deposits.*) INTO v_row;

        RETURN jsonb_build_object('ok', TRUE, 'data', v_row);

    ELSE
        RETURN jsonb_build_object('ok', FALSE, 'error', 'UNKNOWN_RPC_ACTION');
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.payment_server_rpc(TEXT, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.payment_server_rpc(TEXT, TEXT, JSONB) TO anon, authenticated, service_role;
