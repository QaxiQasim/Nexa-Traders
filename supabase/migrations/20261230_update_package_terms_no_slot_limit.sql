-- Nexa Traders Package Terms Update Migration
-- Updates active purchased_packages to the new 6-tier ROI schedule (30% Monthly Rate, 6-Month Duration, No Slot Limits):
--   Spark  ($100):    $1.00/day,  75% ROI, $175 Total Return
--   Boost  ($300):    $3.00/day,  80% ROI, $540 Total Return
--   Pulse  ($500):    $5.10/day,  85% ROI, $925 Total Return
--   Rise   ($1,000):  $10.50/day, 90% ROI, $1,900 Total Return
--   Titan  ($5,000):  $54.10/day, 95% ROI, $9,750 Total Return
--   Supreme($10,000): $111.10/day, 100% ROI, $20,000 Total Return
-- Preserves all users, wallet balances, earned_roi, and transaction history untouched.

-- 1. Synchronize active packages in public.purchased_packages with updated canonical Daily ROI & Total Return Caps
UPDATE public.purchased_packages
SET daily_roi = 1.00,
    total_roi_cap = 175.00,
    remaining_roi = GREATEST(0, ROUND((175.00 - COALESCE(earned_roi, 0))::NUMERIC, 2)),
    status = CASE WHEN GREATEST(0, ROUND((175.00 - COALESCE(earned_roi, 0))::NUMERIC, 2)) <= 0 THEN 'COMPLETED' ELSE 'ACTIVE' END
WHERE lower(package_name) = 'spark'
  AND amount = 100
  AND upper(COALESCE(status, 'ACTIVE')) = 'ACTIVE';

UPDATE public.purchased_packages
SET daily_roi = 3.00,
    total_roi_cap = 540.00,
    remaining_roi = GREATEST(0, ROUND((540.00 - COALESCE(earned_roi, 0))::NUMERIC, 2)),
    status = CASE WHEN GREATEST(0, ROUND((540.00 - COALESCE(earned_roi, 0))::NUMERIC, 2)) <= 0 THEN 'COMPLETED' ELSE 'ACTIVE' END
WHERE lower(package_name) = 'boost'
  AND amount = 300
  AND upper(COALESCE(status, 'ACTIVE')) = 'ACTIVE';

UPDATE public.purchased_packages
SET daily_roi = 5.10,
    total_roi_cap = 925.00,
    remaining_roi = GREATEST(0, ROUND((925.00 - COALESCE(earned_roi, 0))::NUMERIC, 2)),
    status = CASE WHEN GREATEST(0, ROUND((925.00 - COALESCE(earned_roi, 0))::NUMERIC, 2)) <= 0 THEN 'COMPLETED' ELSE 'ACTIVE' END
WHERE lower(package_name) = 'pulse'
  AND amount = 500
  AND upper(COALESCE(status, 'ACTIVE')) = 'ACTIVE';

UPDATE public.purchased_packages
SET daily_roi = 10.50,
    total_roi_cap = 1900.00,
    remaining_roi = GREATEST(0, ROUND((1900.00 - COALESCE(earned_roi, 0))::NUMERIC, 2)),
    status = CASE WHEN GREATEST(0, ROUND((1900.00 - COALESCE(earned_roi, 0))::NUMERIC, 2)) <= 0 THEN 'COMPLETED' ELSE 'ACTIVE' END
WHERE lower(package_name) = 'rise'
  AND amount = 1000
  AND upper(COALESCE(status, 'ACTIVE')) = 'ACTIVE';

UPDATE public.purchased_packages
SET daily_roi = 54.10,
    total_roi_cap = 9750.00,
    remaining_roi = GREATEST(0, ROUND((9750.00 - COALESCE(earned_roi, 0))::NUMERIC, 2)),
    status = CASE WHEN GREATEST(0, ROUND((9750.00 - COALESCE(earned_roi, 0))::NUMERIC, 2)) <= 0 THEN 'COMPLETED' ELSE 'ACTIVE' END
WHERE lower(package_name) = 'titan'
  AND amount = 5000
  AND upper(COALESCE(status, 'ACTIVE')) = 'ACTIVE';

UPDATE public.purchased_packages
SET daily_roi = ROUND((amount * 0.01111)::NUMERIC, 2),
    total_roi_cap = ROUND((amount * 2.00)::NUMERIC, 2),
    remaining_roi = GREATEST(0, ROUND((ROUND((amount * 2.00)::NUMERIC, 2) - COALESCE(earned_roi, 0))::NUMERIC, 2)),
    status = CASE WHEN GREATEST(0, ROUND((ROUND((amount * 2.00)::NUMERIC, 2) - COALESCE(earned_roi, 0))::NUMERIC, 2)) <= 0 THEN 'COMPLETED' ELSE 'ACTIVE' END
WHERE lower(package_name) = 'supreme'
  AND amount >= 10000
  AND upper(COALESCE(status, 'ACTIVE')) = 'ACTIVE';

-- 2. Update admin_manual_roi_credit_atomic fallback multiplier (1.75 / 0.01) & align daily_roi_payouts schema columns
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
    v_date_tag TEXT := COALESCE(NULLIF(BTRIM(COALESCE(p_target_date, '')), ''), TO_CHAR(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD'));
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
    v_bal_before NUMERIC;
    v_new_wallet NUMERIC;
    v_desc TEXT;
    v_tx_id UUID;
BEGIN
    IF v_pkg_id = '' THEN
        RETURN jsonb_build_object('ok', FALSE, 'success', FALSE, 'message', 'Package ID is required.');
    END IF;

    SELECT * INTO v_pkg FROM public.purchased_packages WHERE id = v_pkg_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', FALSE, 'success', FALSE, 'message', format('Package ID "%s" not found in Supabase database.', v_pkg_id));
    END IF;

    v_cap := COALESCE(v_pkg.total_roi_cap, ROUND((v_pkg.amount * 1.75)::NUMERIC, 2));
    v_current_earned := COALESCE(v_pkg.earned_roi, 0);
    v_current_remaining := GREATEST(0, COALESCE(v_pkg.remaining_roi, v_cap - v_current_earned));

    IF v_current_remaining <= 0 THEN
        RETURN jsonb_build_object('ok', FALSE, 'success', FALSE, 'message', 'Package has already reached its maximum ROI cap.');
    END IF;

    v_credit := COALESCE(p_custom_amount, v_pkg.daily_roi, ROUND((v_pkg.amount * 0.01)::NUMERIC, 2));
    IF v_credit IS NULL OR v_credit <= 0 THEN
        RETURN jsonb_build_object('ok', FALSE, 'success', FALSE, 'message', 'Invalid ROI credit amount.');
    END IF;

    v_credit := LEAST(ROUND(v_credit::NUMERIC, 2), ROUND(v_current_remaining::NUMERIC, 2));
    v_new_earned := ROUND((v_current_earned + v_credit)::NUMERIC, 2);
    v_new_remaining := GREATEST(0, ROUND((v_cap - v_new_earned)::NUMERIC, 2));
    v_new_status := CASE WHEN v_new_remaining <= 0 THEN 'COMPLETED' ELSE 'ACTIVE' END;

    UPDATE public.purchased_packages
    SET earned_roi = v_new_earned, remaining_roi = v_new_remaining, status = v_new_status
    WHERE id = v_pkg.id;

    SELECT * INTO v_profile FROM public.profiles WHERE lower(email) = lower(v_pkg.user_email) FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', FALSE, 'success', FALSE, 'message', 'Target user profile not found.');
    END IF;

    v_bal_before := ROUND(COALESCE(v_profile.wallet_balance, 0)::NUMERIC, 2);
    v_new_wallet := ROUND((v_bal_before + v_credit)::NUMERIC, 2);
    UPDATE public.profiles SET wallet_balance = v_new_wallet WHERE id = v_profile.id;

    v_desc := format(
        'Manual Admin Daily ROI Credit — %s [%s]%s [ROI-DAY:%s|PKG:%s]',
        v_pkg.package_name,
        v_pkg.id,
        CASE WHEN v_note IS NOT NULL THEN format(' (%s)', v_note) ELSE '' END,
        v_date_tag,
        v_pkg.id
    );

    INSERT INTO public.transactions (user_email, type, amount, status, description, created_at)
    VALUES (v_profile.email, 'DAILY_ROI', v_credit, 'COMPLETED', v_desc, NOW())
    RETURNING id INTO v_tx_id;

    IF v_date_tag ~ '^\d{4}-\d{2}-\d{2}$' THEN
        INSERT INTO public.daily_roi_payouts (
            package_id, payout_date_utc, user_email, package_name,
            payout_amount, wallet_before, wallet_after, trigger_source, transaction_id
        )
        VALUES (
            v_pkg.id, v_date_tag::DATE, lower(v_profile.email), v_pkg.package_name,
            v_credit, v_bal_before, v_new_wallet, format('manual_admin:%s', v_admin), v_tx_id
        )
        ON CONFLICT (package_id, payout_date_utc) DO NOTHING;
    END IF;

    INSERT INTO public.admin_audit_logs (admin_email, action, target_user, details, created_at)
    VALUES (
        v_admin,
        'MANUAL_ROI_CREDIT',
        v_profile.email,
        format('Credited $%s USDT Daily ROI for package %s (%s) [Date: %s]. Updated wallet: $%s USDT.',
            TO_CHAR(v_credit, 'FM999999990.00'), v_pkg.id, v_pkg.package_name, v_date_tag, TO_CHAR(v_new_wallet, 'FM999999990.00')
        ),
        NOW()
    );

    RETURN jsonb_build_object(
        'ok', TRUE, 'success', TRUE, 'amountCredited', v_credit, 'userEmail', v_profile.email,
        'updatedWallet', v_new_wallet, 'dateTag', v_date_tag, 'newEarned', v_new_earned,
        'newRemaining', v_new_remaining, 'newStatus', v_new_status
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_manual_roi_credit_atomic(TEXT, NUMERIC, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_manual_roi_credit_atomic(TEXT, NUMERIC, TEXT, TEXT, TEXT) TO service_role;
