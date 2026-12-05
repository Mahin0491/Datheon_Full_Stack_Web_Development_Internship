-- ============================================================================
-- AromaByte Migration 001: Extensions, Enums, Profiles, Role Guard & Pricing Config
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Domain Enums
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'user_role') THEN
    CREATE TYPE public.user_role AS ENUM ('customer', 'admin');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'order_status') THEN
    CREATE TYPE public.order_status AS ENUM (
      'pending_payment',
      'confirmed',
      'processing',
      'packed',
      'shipped',
      'out_for_delivery',
      'delivered',
      'cancelled',
      'return_requested',
      'returned',
      'refunded'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'payment_method') THEN
    CREATE TYPE public.payment_method AS ENUM ('cod', 'online');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'payment_status') THEN
    CREATE TYPE public.payment_status AS ENUM (
      'unpaid',
      'pending',
      'authorized',
      'paid',
      'failed',
      'cancelled',
      'partially_refunded',
      'refunded'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'shipment_status') THEN
    CREATE TYPE public.shipment_status AS ENUM (
      'pending',
      'label_created',
      'picked_up',
      'in_transit',
      'out_for_delivery',
      'delivered',
      'failed_attempt',
      'returned_to_sender'
    );
  END IF;
END
$$;

-- Shared updated_at maintenance trigger
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- Customer & Admin Profiles (1:1 with auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL UNIQUE,
  full_name text,
  phone text,
  role public.user_role NOT NULL DEFAULT 'customer',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_profiles_email_not_blank CHECK (char_length(trim(email)) >= 3)
);

CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles (role);
CREATE INDEX IF NOT EXISTS idx_profiles_active ON public.profiles (is_active);

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Helper function for RLS & RPC authorization (SECURITY DEFINER avoids RLS recursion)
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND role = 'admin'
      AND is_active = true
  );
$$;

-- Prevent self-elevation or tampering with privileged profile columns from browser clients
CREATE OR REPLACE FUNCTION public.protect_profile_privileged_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_jwt_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
BEGIN
  IF NEW.role IS DISTINCT FROM OLD.role THEN
    IF v_jwt_role <> 'service_role'
       AND current_user NOT IN ('postgres', 'supabase_admin') THEN
      RAISE EXCEPTION 'Forbidden: profile role can only be changed via privileged out-of-band administration.';
    END IF;
  END IF;

  IF NEW.is_active IS DISTINCT FROM OLD.is_active THEN
    IF NOT public.is_admin()
       AND v_jwt_role <> 'service_role'
       AND current_user NOT IN ('postgres', 'supabase_admin') THEN
      RAISE EXCEPTION 'Forbidden: account activation status cannot be self-modified.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_protect_privileged ON public.profiles;
CREATE TRIGGER trg_profiles_protect_privileged
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_profile_privileged_columns();

-- Auto-create customer profile on Supabase Auth signup (never trusts client metadata role)
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name, role, is_active)
  VALUES (
    NEW.id,
    coalesce(NEW.email, ''),
    NULLIF(trim(coalesce(NEW.raw_user_meta_data ->> 'full_name', '')), ''),
    'customer',
    true
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- Configurable Store Pricing & Currency Rules (Authoritative Server Source)
-- Integer poisha (1 BDT = 100 poisha); tax_rate_bps in basis points (500 = 5.00%)
CREATE TABLE IF NOT EXISTS public.store_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL UNIQUE DEFAULT 'default' CHECK (key = 'default'),
  currency char(3) NOT NULL DEFAULT 'BDT' CHECK (currency = 'BDT'),
  currency_symbol text NOT NULL DEFAULT '৳',
  tax_rate_bps integer NOT NULL DEFAULT 500 CHECK (tax_rate_bps BETWEEN 0 AND 10000),
  flat_shipping_poisha integer NOT NULL DEFAULT 8000 CHECK (flat_shipping_poisha >= 0),
  free_shipping_threshold_poisha integer NOT NULL DEFAULT 200000 CHECK (free_shipping_threshold_poisha >= 0),
  cod_enabled boolean NOT NULL DEFAULT true,
  online_payment_enabled boolean NOT NULL DEFAULT false,
  online_payment_mode text NOT NULL DEFAULT 'sandbox' CHECK (online_payment_mode IN ('sandbox', 'live')),
  notes text DEFAULT 'Initial reviewable BDT pricing defaults (5% VAT, BDT 80 flat shipping, free over BDT 2,000).',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_store_settings_updated_at ON public.store_settings;
CREATE TRIGGER trg_store_settings_updated_at
  BEFORE UPDATE ON public.store_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

INSERT INTO public.store_settings (
  key,
  currency,
  currency_symbol,
  tax_rate_bps,
  flat_shipping_poisha,
  free_shipping_threshold_poisha,
  cod_enabled,
  online_payment_enabled,
  online_payment_mode
)
VALUES (
  'default',
  'BDT',
  '৳',
  500,
  8000,
  200000,
  true,
  false,
  'sandbox'
)
ON CONFLICT (key) DO NOTHING;
