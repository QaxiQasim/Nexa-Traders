-- ============================================================================
-- NEXA TRADERS — AUTOMATED SUPABASE DATABASE HEALTH MONITORING MIGRATION
-- Target Supabase Project: lgveupchdsgzoyumrofj
-- URL: https://supabase.com/dashboard/project/lgveupchdsgzoyumrofj/sql/new
--
-- Non-destructive & idempotent:
--   - Does NOT modify, reset, or delete any existing tables, policies,
--     functions, triggers, user records, or scheduled jobs.
--   - Safe to re-run without creating duplicate cron jobs or extra rows.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- STEP 1: Enable the PostgreSQL Cron Extension
-- ----------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pg_cron;

-- ----------------------------------------------------------------------------
-- STEP 2: Create a Lightweight Single-Row Database Health Check Table
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.database_health_check (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    last_checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    status TEXT NOT NULL DEFAULT 'active'
);

ALTER TABLE public.database_health_check
ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.database_health_check
FROM PUBLIC, anon, authenticated;

INSERT INTO public.database_health_check (
    id,
    last_checked_at,
    status
)
VALUES (1, NOW(), 'active')
ON CONFLICT (id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- STEP 3: Configure an Automatic Cron Job (Every 6 Hours — Idempotent)
-- Updates the single row (id = 1) in-place to avoid storage growth.
-- Checks cron.job first so re-running never creates duplicate jobs and
-- never unschedules or modifies any existing jobs.
-- ----------------------------------------------------------------------------
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM cron.job
        WHERE jobname = 'nexa-database-health-check'
    ) THEN
        PERFORM cron.schedule(
            'nexa-database-health-check',
            '0 */6 * * *',
            $job$
            UPDATE public.database_health_check
            SET last_checked_at = NOW(),
                status = 'active'
            WHERE id = 1;
            $job$
        );
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- STEP 4: Verify Cron Job Configuration (Active & No Duplicates)
-- ----------------------------------------------------------------------------
SELECT
    jobid,
    jobname,
    schedule,
    command,
    active
FROM cron.job
WHERE jobname = 'nexa-database-health-check';

-- ----------------------------------------------------------------------------
-- STEP 5: Verify Database Health Record
-- ----------------------------------------------------------------------------
SELECT *
FROM public.database_health_check
WHERE id = 1;

-- ----------------------------------------------------------------------------
-- STEP 6: Monitor Cron Job Execution History
-- ----------------------------------------------------------------------------
SELECT
    j.jobname,
    d.status,
    d.return_message,
    d.start_time,
    d.end_time
FROM cron.job_run_details d
JOIN cron.job j
    ON j.jobid = d.jobid
WHERE j.jobname = 'nexa-database-health-check'
ORDER BY d.start_time DESC
LIMIT 10;
