create or replace function public.can_access_complaint(target_complaint_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.complaints c
    join public.profiles citizen on citizen.id = c.user_id
    join public.profiles staff on staff.id = (select auth.uid())
    where c.id = target_complaint_id
      and staff.role = 'municipal'::public.app_role
      and staff.approved = true
      and lower(trim(staff.city)) = lower(trim(citizen.city))
  );
$$;

drop policy if exists complaints_select_owner_or_municipal on public.complaints;
create policy complaints_select_owner_or_city_staff
on public.complaints for select to authenticated
using (user_id = (select auth.uid()) or public.can_access_complaint(id));

drop policy if exists municipal_update_complaints on public.complaints;
create policy municipal_update_city_complaints
on public.complaints for update to authenticated
using (public.can_access_complaint(id))
with check (public.can_access_complaint(id));

drop policy if exists history_select_visible_complaints on public.complaint_history;
create policy history_select_visible_complaints
on public.complaint_history for select to authenticated
using (
  exists (
    select 1 from public.complaints c
    where c.id = complaint_history.complaint_id
      and (c.user_id = (select auth.uid()) or public.can_access_complaint(c.id))
  )
);

drop policy if exists media_select_visible_complaints on public.complaint_media;
create policy media_select_visible_complaints
on public.complaint_media for select to authenticated
using (
  exists (
    select 1 from public.complaints c
    where c.id = complaint_media.complaint_id
      and (
        c.user_id = (select auth.uid())
        or public.can_access_complaint(c.id)
        or (
          complaint_media.stage = 'after'
          and exists (
            select 1 from public.profiles owner, public.profiles viewer
            where owner.id = c.user_id
              and viewer.id = (select auth.uid())
              and lower(trim(owner.city)) = lower(trim(viewer.city))
          )
        )
      )
  )
);

drop policy if exists municipal_upload_repair_proof on public.complaint_media;
create policy municipal_upload_repair_proof
on public.complaint_media for insert to authenticated
with check (
  uploaded_by = (select auth.uid())
  and stage in ('before','after')
  and public.can_access_complaint(complaint_id)
);

drop policy if exists feedback_select_owner_or_municipal on public.feedback;
create policy feedback_select_owner_or_city_staff
on public.feedback for select to authenticated
using (
  user_id = (select auth.uid())
  or public.can_access_complaint(complaint_id)
);

drop policy if exists complaint_proofs_read_authorized on storage.objects;
create policy complaint_proofs_read_authorized
on storage.objects for select to authenticated
using (
  bucket_id = 'complaint-proofs'
  and exists (
    select 1
    from public.complaints c
    where c.id::text = (storage.foldername(objects.name))[1]
      and (
        c.user_id = (select auth.uid())
        or public.can_access_complaint(c.id)
        or (
          (storage.foldername(objects.name))[2] = 'after'
          and exists (
            select 1 from public.profiles owner, public.profiles viewer
            where owner.id = c.user_id
              and viewer.id = (select auth.uid())
              and lower(trim(owner.city)) = lower(trim(viewer.city))
          )
        )
      )
  )
);

drop policy if exists municipal_upload_before_after_proof on storage.objects;
create policy municipal_upload_before_after_proof
on storage.objects for insert to authenticated
with check (
  bucket_id = 'complaint-proofs'
  and (storage.foldername(name))[2] in ('before','after')
  and exists (
    select 1 from public.complaints c
    where c.id::text = (storage.foldername(name))[1]
      and public.can_access_complaint(c.id)
  )
);

