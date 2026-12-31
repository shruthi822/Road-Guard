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

DROP POLICY IF EXISTS "profiles_select_scoped" ON public.profiles;
CREATE POLICY "profiles_select_scoped" ON public.profiles
FOR SELECT TO authenticated
USING (
  id = (SELECT auth.uid())
  OR (
    public.is_approved_municipal()
    AND lower(trim(city)) = lower(trim((SELECT p.city FROM public.profiles p WHERE p.id = (SELECT auth.uid()))))
  )
);

DROP POLICY IF EXISTS "profiles_insert_self" ON public.profiles;
CREATE POLICY "profiles_insert_self" ON public.profiles
FOR INSERT TO authenticated
WITH CHECK (id = (SELECT auth.uid()) AND role = 'citizen' AND approved = true);

DROP POLICY IF EXISTS "profiles_update_self_safe" ON public.profiles;
CREATE POLICY "profiles_update_self_safe" ON public.profiles
FOR UPDATE TO authenticated
USING (id = (SELECT auth.uid()))
WITH CHECK (
  id = (SELECT auth.uid())
  AND role = (SELECT p.role FROM public.profiles p WHERE p.id = (SELECT auth.uid()))
  AND approved = (SELECT p.approved FROM public.profiles p WHERE p.id = (SELECT auth.uid()))
);

DROP POLICY IF EXISTS "complaints_select_scoped" ON public.complaints;
CREATE POLICY "complaints_select_scoped" ON public.complaints
FOR SELECT TO authenticated
USING (
  user_id = (SELECT auth.uid())
  OR public.can_access_complaint(id)
);

DROP POLICY IF EXISTS "complaints_insert_citizen" ON public.complaints;
CREATE POLICY "complaints_insert_citizen" ON public.complaints
FOR INSERT TO authenticated
WITH CHECK (
  user_id = (SELECT auth.uid())
  AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = (SELECT auth.uid()) AND p.role = 'citizen' AND p.approved = true)
);

DROP POLICY IF EXISTS "complaints_update_municipal" ON public.complaints;
CREATE POLICY "complaints_update_municipal" ON public.complaints
FOR UPDATE TO authenticated
USING (public.can_access_complaint(id))
WITH CHECK (public.can_access_complaint(id));

DROP POLICY IF EXISTS "media_select_scoped" ON public.complaint_media;
CREATE POLICY "media_select_scoped" ON public.complaint_media
FOR SELECT TO authenticated
USING (public.can_access_complaint(complaint_id) OR EXISTS (
  SELECT 1 FROM public.complaints c WHERE c.id = complaint_id AND c.user_id = (SELECT auth.uid())
));

DROP POLICY IF EXISTS "media_insert_scoped" ON public.complaint_media;
CREATE POLICY "media_insert_scoped" ON public.complaint_media
FOR INSERT TO authenticated
WITH CHECK (
  uploaded_by = (SELECT auth.uid())
  AND (public.can_access_complaint(complaint_id) OR EXISTS (
    SELECT 1 FROM public.complaints c WHERE c.id = complaint_id AND c.user_id = (SELECT auth.uid())
  ))
);

DROP POLICY IF EXISTS "history_select_scoped" ON public.complaint_history;
CREATE POLICY "history_select_scoped" ON public.complaint_history
FOR SELECT TO authenticated
USING (
  public.can_access_complaint(complaint_id)
  OR EXISTS (SELECT 1 FROM public.complaints c WHERE c.id = complaint_id AND c.user_id = (SELECT auth.uid()))
);

DROP POLICY IF EXISTS "history_insert_municipal" ON public.complaint_history;
CREATE POLICY "history_insert_municipal" ON public.complaint_history
FOR INSERT TO authenticated
WITH CHECK (actor_id = (SELECT auth.uid()) AND public.can_access_complaint(complaint_id));

DROP POLICY IF EXISTS "feedback_select_scoped" ON public.feedback;
CREATE POLICY "feedback_select_scoped" ON public.feedback
FOR SELECT TO authenticated
USING (
  user_id = (SELECT auth.uid())
  OR public.can_access_complaint(complaint_id)
);

DROP POLICY IF EXISTS "feedback_insert_owner" ON public.feedback;
CREATE POLICY "feedback_insert_owner" ON public.feedback
FOR INSERT TO authenticated
WITH CHECK (
  user_id = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.complaints c
    WHERE c.id = complaint_id AND c.user_id = (SELECT auth.uid())
      AND c.status = 'Resolved – Awaiting Citizen Verification'
  )
);

DROP POLICY IF EXISTS "notifications_select_own" ON public.notifications;
CREATE POLICY "notifications_select_own" ON public.notifications
FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "notifications_update_own" ON public.notifications;
CREATE POLICY "notifications_update_own" ON public.notifications
FOR UPDATE TO authenticated
USING (user_id = (SELECT auth.uid()))
WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "comments_select_scoped" ON public.media_comments;
CREATE POLICY "comments_select_scoped" ON public.media_comments
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.complaint_media m
    WHERE m.id = media_id AND (
      public.can_access_complaint(m.complaint_id)
      OR EXISTS (SELECT 1 FROM public.complaints c WHERE c.id = m.complaint_id AND c.user_id = (SELECT auth.uid()))
      OR (m.stage = 'after' AND EXISTS (
        SELECT 1 FROM public.complaints c
        JOIN public.profiles owner ON owner.id = c.user_id
        JOIN public.profiles viewer ON viewer.id = (SELECT auth.uid())
        WHERE c.id = m.complaint_id AND lower(trim(owner.city)) = lower(trim(viewer.city))
      ))
    )
  )
);

DROP POLICY IF EXISTS "comments_insert_citizen_city" ON public.media_comments;
CREATE POLICY "comments_insert_citizen_city" ON public.media_comments
FOR INSERT TO authenticated
WITH CHECK (
  user_id = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.complaint_media m
    JOIN public.complaints c ON c.id = m.complaint_id
    JOIN public.profiles owner ON owner.id = c.user_id
    JOIN public.profiles viewer ON viewer.id = (SELECT auth.uid())
    WHERE m.id = media_id AND m.stage = 'after'
      AND viewer.role = 'citizen' AND viewer.approved = true
      AND lower(trim(owner.city)) = lower(trim(viewer.city))
  )
);

DROP POLICY IF EXISTS "reactions_select_scoped" ON public.media_reactions;
CREATE POLICY "reactions_select_scoped" ON public.media_reactions
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.complaint_media m
    WHERE m.id = media_id AND (
      public.can_access_complaint(m.complaint_id)
      OR EXISTS (SELECT 1 FROM public.complaints c WHERE c.id = m.complaint_id AND c.user_id = (SELECT auth.uid()))
      OR (m.stage = 'after' AND EXISTS (
        SELECT 1 FROM public.complaints c
        JOIN public.profiles owner ON owner.id = c.user_id
        JOIN public.profiles viewer ON viewer.id = (SELECT auth.uid())
        WHERE c.id = m.complaint_id AND lower(trim(owner.city)) = lower(trim(viewer.city))
      ))
    )
  )
);

DROP POLICY IF EXISTS "reactions_write_citizen_city" ON public.media_reactions;
CREATE POLICY "reactions_write_citizen_city" ON public.media_reactions
FOR ALL TO authenticated
USING (
  user_id = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.complaint_media m
    JOIN public.complaints c ON c.id = m.complaint_id
    JOIN public.profiles owner ON owner.id = c.user_id
    JOIN public.profiles viewer ON viewer.id = (SELECT auth.uid())
    WHERE m.id = media_id AND m.stage = 'after'
      AND viewer.role = 'citizen' AND viewer.approved = true
      AND lower(trim(owner.city)) = lower(trim(viewer.city))
  )
)
WITH CHECK (
  user_id = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.complaint_media m
    JOIN public.complaints c ON c.id = m.complaint_id
    JOIN public.profiles owner ON owner.id = c.user_id
    JOIN public.profiles viewer ON viewer.id = (SELECT auth.uid())
    WHERE m.id = media_id AND m.stage = 'after'
      AND viewer.role = 'citizen' AND viewer.approved = true
      AND lower(trim(owner.city)) = lower(trim(viewer.city))
  )
);

DROP POLICY IF EXISTS "complaint_proofs_read_scoped" ON storage.objects;
CREATE POLICY "complaint_proofs_read_scoped" ON storage.objects
FOR SELECT TO authenticated
USING (
  bucket_id = 'complaint-proofs'
  AND (
    (storage.foldername(name))[1] = (SELECT auth.uid())::text
    OR public.can_access_complaint(((storage.foldername(name))[2])::uuid)
    OR EXISTS (
      SELECT 1 FROM public.complaints c
      JOIN public.profiles owner ON owner.id = c.user_id
      JOIN public.profiles viewer ON viewer.id = (SELECT auth.uid())
      WHERE c.id = ((storage.foldername(name))[2])::uuid
        AND (SELECT storage.foldername(name))[3] = 'public'
        AND lower(trim(owner.city)) = lower(trim(viewer.city))
    )
  )
);

DROP POLICY IF EXISTS "complaint_proofs_upload_scoped" ON storage.objects;
CREATE POLICY "complaint_proofs_upload_scoped" ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'complaint-proofs'
  AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  AND (
    public.is_approved_municipal()
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = (SELECT auth.uid()) AND p.role = 'citizen' AND p.approved = true
    )
  )
);

DROP POLICY IF EXISTS "complaint_proofs_delete_owner" ON storage.objects;
CREATE POLICY "complaint_proofs_delete_owner" ON storage.objects
FOR DELETE TO authenticated
USING (bucket_id = 'complaint-proofs' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);

