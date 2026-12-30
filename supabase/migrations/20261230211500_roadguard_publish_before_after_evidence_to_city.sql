-- Allow same-city citizens to view both sides of published repair evidence.
-- Visibility is gated by can_view_city_community_complaint(), which requires an after-proof.
DROP POLICY IF EXISTS media_select_community_repair_evidence ON public.complaint_media;
CREATE POLICY media_select_community_repair_evidence
ON public.complaint_media FOR SELECT TO authenticated
USING (
  stage IN ('before','after')
  AND public.can_view_city_community_complaint(complaint_id)
);

DROP POLICY IF EXISTS complaint_proofs_read_community_repair_evidence ON storage.objects;
CREATE POLICY complaint_proofs_read_community_repair_evidence
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'complaint-proofs'
  AND (storage.foldername(name))[2] IN ('before','after')
  AND public.can_view_city_community_complaint(((storage.foldername(name))[1])::uuid)
);
