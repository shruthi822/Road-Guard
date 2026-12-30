-- RoadGuard compatibility and RLS migration
-- Applied to Supabase project oripgipqrmertgzuanjm on 2026-12-30.
-- Keep this file in source control so future environments can reproduce the schema.
ALTER TYPE public.complaint_status ADD VALUE IF NOT EXISTS 'Assigned';
ALTER TABLE public.complaints ADD COLUMN IF NOT EXISTS department text, ADD COLUMN IF NOT EXISTS assignee text;
-- New municipal signups must be approved by an administrator.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO public.profiles (id,full_name,email,phone,username,city,address,role,approved)
  VALUES (new.id,coalesce(new.raw_user_meta_data->>'full_name',''),coalesce(new.email,''),
    new.raw_user_meta_data->>'phone',new.raw_user_meta_data->>'username',
    coalesce(new.raw_user_meta_data->>'city',''),new.raw_user_meta_data->>'address',
    CASE WHEN new.raw_user_meta_data->>'role'='municipal' THEN 'municipal'::public.app_role ELSE 'citizen'::public.app_role END,
    CASE WHEN new.raw_user_meta_data->>'role'='municipal' THEN false ELSE true END)
  ON CONFLICT (id) DO NOTHING;
  RETURN new;
END; $$;
-- RLS policies are managed in the live Supabase migration history. See the
-- migration named roadguard_supabase_frontend_migration for the full policy set.
