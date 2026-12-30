-- RoadGuard schema compatibility migration.
-- Applied to Supabase project oripgipqrmertgzuanjm on 2026-12-30.
-- Adds fields/status required by the existing complaint UI and updates signup
-- metadata handling so municipal registrations remain pending approval.
-- The live project also received scoped RLS and Storage policies through the
-- Supabase migration history. Those policy statements are not duplicated here.
ALTER TYPE public.complaint_status ADD VALUE IF NOT EXISTS 'Assigned';
ALTER TABLE public.complaints
  ADD COLUMN IF NOT EXISTS department text,
  ADD COLUMN IF NOT EXISTS assignee text;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.profiles
    (id, full_name, email, phone, username, city, address, role, approved)
  VALUES (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    coalesce(new.email, ''),
    new.raw_user_meta_data ->> 'phone',
    new.raw_user_meta_data ->> 'username',
    coalesce(new.raw_user_meta_data ->> 'city', ''),
    new.raw_user_meta_data ->> 'address',
    CASE WHEN new.raw_user_meta_data ->> 'role' = 'municipal'
      THEN 'municipal'::public.app_role ELSE 'citizen'::public.app_role END,
    CASE WHEN new.raw_user_meta_data ->> 'role' = 'municipal' THEN false ELSE true END
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN new;
END;
$$;
