-- Tighten community RLS to avoid redundant permissive policies.
DROP POLICY IF EXISTS media_select_community_repair_evidence ON public.complaint_media;
DROP POLICY IF EXISTS complaints_select_city_community_after_proof ON public.complaints;
DROP POLICY IF EXISTS comments_select_visible_after_proof ON public.media_comments;
DROP POLICY IF EXISTS reactions_select_visible_after_proof ON public.media_reactions;
DROP POLICY IF EXISTS profiles_update_self_safe ON public.profiles;
DROP POLICY IF EXISTS complaints_select_scoped ON public.complaints;
DROP POLICY IF EXISTS media_select_visible_complaints ON public.complaint_media;

CREATE POLICY complaints_select_scoped
ON public.complaints FOR SELECT TO authenticated
USING (
  user_id = (SELECT auth.uid())
  OR public.can_access_complaint(id)
  OR public.can_view_city_community_complaint(id)
);

CREATE POLICY media_select_visible_complaints
ON public.complaint_media FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.complaints c
    WHERE c.id = complaint_media.complaint_id
      AND (
        c.user_id = (SELECT auth.uid())
        OR public.can_access_complaint(c.id)
        OR (
          complaint_media.stage IN ('before','after')
          AND public.can_view_city_community_complaint(c.id)
        )
      )
  )
);

DROP POLICY IF EXISTS reactions_write_citizen_city ON public.media_reactions;
DROP POLICY IF EXISTS reactions_insert_citizen_city ON public.media_reactions;
DROP POLICY IF EXISTS reactions_update_citizen_city ON public.media_reactions;
CREATE POLICY reactions_insert_citizen_city
ON public.media_reactions FOR INSERT TO authenticated
WITH CHECK (
  user_id = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1
    FROM public.complaint_media m
    JOIN public.complaints c ON c.id = m.complaint_id
    JOIN public.profiles owner_profile ON owner_profile.id = c.user_id
    JOIN public.profiles viewer_profile ON viewer_profile.id = (SELECT auth.uid())
    WHERE m.id = media_reactions.media_id
      AND m.stage = 'after'
      AND viewer_profile.role = 'citizen'::public.app_role
      AND viewer_profile.approved = true
      AND lower(trim(owner_profile.city)) = lower(trim(viewer_profile.city))
  )
);
CREATE POLICY reactions_update_citizen_city
ON public.media_reactions FOR UPDATE TO authenticated
USING (
  user_id = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1
    FROM public.complaint_media m
    JOIN public.complaints c ON c.id = m.complaint_id
    JOIN public.profiles owner_profile ON owner_profile.id = c.user_id
    JOIN public.profiles viewer_profile ON viewer_profile.id = (SELECT auth.uid())
    WHERE m.id = media_reactions.media_id
      AND m.stage = 'after'
      AND viewer_profile.role = 'citizen'::public.app_role
      AND viewer_profile.approved = true
      AND lower(trim(owner_profile.city)) = lower(trim(viewer_profile.city))
  )
)
WITH CHECK (
  user_id = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1
    FROM public.complaint_media m
    JOIN public.complaints c ON c.id = m.complaint_id
    JOIN public.profiles owner_profile ON owner_profile.id = c.user_id
    JOIN public.profiles viewer_profile ON viewer_profile.id = (SELECT auth.uid())
    WHERE m.id = media_reactions.media_id
      AND m.stage = 'after'
      AND viewer_profile.role = 'citizen'::public.app_role
      AND viewer_profile.approved = true
      AND lower(trim(owner_profile.city)) = lower(trim(viewer_profile.city))
  )
);
REVOKE ALL ON FUNCTION public.notify_complaint_owner_on_status_change() FROM PUBLIC, anon, authenticated;
