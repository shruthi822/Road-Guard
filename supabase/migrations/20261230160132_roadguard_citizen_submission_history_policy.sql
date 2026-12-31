DROP POLICY IF EXISTS "history_insert_citizen_owner" ON public.complaint_history;
CREATE POLICY "history_insert_citizen_owner" ON public.complaint_history
FOR INSERT TO authenticated
WITH CHECK (
  actor_id = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.complaints c
    WHERE c.id = complaint_id AND c.user_id = (SELECT auth.uid())
  )
);

