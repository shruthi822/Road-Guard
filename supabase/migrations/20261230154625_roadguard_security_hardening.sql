revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.log_complaint_status_change() from public, anon, authenticated;
revoke all on function public.apply_citizen_feedback() from public, anon, authenticated;
revoke execute on function public.is_approved_municipal() from public, anon;
grant execute on function public.is_approved_municipal() to authenticated;
revoke execute on function public.can_access_complaint(uuid) from public, anon;
grant execute on function public.can_access_complaint(uuid) to authenticated;

drop policy if exists profiles_select_self_or_municipal on public.profiles;
create policy profiles_select_self_or_city_staff
on public.profiles for select to authenticated
using (
  id = (select auth.uid())
  or exists (
    select 1 from public.profiles staff
    where staff.id = (select auth.uid())
      and staff.role = 'municipal'::public.app_role
      and staff.approved = true
      and lower(trim(staff.city)) = lower(trim(profiles.city))
  )
);

