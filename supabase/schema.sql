-- StudyMate AI — PostgreSQL / Supabase Permanent Student Database & Admin Portal Schema
-- Includes profiles, student_activity_logs, subscription_plans, subscriptions, payment_requests,
-- payment_history, usage_records, admin_users, admin_audit_logs, notifications, triggers & RLS policies.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. profiles (permanently linked to auth.users; role & subscription cannot be escalated by students)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  preferred_language TEXT NOT NULL DEFAULT 'en' CHECK (preferred_language IN ('en', 'si', 'ta')),
  account_status TEXT NOT NULL DEFAULT 'active' CHECK (account_status IN ('active', 'suspended', 'pending')),
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. student_activity_logs (permanent login/profile/account history)
CREATE TABLE IF NOT EXISTS public.student_activity_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_student_activity_logs_user ON public.student_activity_logs(user_id, created_at DESC);

-- 3. subscription_plans (Sri Lankan Rupees - LKR)
CREATE TABLE IF NOT EXISTS public.subscription_plans (
  id TEXT PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  tier TEXT NOT NULL CHECK (tier IN ('FREE', 'PREMIUM')),
  billing_cycle TEXT NOT NULL CHECK (billing_cycle IN ('monthly', 'yearly')),
  price_lkr INTEGER NOT NULL CHECK (price_lkr >= 0),
  duration_days INTEGER NOT NULL,
  summaries_limit INTEGER NOT NULL,
  flashcards_limit INTEGER NOT NULL,
  quizzes_limit INTEGER NOT NULL,
  notes_limit INTEGER NOT NULL,
  assistant_mode TEXT NOT NULL CHECK (assistant_mode IN ('basic', 'advanced')),
  priority_processing BOOLEAN NOT NULL DEFAULT FALSE,
  features JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. subscriptions (retained permanently even after expiry; never deleted on expiry)
CREATE TABLE IF NOT EXISTS public.subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID UNIQUE NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL REFERENCES public.subscription_plans(id),
  tier TEXT NOT NULL DEFAULT 'FREE' CHECK (tier IN ('FREE', 'PREMIUM')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'cancelled')),
  payment_status TEXT NOT NULL DEFAULT 'none' CHECK (payment_status IN ('none', 'pending', 'approved', 'rejected')),
  start_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expiry_date TIMESTAMPTZ,
  cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. payment_requests (manual bank transfer / payment slip verification)
CREATE TABLE IF NOT EXISTS public.payment_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  plan_id TEXT NOT NULL REFERENCES public.subscription_plans(id),
  amount_lkr INTEGER NOT NULL CHECK (amount_lkr > 0),
  payment_reference TEXT UNIQUE NOT NULL,
  transaction_note TEXT NOT NULL DEFAULT '',
  receipt_storage_path TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
  rejection_reason TEXT,
  reviewed_by_admin_id UUID,
  reviewed_at TIMESTAMPTZ,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. payment_history
CREATE TABLE IF NOT EXISTS public.payment_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  payment_request_id UUID REFERENCES public.payment_requests(id) ON DELETE SET NULL,
  plan_id TEXT NOT NULL,
  amount_lkr INTEGER NOT NULL DEFAULT 0,
  payment_reference TEXT,
  event_type TEXT NOT NULL,
  status TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  actor_admin_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. usage_records
CREATE TABLE IF NOT EXISTS public.usage_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  period_ym TEXT NOT NULL,
  summaries_used INTEGER NOT NULL DEFAULT 0,
  flashcards_used INTEGER NOT NULL DEFAULT 0,
  quizzes_used INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, period_ym)
);

-- 8. admin_users (strictly server-managed; users cannot elevate themselves)
CREATE TABLE IF NOT EXISTS public.admin_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'admin' CHECK (role IN ('super_admin', 'admin')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. admin_audit_logs
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id UUID NOT NULL REFERENCES public.admin_users(id),
  admin_email TEXT NOT NULL,
  action_type TEXT NOT NULL,
  target_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  target_payment_request_id UUID REFERENCES public.payment_requests(id) ON DELETE SET NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. notifications
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Enable Row Level Security on every table
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_activity_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usage_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- Helper function to verify authorized admin (SECURITY DEFINER avoids recursive RLS reads)
CREATE OR REPLACE FUNCTION public.is_authorized_admin()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.admin_users
    WHERE auth_user_id = auth.uid() AND is_active = TRUE
  );
$$;

-- Trigger: prevent students from tampering with privileged profile columns (account_status, email, created_at)
CREATE OR REPLACE FUNCTION public.prevent_student_privileged_profile_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF NOT public.is_authorized_admin() AND current_user NOT IN ('postgres', 'service_role') THEN
    IF NEW.account_status IS DISTINCT FROM OLD.account_status
       OR NEW.email IS DISTINCT FROM OLD.email
       OR NEW.id IS DISTINCT FROM OLD.id
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Permission denied: only administrators may modify account status or identity fields.';
    END IF;
  END IF;
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_profile_fields ON public.profiles;
CREATE TRIGGER trg_protect_profile_fields
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_student_privileged_profile_mutation();

-- Trigger: automatically create permanent profile + Free plan subscription whenever a user registers in auth.users
CREATE OR REPLACE FUNCTION public.handle_new_user_profile()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_lang TEXT;
  v_name TEXT;
  v_phone TEXT;
BEGIN
  v_lang := COALESCE(NEW.raw_user_meta_data->>'preferred_language', 'en');
  IF v_lang NOT IN ('en', 'si', 'ta') THEN
    v_lang := 'en';
  END IF;
  v_name := COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data->>'full_name'), ''), split_part(NEW.email, '@', 1));
  v_phone := COALESCE(TRIM(NEW.raw_user_meta_data->>'phone'), '');

  INSERT INTO public.profiles (id, full_name, email, phone, preferred_language, account_status)
  VALUES (NEW.id, v_name, LOWER(NEW.email), v_phone, v_lang, 'active')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.subscriptions (user_id, plan_id, tier, status, payment_status)
  VALUES (NEW.id, 'free', 'FREE', 'active', 'none')
  ON CONFLICT (user_id) DO NOTHING;

  INSERT INTO public.student_activity_logs (user_id, action, details)
  VALUES (NEW.id, 'REGISTERED', jsonb_build_object('preferred_language', v_lang, 'plan', 'free'));

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user_profile();

-- RLS Policies
DROP POLICY IF EXISTS "Users read own profile" ON public.profiles;
CREATE POLICY "Users read own profile"
  ON public.profiles FOR SELECT
  USING (auth.uid() = id OR public.is_authorized_admin());

DROP POLICY IF EXISTS "Users update own permitted profile" ON public.profiles;
CREATE POLICY "Users update own permitted profile"
  ON public.profiles FOR UPDATE
  USING (auth.uid() = id OR public.is_authorized_admin())
  WITH CHECK (auth.uid() = id OR public.is_authorized_admin());

DROP POLICY IF EXISTS "Only admins delete student profiles" ON public.profiles;
CREATE POLICY "Only admins delete student profiles"
  ON public.profiles FOR DELETE
  USING (public.is_authorized_admin());

DROP POLICY IF EXISTS "Users read own activity logs" ON public.student_activity_logs;
CREATE POLICY "Users read own activity logs"
  ON public.student_activity_logs FOR SELECT
  USING (auth.uid() = user_id OR public.is_authorized_admin());

DROP POLICY IF EXISTS "Anyone reads active plans" ON public.subscription_plans;
CREATE POLICY "Anyone reads active plans"
  ON public.subscription_plans FOR SELECT
  USING (is_active = TRUE);

DROP POLICY IF EXISTS "Users read own subscription" ON public.subscriptions;
CREATE POLICY "Users read own subscription"
  ON public.subscriptions FOR SELECT
  USING (auth.uid() = user_id OR public.is_authorized_admin());

DROP POLICY IF EXISTS "Only admins update subscriptions" ON public.subscriptions;
CREATE POLICY "Only admins update subscriptions"
  ON public.subscriptions FOR UPDATE
  USING (public.is_authorized_admin())
  WITH CHECK (public.is_authorized_admin());

DROP POLICY IF EXISTS "Users read own payment requests" ON public.payment_requests;
CREATE POLICY "Users read own payment requests"
  ON public.payment_requests FOR SELECT
  USING (auth.uid() = user_id OR public.is_authorized_admin());

DROP POLICY IF EXISTS "Users insert own pending payment request" ON public.payment_requests;
CREATE POLICY "Users insert own pending payment request"
  ON public.payment_requests FOR INSERT
  WITH CHECK (auth.uid() = user_id AND status = 'PENDING');

DROP POLICY IF EXISTS "Only admins update payment requests" ON public.payment_requests;
CREATE POLICY "Only admins update payment requests"
  ON public.payment_requests FOR UPDATE
  USING (public.is_authorized_admin())
  WITH CHECK (public.is_authorized_admin());

DROP POLICY IF EXISTS "Users read own payment history" ON public.payment_history;
CREATE POLICY "Users read own payment history"
  ON public.payment_history FOR SELECT
  USING (auth.uid() = user_id OR public.is_authorized_admin());

DROP POLICY IF EXISTS "Users read own usage records" ON public.usage_records;
CREATE POLICY "Users read own usage records"
  ON public.usage_records FOR SELECT
  USING (auth.uid() = user_id OR public.is_authorized_admin());

DROP POLICY IF EXISTS "Only admins read admin_users" ON public.admin_users;
CREATE POLICY "Only admins read admin_users"
  ON public.admin_users FOR SELECT
  USING (public.is_authorized_admin());

DROP POLICY IF EXISTS "Only admins read audit logs" ON public.admin_audit_logs;
CREATE POLICY "Only admins read audit logs"
  ON public.admin_audit_logs FOR SELECT
  USING (public.is_authorized_admin());

DROP POLICY IF EXISTS "Only admins insert audit logs" ON public.admin_audit_logs;
CREATE POLICY "Only admins insert audit logs"
  ON public.admin_audit_logs FOR INSERT
  WITH CHECK (public.is_authorized_admin());

DROP POLICY IF EXISTS "Users read/mark own notifications" ON public.notifications;
CREATE POLICY "Users read/mark own notifications"
  ON public.notifications FOR ALL
  USING (auth.uid() = user_id OR public.is_authorized_admin())
  WITH CHECK (auth.uid() = user_id OR public.is_authorized_admin());

-- Seed LKR Plans
INSERT INTO public.subscription_plans (id, code, name, tier, billing_cycle, price_lkr, duration_days, summaries_limit, flashcards_limit, quizzes_limit, notes_limit, assistant_mode, priority_processing)
VALUES
  ('free', 'FREE', 'Free Plan', 'FREE', 'monthly', 0, 30, 5, 20, 3, 15, 'basic', FALSE),
  ('premium_monthly', 'PREMIUM_MONTHLY', 'Premium Plan', 'PREMIUM', 'monthly', 500, 30, 100, 300, 30, -1, 'advanced', TRUE),
  ('premium_yearly', 'PREMIUM_YEARLY', 'Premium Yearly', 'PREMIUM', 'yearly', 5000, 365, 100, 300, 30, -1, 'advanced', TRUE)
ON CONFLICT (id) DO NOTHING;

-- First Administrator Account Setup (run inside Supabase SQL Editor after creating the admin user in Authentication -> Users):
-- INSERT INTO public.admin_users (auth_user_id, email, full_name, role, is_active)
-- SELECT id, email, 'Administrator', 'super_admin', TRUE
-- FROM auth.users
-- WHERE LOWER(email) = 'your-admin-email@example.com'
-- ON CONFLICT (email) DO UPDATE SET is_active = TRUE, role = 'super_admin';
