-- Nexa Traders Security Hardening Migration (Part 2)
-- Atomic server-only PostgreSQL RPCs for User & Admin workflows + extended payment_server_rpc gateway.
-- All financial mutations (withdrawals, KYC approvals, manual ROI credits) run atomically with row locks
-- and are strictly restricted to server-side callers (service_role or secret-verified gateway).

-- 1. Atomic User Withdrawal Request (locks profile row, validates balance >= amount >= 15, deducts & logs PENDING tx)
CREATE OR REPLACE FUNCTION public.user_request_withdrawal_atomic(
    p_user_email TEXT,
    p_amount NUMERIC,
    p_wallet_address TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_email TEXT := lower(BTRIM(COALESCE(p_user_email, '')));
    v_wallet TEXT := BTRIM(COALESCE(p_wallet_address, ''));
    v_amount NUMERIC := ROUND(COALESCE(p_amount, 0)::NUMERIC, 2);
    v_profile public.profiles%ROWTYPE;
    v_new_balance NUMERIC;
    v_tx public.transactions%ROWTYPE;
BEGIN
    IF v_email = '' THEN
        RETURN jsonb_build_object('ok', FALSE, 'error', 'MISSING_USER_EMAIL');
    END IF;
    IF v_amount < 15 THEN
        RETURN jsonb_build_object('ok', FALSE, 'error', 'Minimum withdrawal amount is $15.00 USDT (BEP20).');
    END IF;
    IF length(v_wallet) < 10 OR length(v_wallet) > 128 THEN
        RETURN jsonb_build_object('ok', FALSE, 'error', 'Please enter a valid BEP20 (BNB Smart Chain) wallet address.');
    END IF;

    SELECT *
    INTO v_profile
    FROM public.profiles
    WHERE lower(email) = v_email
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', FALSE, 'error', 'USER_PROFILE_NOT_FOUND');
    END IF;

    IF COALESCE(v_profile.wallet_balance, 0) < v_amount THEN
        RETURN jsonb_build_object('ok', FALSE, 'error', 'Insufficient withdrawable wallet balance.');
    END IF;

    v_new_balance := ROUND((COALESCE(v_profile.wallet_balance, 0) - v_amount)::NUMERIC, 2);

    UPDATE public.profiles
    SET wallet_balance = v_new_balance
    WHERE id = v_profile.id;

    INSERT INTO public.transactions (
        user_email,
        type,
        amount,
        status,
        description,
        created_at
    ) VALUES (
        v_profile.email,
        'WITHDRAWAL',
        -v_amount,
        'PENDING',
        format('USDT BEP20 Withdrawal Request to %s [Address: %s]', v_wallet, v_wallet),
        NOW()
    )
    RETURNING * INTO v_tx;

    RETURN jsonb_build_object(
        'ok', TRUE,
        'wallet_balance', v_new_balance,
        'transaction', to_jsonb(v_tx)
    );
END;
$$;

REVOKE ALL ON FUNCTION public.user_request_withdrawal_atomic(TEXT, NUMERIC, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.user_request_withdrawal_atomic(TEXT, NUMERIC, TEXT) TO service_role;

-- 2. Atomic Admin Withdrawal Approval / Rejection & Refund (idempotent refund guard)
CREATE OR REPLACE FUNCTION public.admin_update_withdrawal_atomic(
    p_tx_id TEXT,
    p_status TEXT,
    p_user_email TEXT DEFAULT NULL,
    p_amount NUMERIC DEFAULT NULL,
    p_admin_email TEXT DEFAULT 'admin'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_status TEXT := upper(BTRIM(COALESCE(p_status, '')));
    v_tx_id TEXT := BTRIM(COALESCE(p_tx_id, ''));
    v_email TEXT := lower(BTRIM(COALESCE(p_user_email, '')));
    v_admin TEXT := lower(BTRIM(COALESCE(p_admin_email, 'admin')));
    v_tx public.transactions%ROWTYPE;
    v_prev_status TEXT;
    v_refund_amount NUMERIC := 0;
    v_profile public.profiles%ROWTYPE;
    v_new_balance NUMERIC := NULL;
BEGIN
    IF v_status NOT IN ('COMPLETED', 'REJECTED', 'PROCESSING', 'APPROVED') THEN
        RETURN jsonb_build_object('ok', FALSE, 'error', 'INVALID_WITHDRAWAL_STATUS');
    END IF;

    IF v_tx_id <> '' THEN
        SELECT *
        INTO v_tx
        FROM public.transactions
        WHERE id::TEXT = v_tx_id
        FOR UPDATE;
    END IF;

    IF NOT FOUND AND v_email <> '' THEN
        SELECT *
        INTO v_tx
        FROM public.transactions
        WHERE lower(user_email) = v_email
          AND upper(type) LIKE '%WITHDRAW%'
          AND upper(COALESCE(status, '')) = 'PENDING'
        ORDER BY created_at DESC
        LIMIT 1
        FOR UPDATE;
    END IF;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', FALSE, 'error', 'WITHDRAWAL_TRANSACTION_NOT_FOUND');
    END IF;

    v_prev_status := upper(COALESCE(v_tx.status, ''));

    UPDATE public.transactions
    SET status = v_status
    WHERE id = v_tx.id
    RETURNING * INTO v_tx;

    -- Refund wallet balance atomically ONLY ONCE if transitioning into REJECTED
    IF v_status = 'REJECTED' AND v_prev_status <> 'REJECTED' THEN
        v_refund_amount := ROUND(COALESCE(NULLIF(ABS(v_tx.amount), 0), ABS(COALESCE(p_amount, 0)))::NUMERIC, 2);
        IF v_refund_amount > 0 THEN
            SELECT *
            INTO v_profile
            FROM public.profiles
            WHERE lower(email) = lower(v_tx.user_email)
            FOR UPDATE;

            IF FOUND THEN
                v_new_balance := ROUND((COALESCE(v_profile.wallet_balance, 0) + v_refund_amount)::NUMERIC, 2);
                UPDATE public.profiles
                SET wallet_balance = v_new_balance
                WHERE id = v_profile.id;
            END IF;
        END IF;
    END IF;

    INSERT INTO public.admin_audit_logs (admin_email, action, target_user, details, created_at)
    VALUES (
        v_admin,
        format('WITHDRAWAL_%s', v_status),
        v_tx.user_email,
        format('Withdrawal ID %s of $%s marked as %s%s',
            v_tx.id::TEXT,
            TO_CHAR(ABS(v_tx.amount), 'FM999999990.00'),
            v_status,
            CASE WHEN v_refund_amount > 0 THEN format(' (refunded $%s)', TO_CHAR(v_refund_amount, 'FM999999990.00')) ELSE '' END
        ),
        NOW()
    );

    RETURN jsonb_build_object(
        'ok', TRUE,
        'transaction', to_jsonb(v_tx),
        'refunded_amount', v_refund_amount,
        'wallet_balance', v_new_balance
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_withdrawal_atomic(TEXT, TEXT, TEXT, NUMERIC, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_withdrawal_atomic(TEXT, TEXT, TEXT, NUMERIC, TEXT) TO service_role;

-- 3. Atomic Admin KYC Approval / Rejection
CREATE OR REPLACE FUNCTION public.admin_update_kyc_atomic(
    p_kyc_id TEXT,
    p_status TEXT,
    p_user_email TEXT,
    p_rejection_reason TEXT DEFAULT NULL,
    p_admin_email TEXT DEFAULT 'admin'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_status TEXT := upper(BTRIM(COALESCE(p_status, '')));
    v_email TEXT := lower(BTRIM(COALESCE(p_user_email, '')));
    v_kyc_id TEXT := BTRIM(COALESCE(p_kyc_id, ''));
    v_admin TEXT := lower(BTRIM(COALESCE(p_admin_email, 'admin')));
    v_reason TEXT := NULLIF(BTRIM(COALESCE(p_rejection_reason, '')), '');
    v_updated INTEGER := 0;
BEGIN
    IF v_status NOT IN ('APPROVED', 'REJECTED', 'PENDING') THEN
        RETURN jsonb_build_object('ok', FALSE, 'error', 'INVALID_KYC_STATUS');
    END IF;

    IF v_email = '' AND v_kyc_id <> '' THEN
        SELECT lower(user_email) INTO v_email
        FROM public.kyc_verifications
        WHERE id::TEXT = v_kyc_id
        LIMIT 1;
    END IF;

    IF v_email = '' THEN
        RETURN jsonb_build_object('ok', FALSE, 'error', 'MISSING_USER_EMAIL');
    END IF;

    UPDATE public.profiles
    SET kyc_status = v_status
    WHERE lower(email) = v_email;

    IF v_kyc_id <> '' THEN
        UPDATE public.kyc_verifications
        SET status = v_status
        WHERE id::TEXT = v_kyc_id OR lower(user_email) = v_email;
        GET DIAGNOSTICS v_updated = ROW_COUNT;
    ELSE
        UPDATE public.kyc_verifications
        SET status = v_status
        WHERE lower(user_email) = v_email;
        GET DIAGNOSTICS v_updated = ROW_COUNT;
    END IF;

    IF v_updated = 0 THEN
        INSERT INTO public.kyc_verifications (
            user_email,
            document_type,
            document_number,
            status,
            submitted_at
        ) VALUES (
            v_email,
            'PASSPORT',
            'ADMIN-VERIFIED',
            v_status,
            NOW()
        );
    END IF;

    INSERT INTO public.admin_audit_logs (admin_email, action, target_user, details, created_at)
    VALUES (
        v_admin,
        format('KYC_%s', v_status),
        v_email,
        format('KYC status updated to %s%s',
            v_status,
            CASE WHEN v_reason IS NOT NULL THEN format(' (Reason: %s)', LEFT(v_reason, 300)) ELSE '' END
        ),
        NOW()
    );

    RETURN jsonb_build_object('ok', TRUE, 'user_email', v_email, 'status', v_status);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_kyc_atomic(TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_kyc_atomic(TEXT, TEXT, TEXT, TEXT, TEXT) TO service_role;

-- 4. Atomic Admin Manual Daily ROI Credit (preserves exact cap & payout formulas)
CREATE OR REPLACE FUNCTION public.admin_manual_roi_credit_atomic(
    p_pkg_id TEXT,
    p_custom_amount NUMERIC DEFAULT NULL,
    p_target_date TEXT DEFAULT NULL,
    p_custom_note TEXT DEFAULT NULL,
    p_admin_email TEXT DEFAULT 'admin'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_pkg_id TEXT := BTRIM(COALESCE(p_pkg_id, ''));
    v_admin TEXT := lower(BTRIM(COALESCE(p_admin_email, 'admin')));
    v_date_tag TEXT := COALESCE(
        NULLIF(BTRIM(COALESCE(p_target_date, '')), ''),
        TO_CHAR(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD')
    );
    v_note TEXT := NULLIF(BTRIM(COALESCE(p_custom_note, '')), '');
    v_pkg public.purchased_packages%ROWTYPE;
    v_profile public.profiles%ROWTYPE;
    v_cap NUMERIC;
    v_current_earned NUMERIC;
    v_current_remaining NUMERIC;
    v_credit NUMERIC;
    v_new_earned NUMERIC;
    v_new_remaining NUMERIC;
    v_new_status TEXT;
    v_new_wallet NUMERIC;
    v_desc TEXT;
BEGIN
    IF v_pkg_id = '' THEN
        RETURN jsonb_build_object('ok', FALSE, 'success', FALSE, 'message', 'Package ID is required.');
    END IF;

    SELECT *
    INTO v_pkg
    FROM public.purchased_packages
    WHERE id = v_pkg_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', FALSE, 'success', FALSE, 'message', format('Package ID "%s" not found in Supabase database.', v_pkg_id));
    END IF;

    v_cap := COALESCE(v_pkg.total_roi_cap, ROUND((v_pkg.amount * 1.85)::NUMERIC, 2));
    v_current_earned := COALESCE(v_pkg.earned_roi, 0);
    v_current_remaining := GREATEST(0, COALESCE(v_pkg.remaining_roi, v_cap - v_current_earned));

    IF v_current_remaining <= 0 THEN
        RETURN jsonb_build_object('ok', FALSE, 'success', FALSE, 'message', 'Package has already reached its maximum ROI cap.');
    END IF;

    v_credit := COALESCE(p_custom_amount, v_pkg.daily_roi, ROUND((v_pkg.amount * 0.0103)::NUMERIC, 2));
    IF v_credit IS NULL OR v_credit <= 0 THEN
        RETURN jsonb_build_object('ok', FALSE, 'success', FALSE, 'message', 'Invalid ROI credit amount.');
    END IF;

    v_credit := LEAST(ROUND(v_credit::NUMERIC, 2), ROUND(v_current_remaining::NUMERIC, 2));
    v_new_earned := ROUND((v_current_earned + v_credit)::NUMERIC, 2);
    v_new_remaining := GREATEST(0, ROUND((v_cap - v_new_earned)::NUMERIC, 2));
    v_new_status := CASE WHEN v_new_remaining <= 0 THEN 'COMPLETED' ELSE 'ACTIVE' END;

    UPDATE public.purchased_packages
    SET earned_roi = v_new_earned,
        remaining_roi = v_new_remaining,
        status = v_new_status
    WHERE id = v_pkg.id;

    SELECT *
    INTO v_profile
    FROM public.profiles
    WHERE lower(email) = lower(v_pkg.user_email)
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', FALSE, 'success', FALSE, 'message', 'Target user profile not found.');
    END IF;

    v_new_wallet := ROUND((COALESCE(v_profile.wallet_balance, 0) + v_credit)::NUMERIC, 2);

    UPDATE public.profiles
    SET wallet_balance = v_new_wallet
    WHERE id = v_profile.id;

    v_desc := format(
        'Manual Admin Daily ROI Credit — %s [%s]%s [ROI-DAY:%s|PKG:%s]',
        v_pkg.package_name,
        v_pkg.id,
        CASE WHEN v_note IS NOT NULL THEN format(' (%s)', v_note) ELSE '' END,
        v_date_tag,
        v_pkg.id
    );

    INSERT INTO public.transactions (
        user_email,
        type,
        amount,
        status,
        description,
        created_at
    ) VALUES (
        v_profile.email,
        'DAILY_ROI',
        v_credit,
        'COMPLETED',
        v_desc,
        NOW()
    );

    -- Record in daily_roi_payouts idempotently if date format is YYYY-MM-DD
    IF v_date_tag ~ '^\d{4}-\d{2}-\d{2}$' THEN
        INSERT INTO public.daily_roi_payouts (
            package_id,
            user_email,
            payout_date,
            amount,
            source,
            created_at
        ) VALUES (
            v_pkg.id,
            v_profile.email,
            v_date_tag::DATE,
            v_credit,
            format('manual_admin:%s', v_admin),
            NOW()
        )
        ON CONFLICT (package_id, payout_date) DO NOTHING;
    END IF;

    INSERT INTO public.admin_audit_logs (admin_email, action, target_user, details, created_at)
    VALUES (
        v_admin,
        'MANUAL_ROI_CREDIT',
        v_profile.email,
        format('Credited $%s USDT Daily ROI for package %s (%s) [Date: %s]. Updated wallet: $%s USDT.',
            TO_CHAR(v_credit, 'FM999999990.00'),
            v_pkg.id,
            v_pkg.package_name,
            v_date_tag,
            TO_CHAR(v_new_wallet, 'FM999999990.00')
        ),
        NOW()
    );

    RETURN jsonb_build_object(
        'ok', TRUE,
        'success', TRUE,
        'amountCredited', v_credit,
        'userEmail', v_profile.email,
        'updatedWallet', v_new_wallet,
        'dateTag', v_date_tag,
        'newEarned', v_new_earned,
        'newRemaining', v_new_remaining,
        'newStatus', v_new_status
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_manual_roi_credit_atomic(TEXT, NUMERIC, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_manual_roi_credit_atomic(TEXT, NUMERIC, TEXT, TEXT, TEXT) TO service_role;

-- 5. Extend payment_server_rpc with scoped User, Public-minimal, and Admin operations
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
    v_member_email TEXT;
    v_user_id UUID;
    v_order_id TEXT;
    v_track_id TEXT;
    v_event_key TEXT;
    v_deposit_id UUID;
    v_ref_code TEXT;
    v_code TEXT;
    v_tx_hash TEXT;
    v_chars TEXT := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    v_i INTEGER;
    v_in_downline BOOLEAN := FALSE;
    v_tx_exists BOOLEAN := FALSE;
    v_kyc_updated INTEGER := 0;
BEGIN
    IF p_secret IS NULL OR length(BTRIM(p_secret)) < 32 THEN
        RAISE EXCEPTION 'UNAUTHORIZED_SERVER_RPC' USING ERRCODE = '42501';
    END IF;
    v_provided_hash := encode(sha256(convert_to(BTRIM(p_secret), 'UTF8')), 'hex');
    SELECT EXISTS (
        SELECT 1 FROM public.server_rpc_secrets
        WHERE id = 'payment_gateway' AND active = TRUE AND secret_hash = v_provided_hash
    ) INTO v_valid_key;
    IF NOT v_valid_key THEN
        RAISE EXCEPTION 'UNAUTHORIZED_SERVER_RPC' USING ERRCODE = '42501';
    END IF;

    -- === CORE PROFILE & PAYMENT ACTIONS (existing) ===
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
        IF v_row IS NOT NULL THEN
            -- Preserve existing wallet_balance; only backfill missing referral_code / sponsor info
            IF COALESCE(v_row->>'referral_code', '') = '' THEN
                v_ref_code := 'NEXA';
                FOR v_i IN 1..4 LOOP
                    v_ref_code := v_ref_code || substr(v_chars, 1 + floor(random() * length(v_chars))::INTEGER, 1);
                END LOOP;
                UPDATE public.profiles
                SET referral_code = v_ref_code
                WHERE lower(email) = v_email
                RETURNING to_jsonb(profiles.*) INTO v_row;
            END IF;
            RETURN jsonb_build_object('ok', TRUE, 'data', v_row);
        END IF;

        v_ref_code := 'NEXA';
        FOR v_i IN 1..4 LOOP
            v_ref_code := v_ref_code || substr(v_chars, 1 + floor(random() * length(v_chars))::INTEGER, 1);
        END LOOP;
        INSERT INTO public.profiles (email, full_name, wallet_balance, referral_code, sponsor_email, sponsor_code, created_at)
        VALUES (
            v_email,
            COALESCE(NULLIF(BTRIM(p_payload->>'full_name'), ''), split_part(v_email, '@', 1)),
            0,
            v_ref_code,
            NULLIF(lower(BTRIM(COALESCE(p_payload->>'sponsor_email', ''))), ''),
            NULLIF(upper(BTRIM(COALESCE(p_payload->>'sponsor_code', ''))), ''),
            NOW()
        )
        RETURNING to_jsonb(profiles.*) INTO v_row;
        RETURN jsonb_build_object('ok', TRUE, 'data', v_row);

    -- === MINIMAL PUBLIC PRE-LOGIN ACTIONS (zero sensitive balances or bulk PII) ===
    ELSIF p_action = 'public_check_account_exists' THEN
        v_email := lower(BTRIM(COALESCE(p_payload->>'email', '')));
        IF v_email = '' THEN
            RETURN jsonb_build_object('ok', TRUE, 'exists', FALSE, 'full_name', NULL);
        END IF;
        SELECT jsonb_build_object('exists', TRUE, 'full_name', p.full_name)
        INTO v_row
        FROM public.profiles p
        WHERE lower(p.email) = v_email
        LIMIT 1;
        IF v_row IS NULL THEN
            RETURN jsonb_build_object('ok', TRUE, 'exists', FALSE, 'full_name', NULL);
        END IF;
        RETURN jsonb_build_object('ok', TRUE, 'exists', TRUE, 'full_name', v_row->>'full_name');

    ELSIF p_action = 'public_lookup_referral_code' THEN
        v_code := upper(BTRIM(COALESCE(p_payload->>'code', '')));
        IF v_code = '' OR length(v_code) < 4 THEN
            RETURN jsonb_build_object('ok', TRUE, 'data', NULL);
        END IF;
        SELECT jsonb_build_object(
            'referral_code', p.referral_code,
            'full_name', p.full_name,
            'email', p.email
        )
        INTO v_row
        FROM public.profiles p
        WHERE upper(p.referral_code) = v_code
        LIMIT 1;
        RETURN jsonb_build_object('ok', TRUE, 'data', v_row);

    -- === AUTHENTICATED USER-SCOPED ACTIONS (caller binds auth_email from signed cookie) ===
    ELSIF p_action = 'user_get_packages' THEN
        v_email := lower(BTRIM(COALESCE(p_payload->>'auth_email', '')));
        v_member_email := lower(BTRIM(COALESCE(p_payload->>'member_email', '')));
        IF v_email = '' THEN RETURN jsonb_build_object('ok', FALSE, 'error', 'MISSING_AUTH_EMAIL'); END IF;

        IF v_member_email <> '' AND v_member_email <> v_email THEN
            -- Verify member_email is within authenticated user's 3-level referral downline
            WITH RECURSIVE tree AS (
                SELECT lower(p.email) AS email, upper(COALESCE(p.referral_code, '')) AS ref_code, 0 AS depth
                FROM public.profiles p
                WHERE lower(p.email) = v_email
                UNION ALL
                SELECT lower(c.email), upper(COALESCE(c.referral_code, '')), t.depth + 1
                FROM public.profiles c
                JOIN tree t ON (
                    (lower(COALESCE(c.sponsor_email, '')) = t.email)
                    OR (t.ref_code <> '' AND upper(COALESCE(c.sponsor_code, '')) = t.ref_code)
                )
                WHERE t.depth < 3 AND lower(c.email) <> t.email
            )
            SELECT EXISTS (SELECT 1 FROM tree WHERE email = v_member_email AND depth > 0)
            INTO v_in_downline;

            IF NOT v_in_downline THEN
                RETURN jsonb_build_object('ok', FALSE, 'error', 'FORBIDDEN_CROSS_USER_ACCESS');
            END IF;

            SELECT COALESCE(jsonb_agg(t), '[]'::JSONB) INTO v_rows FROM (
                SELECT id, package_name, amount, daily_roi, total_roi_cap, earned_roi, remaining_roi,
                       purchase_date, expiry_date, status, created_at
                FROM public.purchased_packages
                WHERE lower(user_email) = v_member_email
                ORDER BY purchase_date DESC, created_at DESC
            ) t;
            RETURN jsonb_build_object('ok', TRUE, 'data', v_rows);
        END IF;

        SELECT COALESCE(jsonb_agg(t), '[]'::JSONB) INTO v_rows FROM (
            SELECT id, user_email, package_name, amount, daily_roi, total_roi_cap, earned_roi, remaining_roi,
                   purchase_date, expiry_date, status, created_at
            FROM public.purchased_packages
            WHERE lower(user_email) = v_email
            ORDER BY purchase_date DESC, created_at DESC
        ) t;
        RETURN jsonb_build_object('ok', TRUE, 'data', v_rows);

    ELSIF p_action = 'user_get_transactions' THEN
        v_email := lower(BTRIM(COALESCE(p_payload->>'auth_email', '')));
        IF v_email = '' THEN RETURN jsonb_build_object('ok', FALSE, 'error', 'MISSING_AUTH_EMAIL'); END IF;
        SELECT COALESCE(jsonb_agg(t), '[]'::JSONB) INTO v_rows FROM (
            SELECT id, user_email, type, amount, status, description, created_at
            FROM public.transactions
            WHERE lower(user_email) = v_email
            ORDER BY created_at DESC
            LIMIT 500
        ) t;
        RETURN jsonb_build_object('ok', TRUE, 'data', v_rows);

    ELSIF p_action = 'user_get_kyc' THEN
        v_email := lower(BTRIM(COALESCE(p_payload->>'auth_email', '')));
        IF v_email = '' THEN RETURN jsonb_build_object('ok', FALSE, 'error', 'MISSING_AUTH_EMAIL'); END IF;
        SELECT jsonb_build_object(
            'profile_kyc_status', (SELECT p.kyc_status FROM public.profiles p WHERE lower(p.email) = v_email LIMIT 1),
            'kyc_record', (
                SELECT to_jsonb(k.*)
                FROM public.kyc_verifications k
                WHERE lower(k.user_email) = v_email
                ORDER BY k.submitted_at DESC
                LIMIT 1
            )
        ) INTO v_row;
        RETURN jsonb_build_object('ok', TRUE, 'data', v_row);

    ELSIF p_action = 'user_get_referrals' THEN
        v_email := lower(BTRIM(COALESCE(p_payload->>'auth_email', '')));
        IF v_email = '' THEN RETURN jsonb_build_object('ok', FALSE, 'error', 'MISSING_AUTH_EMAIL'); END IF;

        -- Strictly compute ONLY this user's Level 1-3 downline without leaking wallet balances or unrelated users
        WITH RECURSIVE tree AS (
            SELECT
                p.id,
                lower(p.email) AS email,
                p.full_name,
                p.referral_code,
                p.sponsor_email,
                p.sponsor_code,
                p.created_at,
                0 AS level
            FROM public.profiles p
            WHERE lower(p.email) = v_email
            UNION ALL
            SELECT
                c.id,
                lower(c.email) AS email,
                c.full_name,
                c.referral_code,
                c.sponsor_email,
                c.sponsor_code,
                c.created_at,
                t.level + 1 AS level
            FROM public.profiles c
            JOIN tree t ON (
                lower(COALESCE(c.sponsor_email, '')) = t.email
                OR (COALESCE(t.referral_code, '') <> '' AND upper(COALESCE(c.sponsor_code, '')) = upper(t.referral_code))
            )
            WHERE t.level < 3
              AND lower(c.email) <> t.email
              AND lower(c.email) <> v_email
        ),
        dedup_downline AS (
            SELECT DISTINCT ON (email)
                id, email, full_name, referral_code, sponsor_email, sponsor_code, created_at, level
            FROM tree
            WHERE level > 0
            ORDER BY email, level ASC
        ),
        enriched AS (
            SELECT
                d.id,
                d.email,
                d.full_name,
                d.referral_code,
                d.sponsor_email,
                d.sponsor_code,
                d.created_at,
                d.level,
                COALESCE((SELECT SUM(pp.amount) FROM public.purchased_packages pp WHERE lower(pp.user_email) = d.email), 0) AS package_investment,
                COALESCE((SELECT COUNT(*) FROM public.purchased_packages pp WHERE lower(pp.user_email) = d.email), 0) AS active_packages_count,
                COALESCE((
                    SELECT jsonb_agg(jsonb_build_object(
                        'id', pp.id,
                        'package_name', pp.package_name,
                        'amount', pp.amount,
                        'daily_roi', pp.daily_roi,
                        'total_roi_cap', pp.total_roi_cap,
                        'earned_roi', pp.earned_roi,
                        'remaining_roi', pp.remaining_roi,
                        'purchase_date', pp.purchase_date,
                        'expiry_date', pp.expiry_date,
                        'status', pp.status
                    ) ORDER BY pp.purchase_date DESC)
                    FROM public.purchased_packages pp
                    WHERE lower(pp.user_email) = d.email
                ), '[]'::JSONB) AS packages
            FROM dedup_downline d
        )
        SELECT jsonb_build_object(
            'directs', COALESCE((SELECT jsonb_agg(e ORDER BY e.created_at DESC) FROM enriched e WHERE e.level = 1), '[]'::JSONB),
            'hierarchy', COALESCE((SELECT jsonb_agg(e ORDER BY e.level ASC, e.created_at DESC) FROM enriched e), '[]'::JSONB)
        ) INTO v_row;

        RETURN jsonb_build_object('ok', TRUE, 'data', v_row);

    ELSIF p_action = 'user_update_profile_safe' THEN
        -- Users may ONLY update their own full_name and avatar_url — NEVER wallet_balance, kyc_status, or sponsor
        v_email := lower(BTRIM(COALESCE(p_payload->>'auth_email', '')));
        IF v_email = '' THEN RETURN jsonb_build_object('ok', FALSE, 'error', 'MISSING_AUTH_EMAIL'); END IF;

        UPDATE public.profiles
        SET full_name = CASE
                WHEN NULLIF(BTRIM(COALESCE(p_payload->>'full_name', '')), '') IS NOT NULL
                THEN LEFT(BTRIM(p_payload->>'full_name'), 120)
                ELSE full_name
            END,
            avatar_url = CASE
                WHEN (p_payload ? 'avatar_url') AND NULLIF(BTRIM(COALESCE(p_payload->>'avatar_url', '')), '') IS NOT NULL
                THEN p_payload->>'avatar_url'
                ELSE avatar_url
            END
        WHERE lower(email) = v_email
        RETURNING to_jsonb(profiles.*) INTO v_row;

        RETURN jsonb_build_object('ok', TRUE, 'data', v_row);

    ELSIF p_action = 'user_upsert_kyc' THEN
        -- Strictly forces status = 'PENDING' and binds to authenticated user's email
        v_email := lower(BTRIM(COALESCE(p_payload->>'auth_email', '')));
        IF v_email = '' THEN RETURN jsonb_build_object('ok', FALSE, 'error', 'MISSING_AUTH_EMAIL'); END IF;

        UPDATE public.kyc_verifications
        SET document_type = COALESCE(NULLIF(BTRIM(p_payload->>'document_type'), ''), 'PASSPORT'),
            document_number = COALESCE(NULLIF(BTRIM(p_payload->>'document_number'), ''), 'N/A'),
            document_url = COALESCE(NULLIF(p_payload->>'document_url', ''), document_url),
            status = 'PENDING',
            submitted_at = NOW()
        WHERE lower(user_email) = v_email;
        GET DIAGNOSTICS v_kyc_updated = ROW_COUNT;

        IF v_kyc_updated = 0 THEN
            INSERT INTO public.kyc_verifications (user_email, document_type, document_number, document_url, status, submitted_at)
            VALUES (
                v_email,
                COALESCE(NULLIF(BTRIM(p_payload->>'document_type'), ''), 'PASSPORT'),
                COALESCE(NULLIF(BTRIM(p_payload->>'document_number'), ''), 'N/A'),
                NULLIF(p_payload->>'document_url', ''),
                'PENDING',
                NOW()
            );
        END IF;

        UPDATE public.profiles
        SET kyc_status = 'PENDING',
            full_name = CASE
                WHEN NULLIF(BTRIM(COALESCE(p_payload->>'full_name', '')), '') IS NOT NULL
                THEN LEFT(BTRIM(p_payload->>'full_name'), 120)
                ELSE full_name
            END,
            country = CASE
                WHEN NULLIF(BTRIM(COALESCE(p_payload->>'country', '')), '') IS NOT NULL
                THEN LEFT(BTRIM(p_payload->>'country'), 100)
                ELSE country
            END
        WHERE lower(email) = v_email;

        RETURN jsonb_build_object('ok', TRUE, 'status', 'PENDING');

    ELSIF p_action = 'user_request_withdrawal' THEN
        RETURN public.user_request_withdrawal_atomic(
            p_payload->>'auth_email',
            (p_payload->>'amount')::NUMERIC,
            p_payload->>'wallet_address'
        );

    ELSIF p_action = 'check_txhash_claimed' THEN
        v_tx_hash := lower(BTRIM(COALESCE(p_payload->>'tx_hash', '')));
        IF v_tx_hash = '' THEN
            RETURN jsonb_build_object('ok', TRUE, 'used', FALSE);
        END IF;
        SELECT (
            EXISTS (SELECT 1 FROM public.transactions WHERE lower(COALESCE(description, '')) LIKE '%' || v_tx_hash || '%')
            OR EXISTS (SELECT 1 FROM public.deposits WHERE lower(COALESCE(tx_hash, '')) = v_tx_hash)
        ) INTO v_tx_exists;
        RETURN jsonb_build_object('ok', TRUE, 'used', v_tx_exists);

    -- === AUTHENTICATED ADMIN-ONLY ACTIONS (server enforces authenticateAdminRequest first) ===
    ELSIF p_action = 'admin_get_dashboard_bundle' THEN
        RETURN jsonb_build_object(
            'ok', TRUE,
            'users', COALESCE((SELECT jsonb_agg(u ORDER BY u.created_at DESC) FROM public.profiles u), '[]'::JSONB),
            'transactions', COALESCE((SELECT jsonb_agg(t) FROM (SELECT * FROM public.transactions ORDER BY created_at DESC LIMIT 1000) t), '[]'::JSONB),
            'packages', COALESCE((SELECT jsonb_agg(p) FROM (SELECT * FROM public.purchased_packages ORDER BY created_at DESC LIMIT 500) p), '[]'::JSONB),
            'kyc', COALESCE((SELECT jsonb_agg(k ORDER BY k.submitted_at DESC) FROM public.kyc_verifications k), '[]'::JSONB),
            'audit_logs', COALESCE((SELECT jsonb_agg(a) FROM (SELECT * FROM public.admin_audit_logs ORDER BY created_at DESC LIMIT 500) a), '[]'::JSONB)
        );

    ELSIF p_action = 'admin_get_user_360' THEN
        v_email := lower(BTRIM(COALESCE(p_payload->>'email', '')));
        IF v_email = '' THEN RETURN jsonb_build_object('ok', FALSE, 'error', 'MISSING_EMAIL'); END IF;
        SELECT to_jsonb(p.*) INTO v_row FROM public.profiles p WHERE lower(p.email) = v_email LIMIT 1;
        v_ref_code := upper(BTRIM(COALESCE(v_row->>'referral_code', '')));
        RETURN jsonb_build_object(
            'ok', TRUE,
            'profile', v_row,
            'packages', COALESCE((SELECT jsonb_agg(pp ORDER BY pp.created_at DESC) FROM public.purchased_packages pp WHERE lower(pp.user_email) = v_email), '[]'::JSONB),
            'transactions', COALESCE((SELECT jsonb_agg(tx) FROM (SELECT * FROM public.transactions WHERE lower(user_email) = v_email ORDER BY created_at DESC LIMIT 500) tx), '[]'::JSONB),
            'kyc', COALESCE((SELECT jsonb_agg(k ORDER BY k.submitted_at DESC) FROM public.kyc_verifications k WHERE lower(k.user_email) = v_email), '[]'::JSONB),
            'referred_users', COALESCE((
                SELECT jsonb_agg(r ORDER BY r.created_at DESC)
                FROM public.profiles r
                WHERE lower(r.email) <> v_email
                  AND (
                      lower(COALESCE(r.sponsor_email, '')) = v_email
                      OR (v_ref_code <> '' AND upper(COALESCE(r.sponsor_code, '')) = v_ref_code)
                  )
            ), '[]'::JSONB)
        );

    ELSIF p_action = 'admin_update_withdrawal' THEN
        RETURN public.admin_update_withdrawal_atomic(
            p_payload->>'tx_id',
            p_payload->>'status',
            p_payload->>'user_email',
            NULLIF(p_payload->>'amount', '')::NUMERIC,
            COALESCE(p_payload->>'admin_email', 'admin')
        );

    ELSIF p_action = 'admin_update_kyc' THEN
        RETURN public.admin_update_kyc_atomic(
            p_payload->>'kyc_id',
            p_payload->>'status',
            p_payload->>'user_email',
            p_payload->>'rejection_reason',
            COALESCE(p_payload->>'admin_email', 'admin')
        );

    ELSIF p_action = 'admin_manual_roi_credit' THEN
        RETURN public.admin_manual_roi_credit_atomic(
            p_payload->>'pkg_id',
            NULLIF(p_payload->>'custom_amount', '')::NUMERIC,
            p_payload->>'target_date',
            p_payload->>'custom_note',
            COALESCE(p_payload->>'admin_email', 'admin')
        );

    ELSIF p_action = 'admin_log_audit' THEN
        INSERT INTO public.admin_audit_logs (admin_email, action, target_user, details, created_at)
        VALUES (
            lower(BTRIM(COALESCE(p_payload->>'admin_email', 'admin'))),
            BTRIM(COALESCE(p_payload->>'action', 'ADMIN_ACTION')),
            NULLIF(BTRIM(COALESCE(p_payload->>'target_user', '')), ''),
            NULLIF(BTRIM(COALESCE(p_payload->>'details', '')), ''),
            NOW()
        )
        RETURNING to_jsonb(admin_audit_logs.*) INTO v_row;
        RETURN jsonb_build_object('ok', TRUE, 'data', v_row);

    -- === EXISTING OXAPAY, PACKAGE & CRON ACTIONS ===
    ELSIF p_action = 'insert_pending_deposit' THEN
        INSERT INTO public.deposits (user_id, user_email, order_id, amount, currency, to_currency, gateway_fee, net_amount, status)
        VALUES (
            (p_payload->>'user_id')::UUID, lower(BTRIM(p_payload->>'user_email')), BTRIM(p_payload->>'order_id'),
            (p_payload->>'amount')::NUMERIC(18, 6), COALESCE(NULLIF(BTRIM(p_payload->>'currency'), ''), 'USD'),
            COALESCE(NULLIF(BTRIM(p_payload->>'to_currency'), ''), 'USDT'), COALESCE((p_payload->>'gateway_fee')::NUMERIC(18, 6), 0),
            COALESCE((p_payload->>'net_amount')::NUMERIC(18, 6), 0), COALESCE(NULLIF(BTRIM(p_payload->>'status'), ''), 'pending')
        ) RETURNING to_jsonb(deposits.*) INTO v_row;
        RETURN jsonb_build_object('ok', TRUE, 'data', v_row);

    ELSIF p_action = 'update_deposit_by_order_id' THEN
        v_order_id := BTRIM(COALESCE(p_payload->>'order_id', ''));
        UPDATE public.deposits
        SET oxapay_track_id = CASE WHEN (p_payload ? 'oxapay_track_id') THEN NULLIF(BTRIM(p_payload->>'oxapay_track_id'), '') ELSE oxapay_track_id END,
            payment_url = CASE WHEN (p_payload ? 'payment_url') THEN NULLIF(BTRIM(p_payload->>'payment_url'), '') ELSE payment_url END,
            expires_at = CASE WHEN (p_payload ? 'expires_at') THEN NULLIF(BTRIM(p_payload->>'expires_at'), '')::TIMESTAMPTZ ELSE expires_at END,
            status = CASE WHEN (p_payload ? 'status') THEN BTRIM(p_payload->>'status') ELSE status END,
            tx_hash = CASE WHEN (p_payload ? 'tx_hash') THEN NULLIF(BTRIM(p_payload->>'tx_hash'), '') ELSE tx_hash END,
            network = CASE WHEN (p_payload ? 'network') THEN NULLIF(BTRIM(p_payload->>'network'), '') ELSE network END,
            paid_currency = CASE WHEN (p_payload ? 'paid_currency') THEN NULLIF(BTRIM(p_payload->>'paid_currency'), '') ELSE paid_currency END,
            failure_reason = CASE WHEN (p_payload ? 'failure_reason') THEN p_payload->>'failure_reason' ELSE failure_reason END,
            webhook_payload = CASE WHEN (p_payload ? 'webhook_payload') THEN p_payload->'webhook_payload' ELSE webhook_payload END,
            updated_at = NOW()
        WHERE order_id = v_order_id RETURNING to_jsonb(deposits.*) INTO v_row;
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
            ) VALUES (
                COALESCE(NULLIF(BTRIM(p_payload->>'provider'), ''), 'oxapay'), BTRIM(p_payload->>'event_key'),
                NULLIF(BTRIM(p_payload->>'order_id'), ''), NULLIF(BTRIM(p_payload->>'oxapay_track_id'), ''),
                NULLIF(BTRIM(p_payload->>'tx_hash'), ''), NULLIF(BTRIM(p_payload->>'event_type'), ''),
                NULLIF(BTRIM(p_payload->>'payment_status'), ''), COALESCE((p_payload->>'hmac_valid')::BOOLEAN, FALSE),
                COALESCE(NULLIF(BTRIM(p_payload->>'processing_status'), ''), 'received'), p_payload->>'failure_reason',
                COALESCE(p_payload->'payload', '{}'::JSONB)
            ) RETURNING to_jsonb(payment_webhook_events.*) INTO v_row;
            RETURN jsonb_build_object('ok', TRUE, 'duplicate', FALSE, 'data', v_row);
        EXCEPTION WHEN unique_violation THEN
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
        WHERE id = v_deposit_id RETURNING to_jsonb(deposits.*) INTO v_row;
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
