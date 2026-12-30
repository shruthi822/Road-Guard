-- RoadGuard: city-scoped community publication and secure status notifications.
-- Community posts become visible only after at least one after-repair proof exists.
CREATE OR REPLACE FUNCTION public.can_view_city_community_complaint(target_complaint_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
SET row_security = off
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.complaints c
    JOIN public.profiles owner_profile ON owner_profile.id = c.user_id
    JOIN public.profiles viewer_profile ON viewer_profile.id = auth.uid()
    WHERE c.id = target_complaint_id
      AND viewer_profile.approved = true
      AND viewer_profile.role = 'citizen'::public.app_role
      AND lower(trim(owner_profile.city)) = lower(trim(viewer_profile.city))
      AND EXISTS (
        SELECT 1 FROM public.complaint_media m
        WHERE m.complaint_id = c.id AND m.stage = 'after'
      )
  );
$$;
REVOKE ALL ON FUNCTION public.can_view_city_community_complaint(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_view_city_community_complaint(uuid) TO authenticated;

DROP POLICY IF EXISTS complaints_select_city_community_after_proof ON public.complaints;
CREATE POLICY complaints_select_city_community_after_proof
ON public.complaints FOR SELECT TO authenticated
USING (public.can_view_city_community_complaint(id));

-- Notifications are created by a trusted trigger, not by arbitrary client inserts.
CREATE OR REPLACE FUNCTION public.notify_complaint_owner_on_status_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO public.notifications(user_id, message)
    VALUES (
      NEW.user_id,
      'Your complaint ' || NEW.public_id || ' status changed to ' || NEW.status::text || '.'
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS complaint_status_notification ON public.complaints;
CREATE TRIGGER complaint_status_notification
AFTER UPDATE OF status ON public.complaints
FOR EACH ROW
WHEN (OLD.status IS DISTINCT FROM NEW.status)
EXECUTE FUNCTION public.notify_complaint_owner_on_status_change();

-- Keep the client from inserting notifications for arbitrary users.
DROP POLICY IF EXISTS notifications_insert_municipal_scoped ON public.notifications;
