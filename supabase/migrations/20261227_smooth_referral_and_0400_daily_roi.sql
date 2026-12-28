-- Nexa Traders: Atomic Package Activation + Instant 10% Direct Referral Bonus + 04:00 AM UTC Daily ROI Engine
-- Non-destructive & idempotent migration. Preserves all existing users, balances, deposits, packages, and withdrawals.

-- 1. Immutable Direct Referral Bonus Audit & Deduplication Table
CREATE TABLE IF NOT EXISTS public.referral_bonus_payouts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    package_id TEXT NOT NULL UNIQUE,
    purchaser_email TEXT NOT NULL,
    sponsor_email TEXT NOT NULL,
    package_name TEXT NOT NULL,
    package_amount NUMERIC(18, 6) NOT NULL CHECK (package_amount > 0),
    bonus_rate NUMERIC(6, 4) NOT NULL DEFAULT 0.1000,
    bonus_amount NUMERIC(18, 6) NOT NULL CHECK (bonus_amount > 0),
    transaction_id UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_referral_bonus_payouts_sponsor
    ON public.referral_bonus_payouts (lower(sponsor_email), created_at DESC);

ALTER TABLE public.referral_bonus_payouts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.referral_bonus_payouts FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.referral_bonus_payouts TO service_role;

-- 2. Immutable Daily ROI Payout Audit & Once-Per-Day Deduplication Table
CREATE TABLE IF NOT EXISTS public.daily_roi_payouts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    package_id TEXT NOT NULL,
    payout_date_utc DATE NOT NULL,
    user_email TEXT NOT NULL,
    package_name TEXT NOT NULL,
    payout_amount NUMERIC(18, 6) NOT NULL CHECK (payout_amount > 0),
    wallet_before NUMERIC(18, 6) NOT NULL DEFAULT 0,
    wallet_after NUMERIC(18, 6) NOT NULL DEFAULT 0,
    trigger_source TEXT NOT NULL DEFAULT 'Automated Daily ROI Reward (04:00 AM UTC)',
    transaction_id UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (package_id, payout_date_utc)
);

CREATE INDEX IF NOT EXISTS idx_daily_roi_payouts_user_date
    ON public.daily_roi_payouts (lower(user_email), payout_date_utc DESC);

ALTER TABLE public.daily_roi_payouts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.daily_roi_payouts FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.daily_roi_payouts TO service_role;

-- 3. Atomic Package Activation + Instant Unconditional 10% Direct Referral Bonus RPC
CREATE OR REPLACE FUNCTION public.activate_package_atomic(
    p_user_email TEXT,
    p_package_id TEXT,
    p_package_name TEXT,
    p_amount NUMERIC,
    p_daily_roi NUMERIC,
    p_total_roi_cap NUMERIC,
    p_duration_days INTEGER DEFAULT 180,
    p_payment_method TEXT DEFAULT 'WALLET',
    p_promo_code TEXT DEFAULT NULL,
    p_tx_hash TEXT DEFAULT NULL,
    p_fallback_sponsor_email TEXT DEFAULT NULL,
    p_fallback_sponsor_code TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_email TEXT := lower(BTRIM(COALESCE(p_user_email, '')));
    v_pkg_id TEXT := BTRIM(COALESCE(p_package_id, ''));
    v_pkg_name TEXT := COALESCE(NULLIF(BTRIM(p_package_name), ''), 'Arbitrage Plan');
    v_amount NUMERIC(18, 2) := ROUND(COALESCE(p_amount, 0)::NUMERIC, 2);
    v_daily_roi NUMERIC(18, 2) := ROUND(COALESCE(p_daily_roi, 0)::NUMERIC, 2);
    v_total_cap NUMERIC(18, 2) := ROUND(COALESCE(p_total_roi_cap, 0)::NUMERIC, 2);
    v_duration_days INTEGER := GREATEST(30, COALESCE(p_duration_days, 180));
    v_method TEXT := upper(BTRIM(COALESCE(p_payment_method, 'WALLET')));
    v_promo TEXT := NULLIF(upper(BTRIM(COALESCE(p_promo_code, ''))), '');
    v_tx_hash TEXT := NULLIF(BTRIM(COALESCE(p_tx_hash, '')), '');

    v_purchaser public.profiles%ROWTYPE;
    v_existing_pkg public.purchased_packages%ROWTYPE;
    v_new_pkg public.purchased_packages%ROWTYPE;
    v_purchaser_bal_before NUMERIC(18, 2) := 0;
    v_purchaser_bal_after NUMERIC(18, 2) := 0;
    v_purchase_tx_id UUID;
    v_purchase_date DATE := (NOW() AT TIME ZONE 'UTC')::DATE;
    v_expiry_date DATE;
    v_purchase_desc TEXT;

    v_sponsor_email_candidate TEXT;
    v_sponsor_code_candidate TEXT;
    v_sponsor public.profiles%ROWTYPE;
    v_sponsor_found BOOLEAN := FALSE;
    v_bonus_amount NUMERIC(18, 2) := 0;
    v_sponsor_bal_before NUMERIC(18, 2) := 0;
    v_sponsor_bal_after NUMERIC(18, 2) := 0;
    v_ref_tx_id UUID;
BEGIN
    IF v_email = '' OR v_pkg_id = '' THEN
        RETURN jsonb_build_object('ok', FALSE, 'error', 'MISSING_REQUIRED_FIELDS');
    END IF;

    IF v_amount <= 0 OR v_daily_roi <= 0 OR v_total_cap <= 0 THEN
        RETURN jsonb_build_object('ok', FALSE, 'error', 'INVALID_PACKAGE_TERMS');
    END IF;

    -- Lock purchaser profile FOR UPDATE to prevent race conditions & double-spends
    SELECT *
    INTO v_purchaser
    FROM public.profiles
    WHERE lower(email) = v_email
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', FALSE, 'error', 'USER_PROFILE_NOT_FOUND');
    END IF;

    -- Idempotency check: if package_id already exists, return cleanly without double-charging
    SELECT *
    INTO v_existing_pkg
    FROM public.purchased_packages
    WHERE id = v_pkg_id;

    IF FOUND THEN
        RETURN jsonb_build_object(
            'ok', TRUE,
            'idempotent', TRUE,
            'package', to_jsonb(v_existing_pkg),
            'wallet_balance', ROUND(COALESCE(v_purchaser.wallet_balance, 0)::NUMERIC, 2),
            'referral_credited', FALSE,
            'referral_bonus_amount', 0
        );
    END IF;

    v_purchaser_bal_before := ROUND(COALESCE(v_purchaser.wallet_balance, 0)::NUMERIC, 2);

    IF v_method = 'WALLET' THEN
        IF v_purchaser_bal_before < v_amount THEN
            RETURN jsonb_build_object(
                'ok', FALSE,
                'error', 'INSUFFICIENT_BALANCE',
                'available_balance', v_purchaser_bal_before,
                'required_amount', v_amount
            );
        END IF;

        v_purchaser_bal_after := ROUND((v_purchaser_bal_before - v_amount)::NUMERIC, 2);

        UPDATE public.profiles
        SET wallet_balance = v_purchaser_bal_after
        WHERE id = v_purchaser.id;
    ELSE
        v_purchaser_bal_after := v_purchaser_bal_before;
    END IF;

    v_expiry_date := v_purchase_date + v_duration_days;

    -- Insert active purchased package
    INSERT INTO public.purchased_packages (
        id,
        user_email,
        package_name,
        amount,
        daily_roi,
        total_roi_cap,
        earned_roi,
        remaining_roi,
        purchase_date,
        expiry_date,
        status,
        created_at
    )
    VALUES (
        v_pkg_id,
        v_email,
        v_pkg_name,
        v_amount,
        v_daily_roi,
        v_total_cap,
        0,
        v_total_cap,
        v_purchase_date,
        v_expiry_date,
        'ACTIVE',
        NOW()
    )
    RETURNING * INTO v_new_pkg;

    -- Record purchaser transaction with exact UTC timestamp
    IF v_method = 'WALLET' THEN
        v_purchase_desc := FORMAT(
            'Activated %s Plan [%s] · $%s USDT ($%s/day @ 04:00 AM UTC)%s',
            v_pkg_name,
            v_pkg_id,
            TO_CHAR(v_amount, 'FM999999990.00'),
            TO_CHAR(v_daily_roi, 'FM999999990.00'),
            CASE WHEN v_promo IS NOT NULL THEN ' [Promo: ' || v_promo || ']' ELSE '' END
        );

        INSERT INTO public.transactions (
            user_email,
            type,
            amount,
            status,
            description,
            created_at
        )
        VALUES (
            v_email,
            'PACKAGE_PURCHASE',
            -v_amount,
            'COMPLETED',
            v_purchase_desc,
            NOW()
        )
        RETURNING id INTO v_purchase_tx_id;
    ELSE
        v_purchase_desc := FORMAT(
            'BEP20 Direct Package Activation (%s Plan [%s])%s%s',
            v_pkg_name,
            v_pkg_id,
            CASE WHEN v_promo IS NOT NULL THEN ' [Promo: ' || v_promo || ']' ELSE '' END,
            CASE WHEN v_tx_hash IS NOT NULL THEN ' [TxHash: ' || v_tx_hash || ']' ELSE '' END
        );

        INSERT INTO public.transactions (
            user_email,
            type,
            amount,
            status,
            description,
            created_at
        )
        VALUES (
            v_email,
            'PACKAGE_PURCHASE',
            -v_amount,
            'COMPLETED',
            v_purchase_desc,
            NOW()
        )
        RETURNING id INTO v_purchase_tx_id;
    END IF;

    -- Resolve direct sponsor (from profile sponsor_email, sponsor_code, or fallback)
    v_sponsor_email_candidate := NULLIF(lower(BTRIM(COALESCE(v_purchaser.sponsor_email, p_fallback_sponsor_email, ''))), '');
    v_sponsor_code_candidate := NULLIF(upper(BTRIM(COALESCE(v_purchaser.sponsor_code, p_fallback_sponsor_code, ''))), '');

    IF v_sponsor_email_candidate IS NOT NULL AND v_sponsor_email_candidate <> v_email THEN
        SELECT *
        INTO v_sponsor
        FROM public.profiles
        WHERE lower(email) = v_sponsor_email_candidate
        FOR UPDATE;
        v_sponsor_found := FOUND;
    END IF;

    IF NOT v_sponsor_found AND v_sponsor_code_candidate IS NOT NULL THEN
        SELECT *
        INTO v_sponsor
        FROM public.profiles
        WHERE upper(COALESCE(referral_code, '')) = v_sponsor_code_candidate
          AND lower(email) <> v_email
        LIMIT 1
        FOR UPDATE;
        v_sponsor_found := FOUND;
    END IF;

    -- Credit 10% Direct Referral Income straight to Sponsor's wallet (atomically & unconditionally)
    IF v_sponsor_found AND lower(v_sponsor.email) <> v_email THEN
        -- Backfill sponsor link on purchaser profile if missing
        IF v_purchaser.sponsor_email IS NULL OR v_purchaser.sponsor_code IS NULL THEN
            UPDATE public.profiles
            SET sponsor_email = COALESCE(sponsor_email, lower(v_sponsor.email)),
                sponsor_code = COALESCE(sponsor_code, v_sponsor.referral_code)
            WHERE id = v_purchaser.id;
        END IF;

        v_bonus_amount := ROUND((v_amount * 0.10)::NUMERIC, 2);

        IF v_bonus_amount > 0 THEN
            v_sponsor_bal_before := ROUND(COALESCE(v_sponsor.wallet_balance, 0)::NUMERIC, 2);
            v_sponsor_bal_after := ROUND((v_sponsor_bal_before + v_bonus_amount)::NUMERIC, 2);

            -- 1. Atomically credit Sponsor wallet balance
            UPDATE public.profiles
            SET wallet_balance = v_sponsor_bal_after
            WHERE id = v_sponsor.id;

            -- 2. Record REFERRAL_BONUS transaction in Sponsor's wallet history with UTC date & time
            INSERT INTO public.transactions (
                user_email,
                type,
                amount,
                status,
                description,
                created_at
            )
            VALUES (
                lower(v_sponsor.email),
                'REFERRAL_BONUS',
                v_bonus_amount,
                'COMPLETED',
                FORMAT(
                    '10%% Direct Referral Income — +$%s USDT from %s (%s Plan · $%s) [REF-PKG:%s]',
                    TO_CHAR(v_bonus_amount, 'FM999999990.00'),
                    v_email,
                    v_pkg_name,
                    TO_CHAR(v_amount, 'FM999999990.00'),
                    v_pkg_id
                ),
                NOW()
            )
            RETURNING id INTO v_ref_tx_id;

            -- 3. Record immutable audit & uniqueness entry
            INSERT INTO public.referral_bonus_payouts (
                package_id,
                purchaser_email,
                sponsor_email,
                package_name,
                package_amount,
                bonus_rate,
                bonus_amount,
                transaction_id
            )
            VALUES (
                v_pkg_id,
                v_email,
                lower(v_sponsor.email),
                v_pkg_name,
                v_amount,
                0.1000,
                v_bonus_amount,
                v_ref_tx_id
            );
        END IF;
    END IF;

    RETURN jsonb_build_object(
        'ok', TRUE,
        'idempotent', FALSE,
        'package', to_jsonb(v_new_pkg),
        'wallet_balance', v_purchaser_bal_after,
        'purchase_tx_id', v_purchase_tx_id,
        'referral_credited', (v_sponsor_found AND v_bonus_amount > 0),
        'sponsor_email', CASE WHEN v_sponsor_found THEN lower(v_sponsor.email) ELSE NULL END,
        'referral_bonus_amount', v_bonus_amount,
        'sponsor_new_balance', CASE WHEN v_sponsor_found THEN v_sponsor_bal_after ELSE NULL END,
        'referral_tx_id', v_ref_tx_id
    );
END;
$$;

REVOKE ALL ON FUNCTION public.activate_package_atomic(TEXT, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.activate_package_atomic(TEXT, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT)
    TO service_role;

-- 4. Atomic Idempotent Daily ROI Distribution Engine (04:00 AM UTC)
CREATE OR REPLACE FUNCTION public.distribute_daily_roi_atomic(
    p_target_date DATE DEFAULT NULL,
    p_trigger_source TEXT DEFAULT 'Automated Daily ROI Reward (04:00 AM UTC)'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_target_date DATE := COALESCE(p_target_date, (NOW() AT TIME ZONE 'UTC')::DATE);
    v_date_str TEXT := TO_CHAR(v_target_date, 'YYYY-MM-DD');
    v_cutoff_ts TIMESTAMPTZ := (v_target_date::TIMESTAMP + INTERVAL '4 hours') AT TIME ZONE 'UTC';
    v_source TEXT := COALESCE(NULLIF(BTRIM(p_trigger_source), ''), 'Automated Daily ROI Reward (04:00 AM UTC)');

    v_pkg public.purchased_packages%ROWTYPE;
    v_prof public.profiles%ROWTYPE;
    v_already_paid BOOLEAN;
    v_daily_roi NUMERIC(18, 2);
    v_earned NUMERIC(18, 2);
    v_cap NUMERIC(18, 2);
    v_remaining NUMERIC(18, 2);
    v_payout NUMERIC(18, 2);
    v_new_earned NUMERIC(18, 2);
    v_new_remaining NUMERIC(18, 2);
    v_new_status TEXT;
    v_bal_before NUMERIC(18, 2);
    v_bal_after NUMERIC(18, 2);
    v_tx_id UUID;

    v_checked INTEGER := 0;
    v_credited INTEGER := 0;
    v_skipped INTEGER := 0;
    v_total_usd NUMERIC(18, 2) := 0;
    v_details JSONB := '[]'::JSONB;
    v_pkg_created_ts TIMESTAMPTZ;
    v_roi_tag TEXT;
BEGIN
    FOR v_pkg IN
        SELECT *
        FROM public.purchased_packages
        WHERE upper(COALESCE(status, 'ACTIVE')) = 'ACTIVE'
        ORDER BY created_at ASC, id ASC
        FOR UPDATE SKIP LOCKED
    LOOP
        v_checked := v_checked + 1;
        v_roi_tag := FORMAT('[ROI-DAY:%s|PKG:%s]', v_date_str, v_pkg.id);

        -- Skip packages activated AFTER targetDate's 04:00 AM UTC cutoff window
        v_pkg_created_ts := COALESCE(
            v_pkg.created_at,
            (v_pkg.purchase_date::TIMESTAMP AT TIME ZONE 'UTC')
        );
        IF v_pkg_created_ts > v_cutoff_ts THEN
            v_skipped := v_skipped + 1;
            v_details := v_details || jsonb_build_object(
                'pkgId', v_pkg.id,
                'userEmail', lower(v_pkg.user_email),
                'status', 'SKIPPED_PURCHASED_AFTER_0400_UTC'
            );
            CONTINUE;
        END IF;

        -- Strictly idempotent check against both daily_roi_payouts and legacy transactions tags
        SELECT EXISTS (
            SELECT 1
            FROM public.daily_roi_payouts drp
            WHERE drp.package_id = v_pkg.id
              AND drp.payout_date_utc = v_target_date
        ) OR EXISTS (
            SELECT 1
            FROM public.transactions t
            WHERE lower(t.user_email) = lower(v_pkg.user_email)
              AND upper(COALESCE(t.type, '')) IN ('DAILY_ROI', 'ROI_PAYOUT')
              AND (
                  position(lower(v_roi_tag) IN lower(COALESCE(t.description, ''))) > 0
                  OR (
                      (t.created_at AT TIME ZONE 'UTC')::DATE = v_target_date
                      AND position(lower(v_pkg.id) IN lower(COALESCE(t.description, ''))) > 0
                  )
              )
        )
        INTO v_already_paid;

        IF v_already_paid THEN
            v_skipped := v_skipped + 1;
            v_details := v_details || jsonb_build_object(
                'pkgId', v_pkg.id,
                'userEmail', lower(v_pkg.user_email),
                'status', 'ALREADY_CREDITED'
            );
            CONTINUE;
        END IF;

        v_daily_roi := ROUND(COALESCE(v_pkg.daily_roi, 0)::NUMERIC, 2);
        v_earned := ROUND(COALESCE(v_pkg.earned_roi, 0)::NUMERIC, 2);
        v_cap := ROUND(COALESCE(v_pkg.total_roi_cap, v_pkg.amount * 1.85)::NUMERIC, 2);
        v_remaining := GREATEST(0, ROUND((v_cap - v_earned)::NUMERIC, 2));

        IF v_remaining <= 0 OR v_daily_roi <= 0 THEN
            IF v_remaining <= 0 THEN
                UPDATE public.purchased_packages
                SET remaining_roi = 0,
                    status = 'COMPLETED'
                WHERE id = v_pkg.id;
            END IF;
            v_skipped := v_skipped + 1;
            v_details := v_details || jsonb_build_object(
                'pkgId', v_pkg.id,
                'userEmail', lower(v_pkg.user_email),
                'status', 'CAP_REACHED'
            );
            CONTINUE;
        END IF;

        -- Lock user profile FOR UPDATE to credit wallet atomically
        SELECT *
        INTO v_prof
        FROM public.profiles
        WHERE lower(email) = lower(v_pkg.user_email)
        FOR UPDATE;

        IF NOT FOUND THEN
            v_skipped := v_skipped + 1;
            v_details := v_details || jsonb_build_object(
                'pkgId', v_pkg.id,
                'userEmail', lower(v_pkg.user_email),
                'status', 'USER_PROFILE_NOT_FOUND'
            );
            CONTINUE;
        END IF;

        v_payout := ROUND(LEAST(v_daily_roi, v_remaining)::NUMERIC, 2);
        v_new_earned := ROUND((v_earned + v_payout)::NUMERIC, 2);
        v_new_remaining := GREATEST(0, ROUND((v_cap - v_new_earned)::NUMERIC, 2));
        v_new_status := CASE WHEN v_new_remaining <= 0 THEN 'COMPLETED' ELSE 'ACTIVE' END;
        v_bal_before := ROUND(COALESCE(v_prof.wallet_balance, 0)::NUMERIC, 2);
        v_bal_after := ROUND((v_bal_before + v_payout)::NUMERIC, 2);

        -- Step A: Update package ROI progress
        UPDATE public.purchased_packages
        SET earned_roi = v_new_earned,
            remaining_roi = v_new_remaining,
            status = v_new_status
        WHERE id = v_pkg.id;

        -- Step B: Atomically credit user wallet balance
        UPDATE public.profiles
        SET wallet_balance = v_bal_after
        WHERE id = v_prof.id;

        -- Step C: Record DAILY_ROI transaction in wallet history with exact UTC date & time
        INSERT INTO public.transactions (
            user_email,
            type,
            amount,
            status,
            description,
            created_at
        )
        VALUES (
            lower(v_prof.email),
            'DAILY_ROI',
            v_payout,
            'COMPLETED',
            FORMAT(
                '%s — %s Plan [%s] · +$%s USDT %s',
                v_source,
                v_pkg.package_name,
                v_pkg.id,
                TO_CHAR(v_payout, 'FM999999990.00'),
                v_roi_tag
            ),
            NOW()
        )
        RETURNING id INTO v_tx_id;

        -- Step D: Record immutable audit & once-per-day deduplication entry
        INSERT INTO public.daily_roi_payouts (
            package_id,
            payout_date_utc,
            user_email,
            package_name,
            payout_amount,
            wallet_before,
            wallet_after,
            trigger_source,
            transaction_id
        )
        VALUES (
            v_pkg.id,
            v_target_date,
            lower(v_prof.email),
            v_pkg.package_name,
            v_payout,
            v_bal_before,
            v_bal_after,
            v_source,
            v_tx_id
        );

        v_credited := v_credited + 1;
        v_total_usd := ROUND((v_total_usd + v_payout)::NUMERIC, 2);
        v_details := v_details || jsonb_build_object(
            'pkgId', v_pkg.id,
            'userEmail', lower(v_prof.email),
            'packageName', v_pkg.package_name,
            'amountCredited', v_payout,
            'walletBefore', v_bal_before,
            'updatedWallet', v_bal_after,
            'transactionId', v_tx_id,
            'status', 'CREDITED'
        );
    END LOOP;

    RETURN jsonb_build_object(
        'ok', TRUE,
        'success', TRUE,
        'dateUtc', v_date_str,
        'scheduledWindow', '04:00 AM UTC',
        'executedAtUtc', NOW(),
        'activePackagesChecked', v_checked,
        'creditedCount', v_credited,
        'skippedCount', v_skipped,
        'totalCreditedUsd', v_total_usd,
        'details', v_details
    );
END;
$$;

REVOKE ALL ON FUNCTION public.distribute_daily_roi_atomic(DATE, TEXT)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.distribute_daily_roi_atomic(DATE, TEXT)
    TO service_role;

-- 5. Extend Secret-Gated payment_server_rpc with activate_package_atomic & distribute_daily_roi_atomic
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
                id, order_id, oxapay_track_id, tx_hash, amount, currency,
                to_currency, paid_currency, network, gateway_fee, net_amount,
                status, payment_url, expires_at, created_at, confirmed_at, failure_reason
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
                id, user_id, user_email, order_id, oxapay_track_id, tx_hash, amount, currency,
                to_currency, paid_currency, network, gateway_fee, net_amount, status,
                payment_url, expires_at, created_at, updated_at, confirmed_at, failure_reason,
                admin_reviewed, admin_review_note, admin_reviewed_at, admin_reviewed_by
            FROM public.deposits
            ORDER BY created_at DESC
            LIMIT 1000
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

    ELSIF p_action = 'activate_package_atomic' THEN
        RETURN public.activate_package_atomic(
            p_payload->>'user_email',
            p_payload->>'package_id',
            p_payload->>'package_name',
            (p_payload->>'amount')::NUMERIC,
            (p_payload->>'daily_roi')::NUMERIC,
            (p_payload->>'total_roi_cap')::NUMERIC,
            COALESCE((p_payload->>'duration_days')::INTEGER, 180),
            COALESCE(p_payload->>'payment_method', 'WALLET'),
            p_payload->>'promo_code',
            p_payload->>'tx_hash',
            p_payload->>'fallback_sponsor_email',
            p_payload->>'fallback_sponsor_code'
        );

    ELSIF p_action = 'distribute_daily_roi_atomic' THEN
        RETURN public.distribute_daily_roi_atomic(
            NULLIF(BTRIM(COALESCE(p_payload->>'target_date', '')), '')::DATE,
            COALESCE(NULLIF(BTRIM(p_payload->>'trigger_source'), ''), 'Automated Daily ROI Reward (04:00 AM UTC)')
        );

    ELSE
        RETURN jsonb_build_object('ok', FALSE, 'error', 'UNKNOWN_RPC_ACTION');
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.payment_server_rpc(TEXT, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.payment_server_rpc(TEXT, TEXT, JSONB) TO anon, authenticated, service_role;

-- 6. Schedule Native PostgreSQL pg_cron Daily ROI Distribution at EXACT 04:00 AM UTC (Idempotent)
DO $$
DECLARE
    v_job_id BIGINT;
BEGIN
    FOR v_job_id IN
        SELECT jobid FROM cron.job WHERE jobname = 'nexa-daily-roi-0400-utc'
    LOOP
        PERFORM cron.unschedule(v_job_id);
    END LOOP;

    PERFORM cron.schedule(
        'nexa-daily-roi-0400-utc',
        '0 4 * * *',
        'SELECT public.distribute_daily_roi_atomic((NOW() AT TIME ZONE ''UTC'')::DATE, ''Automated Daily ROI Reward (04:00 AM UTC)'');'
    );
END;
$$;
