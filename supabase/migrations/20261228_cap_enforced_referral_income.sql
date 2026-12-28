-- Nexa Traders: Cap-Enforced 10% Direct Referral Income (Combined ROI + Referral Package Cap)
-- Business Rules:
--   1. Sponsor MUST have an ACTIVE package with remaining cap > $0 to receive 10% direct referral income.
--   2. Every $1 credited as Direct Referral Income is deducted from the sponsor's active package remaining cap
--      (advancing earned_roi & the package progress bar FIFO across active packages).
--   3. If 10% direct referral income exceeds the sponsor's total remaining cap (e.g., $100 package with $185 cap
--      referring a $10,000 package whose 10% is $1,000), the sponsor receives ONLY their remaining cap ($185),
--      their package reaches 100% COMPLETED, and the overflow ($815) is lapsed/forfeited.
--   4. If the sponsor has NO active package or $0 remaining cap, $0 is credited and a MISSED_BONUS (LAPSED)
--      record is logged with UTC date & time.

-- 1. Extend referral_bonus_payouts to audit raw vs credited vs lapsed overflow
ALTER TABLE public.referral_bonus_payouts
    ADD COLUMN IF NOT EXISTS raw_bonus_amount NUMERIC(18, 6) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS lapsed_amount NUMERIC(18, 6) NOT NULL DEFAULT 0;

DO $$
DECLARE
    v_constraint_name TEXT;
BEGIN
    SELECT conname
    INTO v_constraint_name
    FROM pg_constraint
    WHERE conrelid = 'public.referral_bonus_payouts'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%bonus_amount%';

    IF v_constraint_name IS NOT NULL THEN
        EXECUTE format('ALTER TABLE public.referral_bonus_payouts DROP CONSTRAINT %I', v_constraint_name);
    END IF;
END;
$$;

ALTER TABLE public.referral_bonus_payouts
    ADD CONSTRAINT referral_bonus_payouts_bonus_amount_nonneg CHECK (bonus_amount >= 0);

-- 2. Replace activate_package_atomic with strict Cap-Enforced 10% Direct Referral Logic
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
    v_sponsor_pkg public.purchased_packages%ROWTYPE;

    v_raw_bonus NUMERIC(18, 2) := 0;
    v_total_available_cap NUMERIC(18, 2) := 0;
    v_actual_bonus NUMERIC(18, 2) := 0;
    v_lapsed_amount NUMERIC(18, 2) := 0;
    v_remaining_to_deduct NUMERIC(18, 2) := 0;
    v_pkg_cap NUMERIC(18, 2);
    v_pkg_earned NUMERIC(18, 2);
    v_pkg_cap_left NUMERIC(18, 2);
    v_deduct NUMERIC(18, 2);
    v_pkg_new_earned NUMERIC(18, 2);
    v_pkg_new_remaining NUMERIC(18, 2);
    v_pkg_new_status TEXT;
    v_sponsor_pkgs_updated INTEGER := 0;

    v_sponsor_bal_before NUMERIC(18, 2) := 0;
    v_sponsor_bal_after NUMERIC(18, 2) := 0;
    v_ref_tx_id UUID;
    v_ref_desc TEXT;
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
            'referral_bonus_amount', 0,
            'referral_raw_amount', 0,
            'referral_lapsed_amount', 0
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
        id, user_email, package_name, amount, daily_roi, total_roi_cap,
        earned_roi, remaining_roi, purchase_date, expiry_date, status, created_at
    )
    VALUES (
        v_pkg_id, v_email, v_pkg_name, v_amount, v_daily_roi, v_total_cap,
        0, v_total_cap, v_purchase_date, v_expiry_date, 'ACTIVE', NOW()
    )
    RETURNING * INTO v_new_pkg;

    -- Record purchaser transaction with exact UTC timestamp
    IF v_method = 'WALLET' THEN
        v_purchase_desc := FORMAT(
            'Activated %s Plan [%s] · $%s USDT ($%s/day @ 04:00 AM UTC · Max Cap $%s)%s',
            v_pkg_name,
            v_pkg_id,
            TO_CHAR(v_amount, 'FM999999990.00'),
            TO_CHAR(v_daily_roi, 'FM999999990.00'),
            TO_CHAR(v_total_cap, 'FM999999990.00'),
            CASE WHEN v_promo IS NOT NULL THEN ' [Promo: ' || v_promo || ']' ELSE '' END
        );
    ELSE
        v_purchase_desc := FORMAT(
            'BEP20 Direct Package Activation (%s Plan [%s] · Max Cap $%s)%s%s',
            v_pkg_name,
            v_pkg_id,
            TO_CHAR(v_total_cap, 'FM999999990.00'),
            CASE WHEN v_promo IS NOT NULL THEN ' [Promo: ' || v_promo || ']' ELSE '' END,
            CASE WHEN v_tx_hash IS NOT NULL THEN ' [TxHash: ' || v_tx_hash || ']' ELSE '' END
        );
    END IF;

    INSERT INTO public.transactions (
        user_email, type, amount, status, description, created_at
    )
    VALUES (
        v_email, 'PACKAGE_PURCHASE', -v_amount, 'COMPLETED', v_purchase_desc, NOW()
    )
    RETURNING id INTO v_purchase_tx_id;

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

    -- Cap-Enforced 10% Direct Referral Income Processing
    IF v_sponsor_found AND lower(v_sponsor.email) <> v_email THEN
        -- Backfill sponsor link on purchaser profile if missing
        IF v_purchaser.sponsor_email IS NULL OR v_purchaser.sponsor_code IS NULL THEN
            UPDATE public.profiles
            SET sponsor_email = COALESCE(sponsor_email, lower(v_sponsor.email)),
                sponsor_code = COALESCE(sponsor_code, v_sponsor.referral_code)
            WHERE id = v_purchaser.id;
        END IF;

        v_raw_bonus := ROUND((v_amount * 0.10)::NUMERIC, 2);
        v_sponsor_bal_before := ROUND(COALESCE(v_sponsor.wallet_balance, 0)::NUMERIC, 2);
        v_sponsor_bal_after := v_sponsor_bal_before;

        IF v_raw_bonus > 0 THEN
            -- Lock all ACTIVE sponsor packages FIFO and compute total remaining earning cap
            v_total_available_cap := 0;
            FOR v_sponsor_pkg IN
                SELECT *
                FROM public.purchased_packages
                WHERE lower(user_email) = lower(v_sponsor.email)
                  AND upper(COALESCE(status, 'ACTIVE')) = 'ACTIVE'
                ORDER BY created_at ASC, id ASC
                FOR UPDATE
            LOOP
                v_pkg_cap := ROUND(COALESCE(v_sponsor_pkg.total_roi_cap, v_sponsor_pkg.amount * 1.85)::NUMERIC, 2);
                v_pkg_earned := ROUND(COALESCE(v_sponsor_pkg.earned_roi, 0)::NUMERIC, 2);
                v_pkg_cap_left := GREATEST(0, ROUND((v_pkg_cap - v_pkg_earned)::NUMERIC, 2));
                v_total_available_cap := ROUND((v_total_available_cap + v_pkg_cap_left)::NUMERIC, 2);
            END LOOP;

            IF v_total_available_cap <= 0 THEN
                -- Sponsor has NO active package or $0 remaining cap -> entire 10% reward lapses
                v_actual_bonus := 0;
                v_lapsed_amount := v_raw_bonus;

                INSERT INTO public.transactions (
                    user_email, type, amount, status, description, created_at
                )
                VALUES (
                    lower(v_sponsor.email),
                    'MISSED_BONUS',
                    0,
                    'LAPSED',
                    FORMAT(
                        'Missed $%s USDT Direct Referral Income from %s (%s Plan · $%s) — No active package or remaining cap available [REF-PKG:%s]',
                        TO_CHAR(v_raw_bonus, 'FM999999990.00'),
                        v_email,
                        v_pkg_name,
                        TO_CHAR(v_amount, 'FM999999990.00'),
                        v_pkg_id
                    ),
                    NOW()
                )
                RETURNING id INTO v_ref_tx_id;

                INSERT INTO public.referral_bonus_payouts (
                    package_id, purchaser_email, sponsor_email, package_name,
                    package_amount, bonus_rate, bonus_amount, raw_bonus_amount, lapsed_amount, transaction_id
                )
                VALUES (
                    v_pkg_id, v_email, lower(v_sponsor.email), v_pkg_name,
                    v_amount, 0.1000, 0, v_raw_bonus, v_lapsed_amount, v_ref_tx_id
                );
            ELSE
                -- Credit up to sponsor's available remaining cap; any overflow is lapsed
                v_actual_bonus := ROUND(LEAST(v_raw_bonus, v_total_available_cap)::NUMERIC, 2);
                v_lapsed_amount := GREATEST(0, ROUND((v_raw_bonus - v_actual_bonus)::NUMERIC, 2));
                v_remaining_to_deduct := v_actual_bonus;

                -- Deduct credited referral income from sponsor's active packages FIFO (advances progress bar & completes at 100%)
                FOR v_sponsor_pkg IN
                    SELECT *
                    FROM public.purchased_packages
                    WHERE lower(user_email) = lower(v_sponsor.email)
                      AND upper(COALESCE(status, 'ACTIVE')) = 'ACTIVE'
                    ORDER BY created_at ASC, id ASC
                    FOR UPDATE
                LOOP
                    EXIT WHEN v_remaining_to_deduct <= 0;

                    v_pkg_cap := ROUND(COALESCE(v_sponsor_pkg.total_roi_cap, v_sponsor_pkg.amount * 1.85)::NUMERIC, 2);
                    v_pkg_earned := ROUND(COALESCE(v_sponsor_pkg.earned_roi, 0)::NUMERIC, 2);
                    v_pkg_cap_left := GREATEST(0, ROUND((v_pkg_cap - v_pkg_earned)::NUMERIC, 2));

                    IF v_pkg_cap_left <= 0 THEN
                        UPDATE public.purchased_packages
                        SET remaining_roi = 0,
                            status = 'COMPLETED'
                        WHERE id = v_sponsor_pkg.id;
                        CONTINUE;
                    END IF;

                    v_deduct := ROUND(LEAST(v_remaining_to_deduct, v_pkg_cap_left)::NUMERIC, 2);
                    v_pkg_new_earned := ROUND((v_pkg_earned + v_deduct)::NUMERIC, 2);
                    v_pkg_new_remaining := GREATEST(0, ROUND((v_pkg_cap - v_pkg_new_earned)::NUMERIC, 2));
                    v_pkg_new_status := CASE WHEN v_pkg_new_remaining <= 0 THEN 'COMPLETED' ELSE 'ACTIVE' END;

                    UPDATE public.purchased_packages
                    SET earned_roi = v_pkg_new_earned,
                        remaining_roi = v_pkg_new_remaining,
                        status = v_pkg_new_status
                    WHERE id = v_sponsor_pkg.id;

                    v_remaining_to_deduct := GREATEST(0, ROUND((v_remaining_to_deduct - v_deduct)::NUMERIC, 2));
                    v_sponsor_pkgs_updated := v_sponsor_pkgs_updated + 1;
                END LOOP;

                -- Credit capped bonus to sponsor wallet
                v_sponsor_bal_after := ROUND((v_sponsor_bal_before + v_actual_bonus)::NUMERIC, 2);

                UPDATE public.profiles
                SET wallet_balance = v_sponsor_bal_after
                WHERE id = v_sponsor.id;

                IF v_lapsed_amount > 0 THEN
                    v_ref_desc := FORMAT(
                        '10%% Direct Referral Income (Capped) — +$%s USDT from %s (%s Plan · $%s) | $%s overflow lapsed due to package cap [REF-PKG:%s]',
                        TO_CHAR(v_actual_bonus, 'FM999999990.00'),
                        v_email,
                        v_pkg_name,
                        TO_CHAR(v_amount, 'FM999999990.00'),
                        TO_CHAR(v_lapsed_amount, 'FM999999990.00'),
                        v_pkg_id
                    );
                ELSE
                    v_ref_desc := FORMAT(
                        '10%% Direct Referral Income — +$%s USDT from %s (%s Plan · $%s) | Deducted from Active Package Cap [REF-PKG:%s]',
                        TO_CHAR(v_actual_bonus, 'FM999999990.00'),
                        v_email,
                        v_pkg_name,
                        TO_CHAR(v_amount, 'FM999999990.00'),
                        v_pkg_id
                    );
                END IF;

                INSERT INTO public.transactions (
                    user_email, type, amount, status, description, created_at
                )
                VALUES (
                    lower(v_sponsor.email),
                    'REFERRAL_BONUS',
                    v_actual_bonus,
                    'COMPLETED',
                    v_ref_desc,
                    NOW()
                )
                RETURNING id INTO v_ref_tx_id;

                INSERT INTO public.referral_bonus_payouts (
                    package_id, purchaser_email, sponsor_email, package_name,
                    package_amount, bonus_rate, bonus_amount, raw_bonus_amount, lapsed_amount, transaction_id
                )
                VALUES (
                    v_pkg_id, v_email, lower(v_sponsor.email), v_pkg_name,
                    v_amount, 0.1000, v_actual_bonus, v_raw_bonus, v_lapsed_amount, v_ref_tx_id
                );
            END IF;
        END IF;
    END IF;

    RETURN jsonb_build_object(
        'ok', TRUE,
        'idempotent', FALSE,
        'package', to_jsonb(v_new_pkg),
        'wallet_balance', v_purchaser_bal_after,
        'purchase_tx_id', v_purchase_tx_id,
        'referral_credited', (v_sponsor_found AND v_actual_bonus > 0),
        'sponsor_email', CASE WHEN v_sponsor_found THEN lower(v_sponsor.email) ELSE NULL END,
        'referral_bonus_amount', v_actual_bonus,
        'referral_raw_amount', v_raw_bonus,
        'referral_lapsed_amount', v_lapsed_amount,
        'sponsor_packages_updated', v_sponsor_pkgs_updated,
        'sponsor_new_balance', CASE WHEN v_sponsor_found THEN v_sponsor_bal_after ELSE NULL END,
        'referral_tx_id', v_ref_tx_id
    );
END;
$$;

REVOKE ALL ON FUNCTION public.activate_package_atomic(TEXT, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.activate_package_atomic(TEXT, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT)
    TO service_role;
