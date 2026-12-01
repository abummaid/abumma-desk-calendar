-- Abumma Desk Calendar: initial Supabase schema
-- Safe to run in Supabase SQL Editor. This migration does not touch local SQLite.
-- Admin bootstrap: create an account in Supabase Auth, then add its user UUID to
-- public.admin_users from the trusted SQL Editor or a trusted server process.
-- There is intentionally no client policy that lets a user grant themselves admin.

begin;

-- A helper used by trusted server-side functions and admin-editable records.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;

-- Admin membership is maintained only by a trusted operator/backend. Regular
-- authenticated users receive no write grants or RLS policies on this table.
create table if not exists public.admin_users (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default pg_catalog.now()
);

alter table public.admin_users enable row level security;
revoke all on table public.admin_users from public, anon, authenticated;

create or replace function public.is_abumma_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.admin_users as admins
    where admins.user_id = (select auth.uid())
  );
$$;

revoke all on function public.is_abumma_admin() from public;
grant execute on function public.is_abumma_admin() to anon, authenticated;

-- Editable website copy. The singleton row stores the current homepage and
-- shared navigation/footer text; product copy lives on each calendar_designs row.
create table if not exists public.site_content (
  id smallint primary key default 1 check (id = 1),
  brand_name text not null default 'Abumma Desk Calendar',
  collection_year smallint not null default 2027 check (collection_year between 1900 and 9999),
  hero_image_path text,
  home_headline text not null default 'Make Every Day a Little More Meaningful.',
  home_subtitle text not null default 'Abumma Desk Calendar',
  hero_description text not null default 'Thoughtfully designed mini calendars to bring beauty, clarity, and inspiration to your everyday moments.',
  hero_cta_label text not null default 'Explore Collection',
  hero_tagline text not null default 'A fresh page, every single day.',
  hero_visual_index text not null default 'NO. 01 — PRODUCT STUDY',
  hero_visual_caption text not null default 'ART CARTON · 260 GSM · PAPER STAND',
  collection_eyebrow text not null default 'THE COLLECTION',
  collection_title text not null default 'Abumma Desk Calendar {year}',
  collection_description text not null default 'Twelve months. A year of possibilities.',
  collection_note text not null default 'Visual concepts and working names — final designs to come.',
  about_title text not null default 'Designed for Your Everyday.',
  about_description text not null default 'A calendar can be more than a way to keep track. Abumma creates thoughtful little objects for the desk — bringing a sense of calm, a moment of beauty, and a gentle reminder to be here, in the day you are living.',
  about_cta_label text not null default 'Discover the collection',
  about_eyebrow text not null default 'A NOTE FROM {brand}',
  calendar_artwork_caption text not null default 'PAPER STACK · PAPER STAND',
  calendar_material_caption text not null default 'ART CARTON · 260 GSM',
  nav_home_label text not null default 'Home',
  nav_collection_label text not null default 'Collection',
  nav_about_label text not null default 'About',
  design_cta_label text not null default 'View Design',
  footer_tagline text not null default 'A little more meaning, in every day.',
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

insert into public.site_content (id)
values (1)
on conflict (id) do nothing;

drop trigger if exists site_content_set_updated_at on public.site_content;
create trigger site_content_set_updated_at
before update on public.site_content
for each row execute function public.set_updated_at();

-- Unlimited designs: records are created in the database rather than a fixed
-- Design A–J source-code list. Theme colors preserve the current local concepts.
create table if not exists public.calendar_designs (
  id uuid primary key default gen_random_uuid(),
  design_code text not null unique check (
    length(btrim(design_code)) between 1 and 80
    and design_code = upper(btrim(design_code))
  ),
  slug text not null unique check (slug = lower(slug) and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null check (length(btrim(name)) between 1 and 200),
  description text not null default '',
  cover_image_path text,
  status text not null default 'draft' check (status in ('draft', 'published', 'hidden')),
  sort_order integer not null default 0,
  theme_name text not null default 'sand',
  accent_color text not null default '#a77c54' check (accent_color ~ '^#[0-9A-Fa-f]{6}$'),
  paper_color text not null default '#f6efe3' check (paper_color ~ '^#[0-9A-Fa-f]{6}$'),
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

create index if not exists calendar_designs_public_order_idx
  on public.calendar_designs (sort_order, name)
  where status = 'published';

drop trigger if exists calendar_designs_set_updated_at on public.calendar_designs;
create trigger calendar_designs_set_updated_at
before update on public.calendar_designs
for each row execute function public.set_updated_at();

-- Multiple promotional assets can be attached to every design.
create table if not exists public.design_promotional_materials (
  id uuid primary key default gen_random_uuid(),
  design_id uuid not null references public.calendar_designs (id) on delete cascade,
  image_path text not null check (length(btrim(image_path)) > 0),
  alt_text text not null default '',
  sort_order integer not null default 0,
  created_at timestamptz not null default pg_catalog.now()
);

create index if not exists design_promotional_materials_order_idx
  on public.design_promotional_materials (design_id, sort_order);

-- Each design gets exactly one row with exactly twelve named nullable image
-- slots. A NULL slot means the admin has not uploaded that month's artwork yet.
create table if not exists public.design_month_images (
  design_id uuid primary key references public.calendar_designs (id) on delete cascade,
  january_image_path text,
  february_image_path text,
  march_image_path text,
  april_image_path text,
  may_image_path text,
  june_image_path text,
  july_image_path text,
  august_image_path text,
  september_image_path text,
  october_image_path text,
  november_image_path text,
  december_image_path text,
  updated_at timestamptz not null default pg_catalog.now()
);

create or replace function public.create_design_month_image_slots()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.design_month_images (design_id) values (new.id);
  return new;
end;
$$;

drop trigger if exists calendar_designs_create_month_slots on public.calendar_designs;
create trigger calendar_designs_create_month_slots
after insert on public.calendar_designs
for each row execute function public.create_design_month_image_slots();

drop trigger if exists design_month_images_set_updated_at on public.design_month_images;
create trigger design_month_images_set_updated_at
before update on public.design_month_images
for each row execute function public.set_updated_at();

-- Seed the ten current local concepts as drafts. This is initial data only;
-- there is no application-level limit on the number of future designs.
insert into public.calendar_designs
  (id, design_code, slug, name, description, status, sort_order, theme_name, accent_color, paper_color)
values
  ('10000000-0000-4000-8000-000000000001', 'DESIGN A', 'design-a', 'Design A', 'A paper-stack calendar with a paper stand. The sheets and stand are Art Carton 260 GSM.', 'draft', 1, 'sand',   '#a77c54', '#f6efe3'),
  ('10000000-0000-4000-8000-000000000002', 'DESIGN B', 'design-b', 'Design B', 'A paper-stack calendar with a paper stand. The sheets and stand are Art Carton 260 GSM.', 'draft', 2, 'sage',   '#65735d', '#e9eddf'),
  ('10000000-0000-4000-8000-000000000003', 'DESIGN C', 'design-c', 'Design C', 'A paper-stack calendar with a paper stand. The sheets and stand are Art Carton 260 GSM.', 'draft', 3, 'rose',   '#a96d65', '#f5e7df'),
  ('10000000-0000-4000-8000-000000000004', 'DESIGN D', 'design-d', 'Design D', 'A paper-stack calendar with a paper stand. The sheets and stand are Art Carton 260 GSM.', 'draft', 4, 'blue',   '#647787', '#e8edf0'),
  ('10000000-0000-4000-8000-000000000005', 'DESIGN E', 'design-e', 'Design E', 'A paper-stack calendar with a paper stand. The sheets and stand are Art Carton 260 GSM.', 'draft', 5, 'butter', '#a17d38', '#f4edcf'),
  ('10000000-0000-4000-8000-000000000006', 'DESIGN F', 'design-f', 'Design F', 'A paper-stack calendar with a paper stand. The sheets and stand are Art Carton 260 GSM.', 'draft', 6, 'clay',   '#a76d4c', '#f0e2d5'),
  ('10000000-0000-4000-8000-000000000007', 'DESIGN G', 'design-g', 'Design G', 'A paper-stack calendar with a paper stand. The sheets and stand are Art Carton 260 GSM.', 'draft', 7, 'lilac',  '#82708e', '#eee8f0'),
  ('10000000-0000-4000-8000-000000000008', 'DESIGN H', 'design-h', 'Design H', 'A paper-stack calendar with a paper stand. The sheets and stand are Art Carton 260 GSM.', 'draft', 8, 'olive',  '#79774b', '#ededdb'),
  ('10000000-0000-4000-8000-000000000009', 'DESIGN I', 'design-i', 'Design I', 'A paper-stack calendar with a paper stand. The sheets and stand are Art Carton 260 GSM.', 'draft', 9, 'coral',  '#bb7058', '#f5e5dc'),
  ('10000000-0000-4000-8000-000000000010', 'DESIGN J', 'design-j', 'Design J', 'A paper-stack calendar with a paper stand. The sheets and stand are Art Carton 260 GSM.', 'draft', 10, 'stone', '#73716a', '#eae8e2')
on conflict (id) do nothing;

-- Backfill slots for any seeded or pre-existing design. New designs are covered
-- by the trigger above; the primary key keeps this safe to repeat.
insert into public.design_month_images (design_id)
select id from public.calendar_designs
on conflict (design_id) do nothing;

-- Public visitors can read only published designs, their public image metadata,
-- and site copy. Authenticated admins can manage content after being allowlisted.
alter table public.site_content enable row level security;
alter table public.calendar_designs enable row level security;
alter table public.design_promotional_materials enable row level security;
alter table public.design_month_images enable row level security;

grant select on public.site_content, public.calendar_designs,
  public.design_promotional_materials, public.design_month_images to anon, authenticated;
grant insert, update, delete on public.site_content, public.calendar_designs,
  public.design_promotional_materials to authenticated;
grant update on public.design_month_images to authenticated;

drop policy if exists "Public can read site content" on public.site_content;
create policy "Public can read site content"
  on public.site_content for select to anon, authenticated using (true);
drop policy if exists "Admins manage site content" on public.site_content;
create policy "Admins manage site content"
  on public.site_content for all to authenticated
  using ((select public.is_abumma_admin()))
  with check ((select public.is_abumma_admin()));

drop policy if exists "Public can read published designs" on public.calendar_designs;
create policy "Public can read published designs"
  on public.calendar_designs for select to anon, authenticated
  using (status = 'published' or (select public.is_abumma_admin()));
drop policy if exists "Admins manage designs" on public.calendar_designs;
create policy "Admins manage designs"
  on public.calendar_designs for all to authenticated
  using ((select public.is_abumma_admin()))
  with check ((select public.is_abumma_admin()));

drop policy if exists "Public can read published design promotions" on public.design_promotional_materials;
create policy "Public can read published design promotions"
  on public.design_promotional_materials for select to anon, authenticated
  using (
    exists (
      select 1 from public.calendar_designs as design
      where design.id = design_promotional_materials.design_id
        and design.status = 'published'
    )
    or (select public.is_abumma_admin())
  );
drop policy if exists "Admins manage design promotions" on public.design_promotional_materials;
create policy "Admins manage design promotions"
  on public.design_promotional_materials for all to authenticated
  using ((select public.is_abumma_admin()))
  with check ((select public.is_abumma_admin()));

drop policy if exists "Public can read published monthly images" on public.design_month_images;
create policy "Public can read published monthly images"
  on public.design_month_images for select to anon, authenticated
  using (
    exists (
      select 1 from public.calendar_designs as design
      where design.id = design_month_images.design_id
        and design.status = 'published'
    )
    or (select public.is_abumma_admin())
  );
drop policy if exists "Admins update monthly images" on public.design_month_images;
create policy "Admins update monthly images"
  on public.design_month_images for update to authenticated
  using ((select public.is_abumma_admin()))
  with check ((select public.is_abumma_admin()));

-- One private bucket serves calendar covers, promotional materials and monthly
-- images. RLS grants public reads only to files referenced by homepage content
-- or a published design; every write operation is admin-only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'abumma-calendar-assets',
  'abumma-calendar-assets',
  false,
  10485760,
  array['image/jpeg', 'image/png', 'image/webp', 'image/avif']::text[]
)
on conflict (id) do nothing;

drop policy if exists "Public can view Abumma calendar assets" on storage.objects;
create policy "Public can view Abumma calendar assets"
  on storage.objects for select to anon, authenticated
  using (
    bucket_id = 'abumma-calendar-assets'
    and (
      (select public.is_abumma_admin())
      or exists (
        select 1 from public.site_content as content
        where content.hero_image_path = storage.objects.name
      )
      or exists (
        select 1 from public.calendar_designs as design
        where design.status = 'published'
          and design.cover_image_path = storage.objects.name
      )
      or exists (
        select 1
        from public.design_promotional_materials as material
        join public.calendar_designs as design on design.id = material.design_id
        where design.status = 'published'
          and material.image_path = storage.objects.name
      )
      or exists (
        select 1
        from public.design_month_images as monthly
        join public.calendar_designs as design on design.id = monthly.design_id
        where design.status = 'published'
          and storage.objects.name = any(array_remove(array[
            monthly.january_image_path,
            monthly.february_image_path,
            monthly.march_image_path,
            monthly.april_image_path,
            monthly.may_image_path,
            monthly.june_image_path,
            monthly.july_image_path,
            monthly.august_image_path,
            monthly.september_image_path,
            monthly.october_image_path,
            monthly.november_image_path,
            monthly.december_image_path
          ]::text[], null))
      )
    )
  );

drop policy if exists "Admins upload Abumma calendar assets" on storage.objects;
create policy "Admins upload Abumma calendar assets"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'abumma-calendar-assets' and (select public.is_abumma_admin()));

drop policy if exists "Admins update Abumma calendar assets" on storage.objects;
create policy "Admins update Abumma calendar assets"
  on storage.objects for update to authenticated
  using (bucket_id = 'abumma-calendar-assets' and (select public.is_abumma_admin()))
  with check (bucket_id = 'abumma-calendar-assets' and (select public.is_abumma_admin()));

drop policy if exists "Admins delete Abumma calendar assets" on storage.objects;
create policy "Admins delete Abumma calendar assets"
  on storage.objects for delete to authenticated
  using (bucket_id = 'abumma-calendar-assets' and (select public.is_abumma_admin()));

commit;
