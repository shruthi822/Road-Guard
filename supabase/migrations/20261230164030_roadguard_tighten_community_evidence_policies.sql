-- Tighten community discussion and evidence visibility to the same approved,
-- same-city citizen rule used by the Community Feed itself.
drop policy if exists complaint_proofs_read_authorized on storage.objects;
create policy complaint_proofs_read_authorized
on storage.objects for select to authenticated
using (
  bucket_id = 'complaint-proofs'
  and exists (
    select 1
    from public.complaints c
    where c.id::text = (storage.foldername(name))[1]
      and (
        c.user_id = (select auth.uid())
        or private.can_access_complaint(c.id)
      )
  )
);

drop policy if exists comments_select_scoped on public.media_comments;
create policy comments_select_scoped
on public.media_comments for select to authenticated
using (
  exists (
    select 1
    from public.complaint_media m
    where m.id = media_comments.media_id
      and (
        private.can_access_complaint(m.complaint_id)
        or exists (
          select 1 from public.complaints c
          where c.id = m.complaint_id
            and c.user_id = (select auth.uid())
        )
        or private.can_view_city_community_complaint(m.complaint_id)
      )
  )
);

drop policy if exists citizens_comment_after_proof_same_city on public.media_comments;
create policy citizens_comment_after_proof_same_city
on public.media_comments for insert to authenticated
with check (
  user_id = (select auth.uid())
  and exists (
    select 1
    from public.complaint_media m
    where m.id = media_comments.media_id
      and m.stage = 'after'
      and private.can_view_city_community_complaint(m.complaint_id)
  )
);

drop policy if exists reactions_select_scoped on public.media_reactions;
create policy reactions_select_scoped
on public.media_reactions for select to authenticated
using (
  exists (
    select 1
    from public.complaint_media m
    where m.id = media_reactions.media_id
      and (
        private.can_access_complaint(m.complaint_id)
        or exists (
          select 1 from public.complaints c
          where c.id = m.complaint_id
            and c.user_id = (select auth.uid())
        )
        or private.can_view_city_community_complaint(m.complaint_id)
      )
  )
);
