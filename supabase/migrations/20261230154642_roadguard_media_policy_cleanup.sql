drop policy if exists citizen_upload_original_media on public.complaint_media;
drop policy if exists municipal_upload_repair_proof on public.complaint_media;
create policy complaint_participant_upload_media
on public.complaint_media for insert to authenticated
with check (
  uploaded_by = (select auth.uid())
  and (
    (
      stage = 'original'
      and exists (
        select 1 from public.complaints c
        where c.id = complaint_id and c.user_id = (select auth.uid())
      )
    )
    or
    (
      stage in ('before','after')
      and public.can_access_complaint(complaint_id)
    )
  )
);

