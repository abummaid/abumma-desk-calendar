-- Abumma Desk Calendar: add watermark preview path columns
-- Stage 1 of the watermark protection system.
--
-- WHAT THIS MIGRATION DOES
-- Adds 14 new nullable text columns that will store paths to watermarked
-- preview copies of uploaded images:
--   • 1 column on calendar_designs      (cover_preview_path)
--   • 12 columns on design_month_images  ({month}_preview_image_path)
--   • 1 column on design_promotional_materials (preview_image_path)
--
-- WHAT THIS MIGRATION DOES NOT DO
-- • Does not alter, rename, or drop any existing column.
-- • Does not modify any original image paths.
-- • Does not change any RLS policy.
-- • Does not touch any Storage object.
-- • Does not affect any currently running application code.
--
-- SAFETY
-- All new columns are nullable with no default value.
-- Every existing row receives NULL in every new column.
-- The existing application ignores unknown columns, so this migration
-- is fully backwards-compatible with the currently deployed code.
--
-- ROLLBACK
-- See rollback instructions at the bottom of this file.
-- Rolling back drops only preview columns. All original columns,
-- rows, and Storage objects are completely unaffected.

begin;

-- ================================================================
-- calendar_designs: one preview path for the cover image
-- ================================================================
alter table public.calendar_designs
  add column if not exists cover_preview_path text;

comment on column public.calendar_designs.cover_preview_path is
  'Storage path of the watermarked preview copy of the cover image. '
  'NULL until a preview has been successfully generated and validated. '
  'Never contains the same path as cover_image_path.';

-- ================================================================
-- design_month_images: one preview path per calendar month (12 total)
-- ================================================================
alter table public.design_month_images
  add column if not exists january_preview_image_path   text,
  add column if not exists february_preview_image_path  text,
  add column if not exists march_preview_image_path     text,
  add column if not exists april_preview_image_path     text,
  add column if not exists may_preview_image_path       text,
  add column if not exists june_preview_image_path      text,
  add column if not exists july_preview_image_path      text,
  add column if not exists august_preview_image_path    text,
  add column if not exists september_preview_image_path text,
  add column if not exists october_preview_image_path   text,
  add column if not exists november_preview_image_path  text,
  add column if not exists december_preview_image_path  text;

comment on column public.design_month_images.january_preview_image_path   is 'Watermarked preview path for January.   NULL until generated.';
comment on column public.design_month_images.february_preview_image_path  is 'Watermarked preview path for February.  NULL until generated.';
comment on column public.design_month_images.march_preview_image_path     is 'Watermarked preview path for March.     NULL until generated.';
comment on column public.design_month_images.april_preview_image_path     is 'Watermarked preview path for April.     NULL until generated.';
comment on column public.design_month_images.may_preview_image_path       is 'Watermarked preview path for May.       NULL until generated.';
comment on column public.design_month_images.june_preview_image_path      is 'Watermarked preview path for June.      NULL until generated.';
comment on column public.design_month_images.july_preview_image_path      is 'Watermarked preview path for July.      NULL until generated.';
comment on column public.design_month_images.august_preview_image_path    is 'Watermarked preview path for August.    NULL until generated.';
comment on column public.design_month_images.september_preview_image_path is 'Watermarked preview path for September. NULL until generated.';
comment on column public.design_month_images.october_preview_image_path   is 'Watermarked preview path for October.   NULL until generated.';
comment on column public.design_month_images.november_preview_image_path  is 'Watermarked preview path for November.  NULL until generated.';
comment on column public.design_month_images.december_preview_image_path  is 'Watermarked preview path for December.  NULL until generated.';

-- ================================================================
-- design_promotional_materials: one preview path per material row
-- ================================================================
alter table public.design_promotional_materials
  add column if not exists preview_image_path text;

comment on column public.design_promotional_materials.preview_image_path is
  'Storage path of the watermarked preview copy of this promotional image. '
  'NULL until a preview has been successfully generated and validated. '
  'Never contains the same path as image_path.';

commit;

-- ================================================================
-- ROLLBACK INSTRUCTIONS
-- ================================================================
-- If this migration must be undone, run the following SQL in the
-- Supabase SQL Editor. Read every instruction before executing.
--
-- IMPORTANT: Run the inventory query first to check whether any
-- preview paths have already been written. If preview paths exist,
-- save the output before proceeding — those Storage objects will
-- become orphaned (no DB reference) after the columns are dropped.
-- They can be deleted manually from Storage afterward using the
-- saved paths. Original Storage objects are NEVER affected.
--
-- Step 1 — inventory any written preview paths (run first, save output):
--
--   select 'cover' as slot, id::text as row_id, cover_preview_path as preview_path
--   from public.calendar_designs
--   where cover_preview_path is not null
--   union all
--   select 'january',   design_id::text, january_preview_image_path
--   from public.design_month_images where january_preview_image_path is not null
--   union all
--   select 'february',  design_id::text, february_preview_image_path
--   from public.design_month_images where february_preview_image_path is not null
--   union all
--   select 'march',     design_id::text, march_preview_image_path
--   from public.design_month_images where march_preview_image_path is not null
--   union all
--   select 'april',     design_id::text, april_preview_image_path
--   from public.design_month_images where april_preview_image_path is not null
--   union all
--   select 'may',       design_id::text, may_preview_image_path
--   from public.design_month_images where may_preview_image_path is not null
--   union all
--   select 'june',      design_id::text, june_preview_image_path
--   from public.design_month_images where june_preview_image_path is not null
--   union all
--   select 'july',      design_id::text, july_preview_image_path
--   from public.design_month_images where july_preview_image_path is not null
--   union all
--   select 'august',    design_id::text, august_preview_image_path
--   from public.design_month_images where august_preview_image_path is not null
--   union all
--   select 'september', design_id::text, september_preview_image_path
--   from public.design_month_images where september_preview_image_path is not null
--   union all
--   select 'october',   design_id::text, october_preview_image_path
--   from public.design_month_images where october_preview_image_path is not null
--   union all
--   select 'november',  design_id::text, november_preview_image_path
--   from public.design_month_images where november_preview_image_path is not null
--   union all
--   select 'december',  design_id::text, december_preview_image_path
--   from public.design_month_images where december_preview_image_path is not null
--   union all
--   select 'promotional', id::text, preview_image_path
--   from public.design_promotional_materials where preview_image_path is not null;
--
-- Step 2 — drop the preview columns:
--
--   begin;
--
--   alter table public.calendar_designs
--     drop column if exists cover_preview_path;
--
--   alter table public.design_month_images
--     drop column if exists january_preview_image_path,
--     drop column if exists february_preview_image_path,
--     drop column if exists march_preview_image_path,
--     drop column if exists april_preview_image_path,
--     drop column if exists may_preview_image_path,
--     drop column if exists june_preview_image_path,
--     drop column if exists july_preview_image_path,
--     drop column if exists august_preview_image_path,
--     drop column if exists september_preview_image_path,
--     drop column if exists october_preview_image_path,
--     drop column if exists november_preview_image_path,
--     drop column if exists december_preview_image_path;
--
--   alter table public.design_promotional_materials
--     drop column if exists preview_image_path;
--
--   commit;
--
-- Step 3 — clean up orphaned preview Storage objects (if any were
-- found in Step 1). Delete only the paths from the Step 1 output.
-- Do not delete any path that does not contain "/previews/" in it.
-- Original paths never contain "/previews/".
