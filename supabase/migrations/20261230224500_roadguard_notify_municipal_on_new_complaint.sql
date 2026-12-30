-- Notify approved municipal staff in the complaint's city when a citizen files a report.
CREATE OR REPLACE FUNCTION public.notify_city_municipal_on_complaint_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.notifications(user_id,message)
  SELECT p.id,
    'New complaint ' || NEW.public_id || ' (' || NEW.severity || ') has been submitted in your service area.'
  FROM public.profiles p
  WHERE p.role = 'municipal'::public.app_role
    AND p.approved = true
    AND lower(trim(p.city)) = lower(trim((
      SELECT owner_profile.city FROM public.profiles owner_profile
      WHERE owner_profile.id = NEW.user_id
    )));
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.notify_city_municipal_on_complaint_insert() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS complaint_notify_city_municipal ON public.complaints;
CREATE TRIGGER complaint_notify_city_municipal
AFTER INSERT ON public.complaints
FOR EACH ROW
EXECUTE FUNCTION public.notify_city_municipal_on_complaint_insert();
