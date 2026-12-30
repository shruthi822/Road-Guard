-- Prevent profile self-service updates from changing authorization or city scope.
REVOKE UPDATE ON TABLE public.profiles FROM authenticated;
GRANT UPDATE (full_name, phone, address, preferred_language) ON TABLE public.profiles TO authenticated;
