-- ============================================================================
-- AromaByte Migration 011: Harden Internal Admin Audit Helper Function
-- Security Audit Remediation:
--   Migration 005 created `public.record_admin_audit(...)` as SECURITY DEFINER
--   without revoking PostgreSQL's default `EXECUTE` privilege from `PUBLIC`.
--   Without explicit revocation, `anon` and `authenticated` API callers could
--   invoke `/rest/v1/rpc/record_admin_audit` directly and insert forged entries
--   into `public.admin_audit_logs`, bypassing table RLS and table REVOKE rules.
--
-- Scope & Impact:
--   - Explicitly revokes `EXECUTE` (ALL) on the exact 7-argument signature from
--     `PUBLIC`, `anon`, and `authenticated`.
--   - Preserves existing implementation in `005_notifications_and_audit.sql` and
--     all triggers/admin RPCs (`audit_admin_table_mutation`, `admin_update_order_status`,
--     `admin_assign_shipment`, `admin_adjust_stock`, `admin_mark_cod_collected`,
--     and `admin_record_refund`), which are `SECURITY DEFINER` owned by `postgres`
--     and execute internal `PERFORM public.record_admin_audit(...)` calls cleanly.
--   - Does not grant `service_role` direct RPC execution because no inspected
--     workflow requires calling `record_admin_audit` externally via RPC.
--   - Safe and idempotent to apply after migrations 001–010.
-- ============================================================================

REVOKE ALL ON FUNCTION public.record_admin_audit(
  uuid,
  text,
  text,
  text,
  jsonb,
  jsonb,
  jsonb
) FROM PUBLIC, anon, authenticated;
