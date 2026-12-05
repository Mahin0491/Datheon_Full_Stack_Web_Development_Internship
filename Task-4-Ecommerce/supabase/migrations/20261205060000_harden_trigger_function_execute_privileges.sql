-- Trigger-only SECURITY DEFINER functions must not be callable as public RPC endpoints.
-- PostgreSQL invokes trigger functions through their triggers; application roles do not
-- need direct EXECUTE privileges on these functions.
REVOKE EXECUTE ON FUNCTION public.audit_admin_table_mutation() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.create_default_wishlist_for_profile() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.protect_notification_fields() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.protect_profile_privileged_columns() FROM PUBLIC, anon, authenticated;

-- is_admin() is used by authenticated policies/RPC authorization but does not need
-- to be exposed to unauthenticated visitors.
REVOKE EXECUTE ON FUNCTION public.is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated, service_role;
