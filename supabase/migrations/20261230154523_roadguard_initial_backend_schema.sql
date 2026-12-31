-- RoadGuard initial backend schema. Non-destructive: creates new objects only.
create extension if not exists pgcrypto;

do $$ begin
  create type public.app_role as enum ('citizen', 'municipal');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.complaint_status as enum (
    'Submitted',
    'Under Review',
    'Work in Progress',
    'Resolved – Awaiting Citizen Verification',
    'Partially Resolved',
    'Reopened',
    'Closed'
  );
exception when duplicate_object then null; end $$;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  email text not null,
  phone text,
  username text,
  role public.app_role not null default 'citizen',
  city text not null default '',
  address text,
  approved boolean not null default true,
  preferred_language text not null default 'en' check (preferred_language in ('en','te','hi')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists profiles_username_lower_uidx
  on public.profiles (lower(username)) where username is not null and username <> '';
create index if not exists profiles_city_lower_idx on public.profiles (lower(trim(city)));

create table if not exists public.complaints (
  id uuid primary key default gen_random_uuid(),
  public_id text not null unique,
  user_id uuid not null references public.profiles(id) on delete restrict,
  title text not null,
  description text not null,
  category text not null,
  severity text not null default 'Medium' check (severity in ('Low','Medium','High','Critical')),
  latitude double precision,
  longitude double precision,
  location_text text,
  status public.complaint_status not null default 'Submitted',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint complaints_latitude_range check (latitude is null or latitude between -90 and 90),
  constraint complaints_longitude_range check (longitude is null or longitude between -180 and 180)
);
create index if not exists complaints_user_created_idx on public.complaints(user_id, created_at desc);
create index if not exists complaints_status_created_idx on public.complaints(status, created_at desc);
create index if not exists complaints_city_lookup_idx on public.complaints(location_text);

create table if not exists public.complaint_media (
  id uuid primary key default gen_random_uuid(),
  complaint_id uuid not null references public.complaints(id) on delete cascade,
  uploaded_by uuid not null references public.profiles(id) on delete restrict,
  storage_path text not null unique,
  kind text not null check (kind in ('image','video')),
  stage text not null default 'original' check (stage in ('original','before','after')),
  created_at timestamptz not null default now()
);
create index if not exists complaint_media_complaint_idx on public.complaint_media(complaint_id, created_at);

create table if not exists public.complaint_history (
  id uuid primary key default gen_random_uuid(),
  complaint_id uuid not null references public.complaints(id) on delete cascade,
  status public.complaint_status not null,
  note text,
  actor_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists complaint_history_complaint_idx on public.complaint_history(complaint_id, created_at);

create table if not exists public.feedback (
  id uuid primary key default gen_random_uuid(),
  complaint_id uuid not null references public.complaints(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete restrict,
  outcome text not null check (outcome in ('Completely Solved','Partially Solved','Not Solved')),
  note text,
  created_at timestamptz not null default now(),
  unique (complaint_id, user_id)
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  message text not null,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_created_idx on public.notifications(user_id, created_at desc);

create table if not exists public.media_comments (
  id uuid primary key default gen_random_uuid(),
  media_id uuid not null references public.complaint_media(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  comment text not null check (char_length(trim(comment)) between 1 and 1000),
  created_at timestamptz not null default now()
);

create table if not exists public.media_reactions (
  id uuid primary key default gen_random_uuid(),
  media_id uuid not null references public.complaint_media(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  outcome text not null check (outcome in ('Completely Solved','Partially Solved','Not Solved')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (media_id, user_id)
);

create or replace function public.is_approved_municipal()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.role = 'municipal'::public.app_role
      and p.approved = true
  );
$$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, email, phone, username, city, address, role, approved)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    coalesce(new.email, ''),
    new.raw_user_meta_data ->> 'phone',
    new.raw_user_meta_data ->> 'username',
    coalesce(new.raw_user_meta_data ->> 'city', ''),
    new.raw_user_meta_data ->> 'address',
    'citizen'::public.app_role,
    true
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_roadguard on auth.users;
create trigger on_auth_user_created_roadguard
after insert on auth.users
for each row execute function public.handle_new_user();

create or replace function public.log_complaint_status_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.complaint_history (complaint_id, status, note, actor_id)
    values (new.id, new.status, 'Complaint submitted', new.user_id);
    return new;
  end if;
  if new.status is distinct from old.status then
    new.updated_at := now();
    insert into public.complaint_history (complaint_id, status, note, actor_id)
    values (new.id, new.status, 'Status updated', (select auth.uid()));
    insert into public.notifications (user_id, message)
    values (new.user_id, 'Complaint ' || new.public_id || ' updated: ' || new.status::text);
  end if;
  return new;
end;
$$;

drop trigger if exists complaints_status_history on public.complaints;
create trigger complaints_status_history
before insert or update of status on public.complaints
for each row execute function public.log_complaint_status_change();

create or replace function public.apply_citizen_feedback()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare next_status public.complaint_status;
begin
  if new.outcome = 'Completely Solved' then
    next_status := 'Closed'::public.complaint_status;
  else
    next_status := 'Reopened'::public.complaint_status;
  end if;
  update public.complaints
  set status = next_status, updated_at = now()
  where id = new.complaint_id;
  return new;
end;
$$;

drop trigger if exists feedback_updates_complaint on public.feedback;
create trigger feedback_updates_complaint
after insert on public.feedback
for each row execute function public.apply_citizen_feedback();

-- Private storage: proof photos and videos are never publicly addressable.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('complaint-proofs', 'complaint-proofs', false, 31457280,
        array['image/jpeg','image/png','image/webp','video/mp4','video/quicktime','video/webm'])
on conflict (id) do nothing;

alter table public.profiles enable row level security;
alter table public.complaints enable row level security;
alter table public.complaint_media enable row level security;
alter table public.complaint_history enable row level security;
alter table public.feedback enable row level security;
alter table public.notifications enable row level security;
alter table public.media_comments enable row level security;
alter table public.media_reactions enable row level security;

drop policy if exists "profiles_select_self_or_municipal" on public.profiles;
create policy "profiles_select_self_or_municipal" on public.profiles
for select to authenticated
using (id = (select auth.uid()) or (select public.is_approved_municipal()));

drop policy if exists "profiles_update_self_nonprivileged" on public.profiles;
create policy "profiles_update_self_nonprivileged" on public.profiles
for update to authenticated
using (id = (select auth.uid()))
with check (
  id = (select auth.uid())
  and role = (select role from public.profiles p where p.id = (select auth.uid()))
  and approved = (select approved from public.profiles p where p.id = (select auth.uid()))
);

drop policy if exists "complaints_select_owner_or_municipal" on public.complaints;
create policy "complaints_select_owner_or_municipal" on public.complaints
for select to authenticated
using (user_id = (select auth.uid()) or (select public.is_approved_municipal()));

drop policy if exists "citizens_create_own_complaints" on public.complaints;
create policy "citizens_create_own_complaints" on public.complaints
for insert to authenticated
with check (
  user_id = (select auth.uid())
  and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'citizen'::public.app_role)
);

drop policy if exists "municipal_update_complaints" on public.complaints;
create policy "municipal_update_complaints" on public.complaints
for update to authenticated
using ((select public.is_approved_municipal()))
with check ((select public.is_approved_municipal()));

drop policy if exists "media_select_visible_complaints" on public.complaint_media;
create policy "media_select_visible_complaints" on public.complaint_media
for select to authenticated
using (
  exists (
    select 1 from public.complaints c
    where c.id = complaint_id
      and (c.user_id = (select auth.uid()) or (select public.is_approved_municipal())
        or (stage = 'after' and exists (
          select 1 from public.profiles owner
          join public.profiles viewer on viewer.id = (select auth.uid())
          where owner.id = c.user_id and lower(trim(owner.city)) = lower(trim(viewer.city))
        )))
  )
);

drop policy if exists "citizen_upload_original_media" on public.complaint_media;
create policy "citizen_upload_original_media" on public.complaint_media
for insert to authenticated
with check (
  uploaded_by = (select auth.uid())
  and stage = 'original'
  and exists (select 1 from public.complaints c where c.id = complaint_id and c.user_id = (select auth.uid()))
);

drop policy if exists "municipal_upload_repair_proof" on public.complaint_media;
create policy "municipal_upload_repair_proof" on public.complaint_media
for insert to authenticated
with check (
  uploaded_by = (select auth.uid())
  and stage in ('before','after')
  and (select public.is_approved_municipal())
);

drop policy if exists "history_select_visible_complaints" on public.complaint_history;
create policy "history_select_visible_complaints" on public.complaint_history
for select to authenticated
using (exists (select 1 from public.complaints c where c.id = complaint_id and (c.user_id = (select auth.uid()) or (select public.is_approved_municipal()))));

drop policy if exists "feedback_select_owner_or_municipal" on public.feedback;
create policy "feedback_select_owner_or_municipal" on public.feedback
for select to authenticated
using (user_id = (select auth.uid()) or (select public.is_approved_municipal()));

drop policy if exists "citizen_feedback_own_resolved_complaint" on public.feedback;
create policy "citizen_feedback_own_resolved_complaint" on public.feedback
for insert to authenticated
with check (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.complaints c
    where c.id = complaint_id and c.user_id = (select auth.uid())
      and c.status = 'Resolved – Awaiting Citizen Verification'::public.complaint_status
  )
);

drop policy if exists "notifications_select_own" on public.notifications;
create policy "notifications_select_own" on public.notifications
for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "notifications_update_own" on public.notifications;
create policy "notifications_update_own" on public.notifications
for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "comments_select_visible_after_proof" on public.media_comments;
create policy "comments_select_visible_after_proof" on public.media_comments
for select to authenticated
using (
  exists (
    select 1 from public.complaint_media m
    join public.complaints c on c.id = m.complaint_id
    join public.profiles owner on owner.id = c.user_id
    join public.profiles viewer on viewer.id = (select auth.uid())
    where m.id = media_id and m.stage = 'after'
      and (c.user_id = (select auth.uid()) or (select public.is_approved_municipal())
        or lower(trim(owner.city)) = lower(trim(viewer.city)))
  )
);
drop policy if exists "citizens_comment_after_proof_same_city" on public.media_comments;
create policy "citizens_comment_after_proof_same_city" on public.media_comments
for insert to authenticated
with check (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.complaint_media m
    join public.complaints c on c.id = m.complaint_id
    join public.profiles owner on owner.id = c.user_id
    join public.profiles viewer on viewer.id = (select auth.uid())
    where m.id = media_id and m.stage = 'after'
      and viewer.role = 'citizen'::public.app_role
      and lower(trim(owner.city)) = lower(trim(viewer.city))
  )
);
drop policy if exists "reactions_select_visible_after_proof" on public.media_reactions;
create policy "reactions_select_visible_after_proof" on public.media_reactions
for select to authenticated
using (
  exists (
    select 1 from public.complaint_media m
    join public.complaints c on c.id = m.complaint_id
    join public.profiles owner on owner.id = c.user_id
    join public.profiles viewer on viewer.id = (select auth.uid())
    where m.id = media_id and m.stage = 'after'
      and (c.user_id = (select auth.uid()) or (select public.is_approved_municipal())
        or lower(trim(owner.city)) = lower(trim(viewer.city)))
  )
);
drop policy if exists "citizens_react_after_proof_same_city" on public.media_reactions;
create policy "citizens_react_after_proof_same_city" on public.media_reactions
for insert to authenticated
with check (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.complaint_media m
    join public.complaints c on c.id = m.complaint_id
    join public.profiles owner on owner.id = c.user_id
    join public.profiles viewer on viewer.id = (select auth.uid())
    where m.id = media_id and m.stage = 'after'
      and viewer.role = 'citizen'::public.app_role
      and lower(trim(owner.city)) = lower(trim(viewer.city))
  )
);
drop policy if exists "citizens_update_own_reaction" on public.media_reactions;
create policy "citizens_update_own_reaction" on public.media_reactions
for update to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

-- Storage access follows complaint ownership and municipal approval.
drop policy if exists "complaint_proofs_read_authorized" on storage.objects;
create policy "complaint_proofs_read_authorized" on storage.objects
for select to authenticated
using (
  bucket_id = 'complaint-proofs'
  and exists (
    select 1 from public.complaints c
    where c.id::text = (storage.foldername(name))[1]
      and (
        c.user_id = (select auth.uid())
        or (select public.is_approved_municipal())
        or (
          exists (
            select 1 from public.profiles owner
            join public.profiles viewer on viewer.id = (select auth.uid())
            where owner.id = c.user_id
              and lower(trim(owner.city)) = lower(trim(viewer.city))
              and (storage.foldername(name))[2] = 'after'
          )
        )
      )
  )
);
drop policy if exists "citizens_upload_original_complaint_files" on storage.objects;
create policy "citizens_upload_original_complaint_files" on storage.objects
for insert to authenticated
with check (
  bucket_id = 'complaint-proofs'
  and (storage.foldername(name))[2] = 'original'
  and exists (
    select 1 from public.complaints c
    where c.id::text = (storage.foldername(name))[1]
      and c.user_id = (select auth.uid())
  )
);
drop policy if exists "municipal_upload_before_after_proof" on storage.objects;
create policy "municipal_upload_before_after_proof" on storage.objects
for insert to authenticated
with check (
  bucket_id = 'complaint-proofs'
  and (storage.foldername(name))[2] in ('before','after')
  and (select public.is_approved_municipal())
  and exists (
    select 1 from public.complaints c
    where c.id::text = (storage.foldername(name))[1]
  )
);

