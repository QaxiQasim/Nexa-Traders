-- Nexa Traders: OxaPay Deposit Integration Migration (Non-Destructive & Idempotent)
-- Preserves all existing users, profiles, wallet balances, packages, transactions, and withdrawals.
-- Scope: Deposits only (manual withdrawals remain untouched).

-- 1. Deposits Table
CREATE TABLE IF NOT EXISTS public.deposits (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    user_email TEXT NOT NULL,
    order_id TEXT NOT NULL UNIQUE,
    oxapay_track_id TEXT UNIQUE,
    tx_hash TEXT,
    amount NUMERIC(18, 6) NOT NULL CHECK (amount > 0),
    currency TEXT NOT NULL DEFAULT 'USD',
    to_currency TEXT NOT NULL DEFAULT 'USDT',
    paid_currency TEXT,
    network TEXT,
    gateway_fee NUMERIC(18, 6) NOT NULL DEFAULT 0 CHECK (gateway_fee >= 0),
    net_amount NUMERIC(18, 6) NOT NULL DEFAULT 0 CHECK (net_amount >= 0),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paying', 'confirmed', 'expired', 'failed', 'underpaid')),
    payment_url TEXT,
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    confirmed_at TIMESTAMPTZ,
    webhook_payload JSONB,
    failure_reason TEXT,
    admin_reviewed BOOLEAN NOT NULL DEFAULT FALSE,
    admin_review_note TEXT,
    admin_reviewed_at TIMESTAMPTZ,
    admin_reviewed_by TEXT
);

CREATE INDEX IF NOT EXISTS idx_deposits_user_id_created_at
    ON public.deposits (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_deposits_user_email_created_at
    ON public.deposits (lower(user_email), created_at DESC);

CREATE INDEX IF NOT EXISTS idx_deposits_status_created_at
    ON public.deposits (status, created_at DESC);

-- Prevent duplicate blockchain TXID crediting across different orders
CREATE UNIQUE INDEX IF NOT EXISTS idx_deposits_confirmed_tx_hash_unique
    ON public.deposits (lower(tx_hash))
    WHERE tx_hash IS NOT NULL AND tx_hash <> '' AND status = 'confirmed';

-- 2. Wallet Transactions Table (immutable credit ledger linked 1:1 to deposits)
CREATE TABLE IF NOT EXISTS public.wallet_transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    user_email TEXT NOT NULL,
    deposit_id UUID UNIQUE REFERENCES public.deposits(id) ON DELETE RESTRICT,
    type TEXT NOT NULL DEFAULT 'deposit',
    order_id TEXT,
    oxapay_track_id TEXT,
    tx_hash TEXT,
    gross_amount NUMERIC(18, 6) NOT NULL CHECK (gross_amount >= 0),
    gateway_fee NUMERIC(18, 6) NOT NULL DEFAULT 0 CHECK (gateway_fee >= 0),
    net_amount NUMERIC(18, 6) NOT NULL CHECK (net_amount >= 0),
    currency TEXT NOT NULL DEFAULT 'USDT',
    network TEXT,
    balance_before NUMERIC(18, 6),
    balance_after NUMERIC(18, 6),
    status TEXT NOT NULL DEFAULT 'confirmed',
    description TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wallet_transactions_user_id_created_at
    ON public.wallet_transactions (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_wallet_transactions_order_id
    ON public.wallet_transactions (order_id);

-- 3. Payment Webhook Events Audit & Idempotency Table
CREATE TABLE IF NOT EXISTS public.payment_webhook_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    provider TEXT NOT NULL DEFAULT 'oxapay',
    event_key TEXT NOT NULL UNIQUE,
    order_id TEXT,
    oxapay_track_id TEXT,
    tx_hash TEXT,
    event_type TEXT,
    payment_status TEXT,
    hmac_valid BOOLEAN NOT NULL DEFAULT FALSE,
    processing_status TEXT NOT NULL DEFAULT 'received',
    failure_reason TEXT,
    payload JSONB NOT NULL,
    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    processed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_payment_webhook_events_track_id
    ON public.payment_webhook_events (oxapay_track_id, received_at DESC);

CREATE INDEX IF NOT EXISTS idx_payment_webhook_events_order_id
    ON public.payment_webhook_events (order_id, received_at DESC);

-- 4. Row-Level Security: Lock down all three payment tables to server-side service_role only
ALTER TABLE public.deposits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wallet_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_webhook_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.deposits FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.wallet_transactions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.payment_webhook_events FROM PUBLIC, anon, authenticated;

GRANT ALL ON public.deposits TO service_role;
GRANT ALL ON public.wallet_transactions TO service_role;
GRANT ALL ON public.payment_webhook_events TO service_role;

-- 5. Atomic Deposit Confirmation & Wallet Credit RPC (Single ACID Transaction)
CREATE OR REPLACE FUNCTION public.confirm_oxapay_deposit(
    p_order_id TEXT,
    p_track_id TEXT,
    p_tx_hash TEXT,
    p_network TEXT,
    p_paid_currency TEXT,
    p_gross_amount NUMERIC,
    p_gateway_fee NUMERIC,
    p_net_amount NUMERIC,
    p_webhook_payload JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_deposit public.deposits%ROWTYPE;
    v_profile public.profiles%ROWTYPE;
    v_existing_tx_count INTEGER;
    v_balance_before NUMERIC(18, 6);
    v_balance_after NUMERIC(18, 6);
    v_wallet_tx_id UUID;
    v_clean_tx_hash TEXT := NULLIF(BTRIM(COALESCE(p_tx_hash, '')), '');
    v_clean_network TEXT := NULLIF(BTRIM(COALESCE(p_network, '')), '');
    v_clean_paid_currency TEXT := NULLIF(BTRIM(COALESCE(p_paid_currency, '')), '');
    v_safe_fee NUMERIC(18, 6) := GREATEST(0, ROUND(COALESCE(p_gateway_fee, 0)::NUMERIC, 6));
    v_safe_net NUMERIC(18, 6) := GREATEST(0, ROUND(COALESCE(p_net_amount, 0)::NUMERIC, 6));
    v_safe_gross NUMERIC(18, 6) := GREATEST(0, ROUND(COALESCE(p_gross_amount, 0)::NUMERIC, 6));
BEGIN
    IF p_order_id IS NULL OR BTRIM(p_order_id) = '' THEN
        RETURN jsonb_build_object('ok', FALSE, 'error', 'MISSING_ORDER_ID');
    END IF;

    -- Lock deposit row FOR UPDATE to prevent concurrent double-crediting
    SELECT *
    INTO v_deposit
    FROM public.deposits
    WHERE order_id = p_order_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', FALSE, 'error', 'DEPOSIT_NOT_FOUND');
    END IF;

    -- Idempotency: already confirmed -> return cleanly without crediting again
    IF v_deposit.status = 'confirmed' THEN
        RETURN jsonb_build_object(
            'ok', TRUE,
            'idempotent', TRUE,
            'already_confirmed', TRUE,
            'deposit_id', v_deposit.id,
            'user_id', v_deposit.user_id,
            'net_amount', v_deposit.net_amount
        );
    END IF;

    -- Verify track_id matches the stored OxaPay track_id
    IF v_deposit.oxapay_track_id IS NOT NULL
       AND p_track_id IS NOT NULL
       AND v_deposit.oxapay_track_id <> p_track_id THEN
        UPDATE public.deposits
        SET failure_reason = 'TRACK_ID_MISMATCH',
            updated_at = NOW(),
            webhook_payload = p_webhook_payload
        WHERE id = v_deposit.id;

        RETURN jsonb_build_object('ok', FALSE, 'error', 'TRACK_ID_MISMATCH');
    END IF;

    -- Reject non-positive net credit
    IF v_safe_net <= 0 THEN
        UPDATE public.deposits
        SET status = 'failed',
            failure_reason = 'INVALID_NET_AMOUNT',
            updated_at = NOW(),
            webhook_payload = p_webhook_payload
        WHERE id = v_deposit.id;

        RETURN jsonb_build_object('ok', FALSE, 'error', 'INVALID_NET_AMOUNT');
    END IF;

    -- Reject underpayment / amount mismatch (tolerance 0.01 USD)
    IF v_safe_gross + 0.01 < v_deposit.amount THEN
        UPDATE public.deposits
        SET status = 'underpaid',
            tx_hash = COALESCE(v_clean_tx_hash, tx_hash),
            network = COALESCE(v_clean_network, network),
            paid_currency = COALESCE(v_clean_paid_currency, paid_currency),
            gateway_fee = v_safe_fee,
            net_amount = 0,
            failure_reason = FORMAT('UNDERPAID: expected %s %s, received %s', v_deposit.amount, v_deposit.currency, v_safe_gross),
            updated_at = NOW(),
            webhook_payload = p_webhook_payload
        WHERE id = v_deposit.id;

        RETURN jsonb_build_object('ok', FALSE, 'error', 'AMOUNT_MISMATCH_UNDERPAID');
    END IF;

    -- Prevent duplicate blockchain TXID across other confirmed deposits
    IF v_clean_tx_hash IS NOT NULL THEN
        SELECT COUNT(*)
        INTO v_existing_tx_count
        FROM public.deposits
        WHERE lower(tx_hash) = lower(v_clean_tx_hash)
          AND status = 'confirmed'
          AND id <> v_deposit.id;

        IF v_existing_tx_count > 0 THEN
            UPDATE public.deposits
            SET status = 'failed',
                failure_reason = 'DUPLICATE_TX_HASH',
                updated_at = NOW(),
                webhook_payload = p_webhook_payload
            WHERE id = v_deposit.id;

            RETURN jsonb_build_object('ok', FALSE, 'error', 'DUPLICATE_TX_HASH');
        END IF;
    END IF;

    -- Lock user profile row FOR UPDATE to atomically credit wallet_balance
    SELECT *
    INTO v_profile
    FROM public.profiles
    WHERE id = v_deposit.user_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', FALSE, 'error', 'USER_PROFILE_NOT_FOUND');
    END IF;

    v_balance_before := ROUND(COALESCE(v_profile.wallet_balance, 0)::NUMERIC, 6);
    v_balance_after := ROUND((v_balance_before + v_safe_net)::NUMERIC, 6);

    -- 1. Update deposit record to confirmed
    UPDATE public.deposits
    SET status = 'confirmed',
        oxapay_track_id = COALESCE(NULLIF(BTRIM(p_track_id), ''), oxapay_track_id),
        tx_hash = COALESCE(v_clean_tx_hash, tx_hash),
        network = COALESCE(v_clean_network, network),
        paid_currency = COALESCE(v_clean_paid_currency, paid_currency),
        gateway_fee = v_safe_fee,
        net_amount = v_safe_net,
        confirmed_at = NOW(),
        updated_at = NOW(),
        webhook_payload = p_webhook_payload,
        failure_reason = NULL
    WHERE id = v_deposit.id;

    -- 2. Insert immutable wallet_transactions row (UNIQUE constraint on deposit_id enforces once-only credit)
    INSERT INTO public.wallet_transactions (
        user_id,
        user_email,
        deposit_id,
        type,
        order_id,
        oxapay_track_id,
        tx_hash,
        gross_amount,
        gateway_fee,
        net_amount,
        currency,
        network,
        balance_before,
        balance_after,
        status,
        description
    )
    VALUES (
        v_profile.id,
        lower(v_profile.email),
        v_deposit.id,
        'deposit',
        v_deposit.order_id,
        COALESCE(NULLIF(BTRIM(p_track_id), ''), v_deposit.oxapay_track_id),
        v_clean_tx_hash,
        v_safe_gross,
        v_safe_fee,
        v_safe_net,
        COALESCE(v_deposit.to_currency, 'USDT'),
        COALESCE(v_clean_network, 'OxaPay'),
        v_balance_before,
        v_balance_after,
        'confirmed',
        FORMAT(
            'OxaPay Deposit Confirmed (%s) | Order: %s | Track: %s | Gross: $%s | Fee: $%s | Net: $%s%s',
            COALESCE(v_clean_network, 'Crypto'),
            v_deposit.order_id,
            COALESCE(NULLIF(BTRIM(p_track_id), ''), v_deposit.oxapay_track_id, 'N/A'),
            ROUND(v_safe_gross, 2),
            ROUND(v_safe_fee, 2),
            ROUND(v_safe_net, 2),
            CASE WHEN v_clean_tx_hash IS NOT NULL THEN ' | TXID: ' || v_clean_tx_hash ELSE '' END
        )
    )
    RETURNING id INTO v_wallet_tx_id;

    -- 3. Mirror deposit into existing public.transactions for backward compatibility with existing ledger views
    INSERT INTO public.transactions (
        user_email,
        type,
        amount,
        status,
        description
    )
    VALUES (
        lower(v_profile.email),
        'DEPOSIT',
        ROUND(v_safe_net, 2),
        'COMPLETED',
        FORMAT(
            'OxaPay USDT Deposit (%s) | Order: %s | Track: %s | Gross: $%s | Fee: $%s | Net: $%s%s',
            COALESCE(v_clean_network, 'Crypto'),
            v_deposit.order_id,
            COALESCE(NULLIF(BTRIM(p_track_id), ''), v_deposit.oxapay_track_id, 'N/A'),
            ROUND(v_safe_gross, 2),
            ROUND(v_safe_fee, 2),
            ROUND(v_safe_net, 2),
            CASE WHEN v_clean_tx_hash IS NOT NULL THEN ' | TXID: ' || v_clean_tx_hash ELSE '' END
        )
    );

    -- 4. Atomically credit user wallet balance in profiles
    UPDATE public.profiles
    SET wallet_balance = ROUND(v_balance_after, 2)
    WHERE id = v_profile.id;

    RETURN jsonb_build_object(
        'ok', TRUE,
        'idempotent', FALSE,
        'already_confirmed', FALSE,
        'deposit_id', v_deposit.id,
        'wallet_tx_id', v_wallet_tx_id,
        'user_id', v_profile.id,
        'user_email', lower(v_profile.email),
        'gross_amount', v_safe_gross,
        'gateway_fee', v_safe_fee,
        'net_amount', v_safe_net,
        'balance_before', v_balance_before,
        'balance_after', v_balance_after
    );
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_oxapay_deposit(TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC, JSONB)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_oxapay_deposit(TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC, JSONB)
    TO service_role;
