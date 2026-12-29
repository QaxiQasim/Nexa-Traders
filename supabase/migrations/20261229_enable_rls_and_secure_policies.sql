-- Nexa Traders Security Hardening Migration (Part 1)
-- Resolves critical Supabase Security Advisor findings:
--   - rls_disabled_in_public (profiles, purchased_packages, kyc_verifications, transactions)
--   - policy_exists_rls_disabled (drops insecure permissive USING (true) policies)
-- Non-destructive & idempotent: preserves all existing rows, balances, packages, transactions,
-- and scheduled pg_cron jobs (04:00 AM UTC Daily ROI & 6-hour DB health check).

-- 1. Create admin_audit_logs table (locked down server-only) if missing
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    admin_email TEXT NOT NULL,
    action TEXT NOT NULL,
    target_user TEXT,
    details TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created_at
    ON public.admin_audit_logs (created_at DESC);

ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_audit_logs FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.admin_audit_logs TO service_role;

-- 2. Drop legacy overly-permissive USING (true) policies on all 4 public tables
DROP POLICY IF EXISTS profiles_policy ON public.profiles;
DROP POLICY IF EXISTS packages_policy ON public.purchased_packages;
DROP POLICY IF EXISTS kyc_policy ON public.kyc_verifications;
DROP POLICY IF EXISTS tx_policy ON public.transactions;

-- 3. Enable Row-Level Security on all 4 exposed public tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchased_packages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kyc_verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;

-- 4. Principle of Least Privilege: revoke direct PostgREST access from PUBLIC, anon, authenticated
--    All legitimate user & admin queries go through authenticated Vercel server endpoints.
REVOKE ALL ON public.profiles FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.purchased_packages FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.kyc_verifications FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.transactions FROM PUBLIC, anon, authenticated;

GRANT ALL ON public.profiles TO service_role;
GRANT ALL ON public.purchased_packages TO service_role;
GRANT ALL ON public.kyc_verifications TO service_role;
GRANT ALL ON public.transactions TO service_role;

-- 5. Strict table-specific defense-in-depth RLS policies (SELECT only for authenticated owner;
--    ZERO anon access and ZERO direct client INSERT/UPDATE/DELETE on financial or PII tables).
DROP POLICY IF EXISTS profiles_select_own ON public.profiles;
CREATE POLICY profiles_select_own
    ON public.profiles
    FOR SELECT
    TO authenticated
    USING (
        (SELECT auth.uid()) = id
        OR (
            COALESCE((SELECT auth.jwt() ->> 'email'), '') <> ''
            AND lower((SELECT auth.jwt() ->> 'email')) = lower(email)
        )
    );

DROP POLICY IF EXISTS purchased_packages_select_own ON public.purchased_packages;
CREATE POLICY purchased_packages_select_own
    ON public.purchased_packages
    FOR SELECT
    TO authenticated
    USING (
        COALESCE((SELECT auth.jwt() ->> 'email'), '') <> ''
        AND lower((SELECT auth.jwt() ->> 'email')) = lower(user_email)
    );

DROP POLICY IF EXISTS kyc_verifications_select_own ON public.kyc_verifications;
CREATE POLICY kyc_verifications_select_own
    ON public.kyc_verifications
    FOR SELECT
    TO authenticated
    USING (
        COALESCE((SELECT auth.jwt() ->> 'email'), '') <> ''
        AND lower((SELECT auth.jwt() ->> 'email')) = lower(user_email)
    );

DROP POLICY IF EXISTS transactions_select_own ON public.transactions;
CREATE POLICY transactions_select_own
    ON public.transactions
    FOR SELECT
    TO authenticated
    USING (
        COALESCE((SELECT auth.jwt() ->> 'email'), '') <> ''
        AND lower((SELECT auth.jwt() ->> 'email')) = lower(user_email)
    );

-- Defense-in-depth owner-only SELECT policies on financial ledger tables (still REVOKE ALL from anon/authenticated)
DROP POLICY IF EXISTS deposits_select_own ON public.deposits;
CREATE POLICY deposits_select_own
    ON public.deposits
    FOR SELECT
    TO authenticated
    USING (
        (SELECT auth.uid()) = user_id
        OR (
            COALESCE((SELECT auth.jwt() ->> 'email'), '') <> ''
            AND lower((SELECT auth.jwt() ->> 'email')) = lower(user_email)
        )
    );

DROP POLICY IF EXISTS wallet_transactions_select_own ON public.wallet_transactions;
CREATE POLICY wallet_transactions_select_own
    ON public.wallet_transactions
    FOR SELECT
    TO authenticated
    USING (
        (SELECT auth.uid()) = user_id
        OR (
            COALESCE((SELECT auth.jwt() ->> 'email'), '') <> ''
            AND lower((SELECT auth.jwt() ->> 'email')) = lower(user_email)
        )
    );

DROP POLICY IF EXISTS daily_roi_payouts_select_own ON public.daily_roi_payouts;
CREATE POLICY daily_roi_payouts_select_own
    ON public.daily_roi_payouts
    FOR SELECT
    TO authenticated
    USING (
        COALESCE((SELECT auth.jwt() ->> 'email'), '') <> ''
        AND lower((SELECT auth.jwt() ->> 'email')) = lower(user_email)
    );

DROP POLICY IF EXISTS referral_bonus_payouts_select_own ON public.referral_bonus_payouts;
CREATE POLICY referral_bonus_payouts_select_own
    ON public.referral_bonus_payouts
    FOR SELECT
    TO authenticated
    USING (
        COALESCE((SELECT auth.jwt() ->> 'email'), '') <> ''
        AND lower((SELECT auth.jwt() ->> 'email')) = lower(sponsor_email)
    );

-- 6. Supporting indexes for fast user-scoped queries & RLS predicate evaluation
CREATE INDEX IF NOT EXISTS idx_profiles_lower_email
    ON public.profiles (lower(email));

CREATE INDEX IF NOT EXISTS idx_profiles_lower_sponsor_email
    ON public.profiles (lower(sponsor_email));

CREATE INDEX IF NOT EXISTS idx_profiles_upper_referral_code
    ON public.profiles (upper(referral_code));

CREATE INDEX IF NOT EXISTS idx_purchased_packages_lower_user_email
    ON public.purchased_packages (lower(user_email));

CREATE INDEX IF NOT EXISTS idx_kyc_verifications_lower_user_email
    ON public.kyc_verifications (lower(user_email));

CREATE INDEX IF NOT EXISTS idx_transactions_lower_user_email
    ON public.transactions (lower(user_email), created_at DESC);
