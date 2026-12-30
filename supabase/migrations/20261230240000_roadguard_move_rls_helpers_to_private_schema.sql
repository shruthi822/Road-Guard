-- Keep SECURITY DEFINER RLS helpers outside Supabase's exposed API schemas.
-- PostgreSQL updates dependent policy expressions when a function changes schema.
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC;
GRANT USAGE ON SCHEMA private TO authenticated;

ALTER FUNCTION public.can_access_complaint(uuid) SET SCHEMA private;
ALTER FUNCTION public.can_view_city_community_complaint(uuid) SET SCHEMA private;
ALTER FUNCTION public.is_approved_municipal() SET SCHEMA private;

GRANT EXECUTE ON FUNCTION private.can_access_complaint(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION private.can_view_city_community_complaint(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION private.is_approved_municipal() TO authenticated;

REVOKE ALL ON FUNCTION private.can_access_complaint(uuid) FROM anon;
REVOKE ALL ON FUNCTION private.can_view_city_community_complaint(uuid) FROM anon;
REVOKE ALL ON FUNCTION private.is_approved_municipal() FROM anon;

COMMENT ON SCHEMA private IS
  'Internal authorization helpers. Do not add this schema to Supabase exposed API schemas.';
