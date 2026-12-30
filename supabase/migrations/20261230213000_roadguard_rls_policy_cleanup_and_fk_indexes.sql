-- RoadGuard RLS policy cleanup and supporting indexes.
-- Remove weaker or duplicate permissive policies; retain policies with distinct scope.
DROP POLICY IF EXISTS history_select_visible_complaints ON public.complaint_history;
DROP POLICY IF EXISTS complaints_insert_citizen ON public.complaints;
DROP POLICY IF EXISTS complaints_select_owner_or_city_staff ON public.complaints;
DROP POLICY IF EXISTS municipal_update_city_complaints ON public.complaints;
DROP POLICY IF EXISTS media_insert_scoped ON public.complaint_media;
DROP POLICY IF EXISTS feedback_insert_owner ON public.feedback;
DROP POLICY IF EXISTS feedback_select_owner_or_city_staff ON public.feedback;
DROP POLICY IF EXISTS comments_insert_citizen_city ON public.media_comments;
DROP POLICY IF EXISTS citizens_react_after_proof_same_city ON public.media_reactions;
DROP POLICY IF EXISTS citizens_update_own_reaction ON public.media_reactions;
DROP POLICY IF EXISTS profiles_select_self_or_city_staff ON public.profiles;

-- The old generic storage rules expected a different folder layout and could
-- cast a stage folder (e.g. 'original') to UUID. Keep the explicit rules whose
-- layout is complaint_id/stage/user_id/filename.
DROP POLICY IF EXISTS complaint_proofs_read_scoped ON storage.objects;
DROP POLICY IF EXISTS complaint_proofs_upload_scoped ON storage.objects;
DROP POLICY IF EXISTS complaint_proofs_delete_owner ON storage.objects;

CREATE INDEX IF NOT EXISTS complaint_media_uploaded_by_idx ON public.complaint_media(uploaded_by);
CREATE INDEX IF NOT EXISTS complaint_history_actor_idx ON public.complaint_history(actor_id);
CREATE INDEX IF NOT EXISTS feedback_user_created_idx ON public.feedback(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS media_comments_media_created_idx ON public.media_comments(media_id, created_at DESC);
CREATE INDEX IF NOT EXISTS media_comments_user_idx ON public.media_comments(user_id);
CREATE INDEX IF NOT EXISTS media_reactions_user_idx ON public.media_reactions(user_id);
