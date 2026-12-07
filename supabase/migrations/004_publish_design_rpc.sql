-- Abumma Desk Calendar: publish_design_with_previews() RPC
-- Stage 1 of the watermark protection system.
--
-- PREREQUISITES
-- Migration 002_add_preview_columns.sql must already be applied.
--
-- WHAT THIS MIGRATION DOES
-- Creates a single stored function: public.publish_design_with_previews()
-- This function is the ONLY path by which a design can transition from
-- draft/hidden to published status once the watermark system is active.
--
-- The function:
--   1. Rejects non-admin callers before touching any data.
--   2. Locks the design row, monthly images row, and all existing
--      promotional material rows in a consistent order (1→2→3).
--   3. Accepts an exact snapshot of Storage-validated preview paths
--      from the application layer.
--   4. Compares every locked DB preview path against the snapshot.
--   5. Rejects if any path is NULL, missing from the snapshot, or
--      differs from the snapshot value.
--   6. Updates status to 'published' atomically if all checks pass.
--
-- WHAT THIS MIGRATION DOES NOT DO
-- • Does not alter any existing table or column.
-- • Does not change any RLS policy.
-- • Does not touch any Storage object.
-- • Does not affect any currently running application code.
--   The existing PATCH /api/admin/designs/[id] route continues to
--   use updateAdminDesign() until Stage 3 wires it to this RPC.
--
-- ROLLBACK
-- See rollback instructions at the bottom of this file.

begin;

-- ================================================================
-- publish_design_with_previews(p_design_id, p_preview_snapshot)
--
-- Parameters
-- ----------
-- p_design_id       uuid    The design to publish.
-- p_preview_snapshot jsonb  Exact Storage-validated preview paths,
--                           built by the application after calling
--                           validateStoredCalendarImage() on each path.
--
-- Expected snapshot shape:
-- {
--   "cover": "designs/{uuid}/cover/previews/{uuid}.webp",
--   "months": {
--     "january":   "designs/{uuid}/months/january/previews/{uuid}.webp",
--     "february":  "...",  -- all 12 months required
--     ...
--     "december":  "..."
--   },
--   "promotional": {
--     "{material-uuid-1}": "designs/{uuid}/promotional/previews/{uuid}.webp",
--     "{material-uuid-2}": "..."
--     -- one entry per currently attached promotional material; may be empty {}
--   }
-- }
--
-- Return values (jsonb)
-- ---------------------
-- { "ok": true }
--   Publication succeeded.
--
-- { "ok": false, "code": "unauthorized" }
--   Caller is not in admin_users. No design, monthly image, or promotional material data was read or modified.
--
-- { "ok": false, "code": "design_not_found" }
--   No design exists with p_design_id.
--
-- { "ok": false, "code": "already_published" }
--   Design status is already 'published'. No change made.
--
-- { "ok": false, "code": "month_images_row_missing" }
--   The design_month_images row is absent (data integrity anomaly).
--
-- { "ok": false, "code": "snapshot_incomplete", "detail": "..." }
--   The application did not supply a required path in the snapshot.
--   The application must rebuild the snapshot and retry.
--
-- { "ok": false, "code": "snapshot_mismatch",
--   "mismatches": ["cover:null_in_db", "january:path_changed", ...] }
--   One or more DB preview paths differ from the validated snapshot.
--   Either a path was NULLed or changed between Storage validation and
--   the RPC call. The application must re-validate from scratch.
-- ================================================================
create or replace function public.publish_design_with_previews(
  p_design_id        uuid,
  p_preview_snapshot jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''   -- prevents search_path hijacking; all identifiers must be fully qualified
as $$
declare
  v_design         public.calendar_designs%rowtype;
  v_monthly        public.design_month_images%rowtype;
  v_promo_rec      public.design_promotional_materials%rowtype;
  v_promo_total    integer := 0;
  v_snap_cover     text;
  v_snap_month     text;
  v_snap_promo_id  text;
  v_snap_promo_path text;
  v_snap_promo_count integer := 0;
  v_promo_field      jsonb;
  v_mismatches     text[] := array[]::text[];
begin

  -- ================================================================
  -- AUTHORIZATION GUARD
  --
  -- SECURITY DEFINER causes this function to run with the privileges
  -- of the function owner (the role that executed CREATE FUNCTION),
  -- bypassing RLS on all internal queries. The admin check below is
  -- therefore MANDATORY and must be the absolute first action before
  -- any data is read or locked.
  --
  -- coalesce(..., false) IS NOT TRUE is fail-closed:
  --   TRUE  → passes (confirmed admin)
  --   FALSE → rejects (authenticated non-admin)
  --   NULL  → rejects (auth.uid() unavailable or query failed)
  -- ================================================================
  if coalesce((select public.is_abumma_admin()), false) is not true then
    return jsonb_build_object('ok', false, 'code', 'unauthorized');
  end if;

  -- ================================================================
  -- STEP 1: Lock the design row.
  --
  -- FOR UPDATE:
  --   • Blocks concurrent status changes on this design.
  --   • Blocks concurrent updates to cover_preview_path.
  --   • Blocks concurrent INSERTs into design_promotional_materials
  --     (the FK check acquires a KEY SHARE lock on the referenced
  --     calendar_designs row; KEY SHARE conflicts with FOR UPDATE,
  --     so the INSERT waits until this transaction commits or rolls back).
  -- Lock order position: 1 of 3.
  -- ================================================================
  select * into v_design
  from public.calendar_designs
  where id = p_design_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'design_not_found');
  end if;

  if v_design.status = 'published' then
    return jsonb_build_object('ok', false, 'code', 'already_published');
  end if;

  -- ================================================================
  -- STEP 2: Validate cover preview path against snapshot.
  --
  -- After the FOR UPDATE lock, v_design.cover_preview_path is the
  -- authoritative value. It must exactly match what the application
  -- validated in Storage.
  -- ================================================================
  v_snap_cover := p_preview_snapshot->>'cover';

  if v_snap_cover is null or v_snap_cover = '' then
    return jsonb_build_object(
      'ok', false, 'code', 'snapshot_incomplete', 'detail', 'cover'
    );
  end if;

  if v_design.cover_preview_path is null then
    v_mismatches := v_mismatches || 'cover:null_in_db';
  elsif v_design.cover_preview_path <> v_snap_cover then
    v_mismatches := v_mismatches || 'cover:path_changed';
  end if;

  -- ================================================================
  -- STEP 3: Lock the monthly images row.
  --
  -- FOR UPDATE:
  --   • Blocks concurrent NULLing of any preview column on this row.
  -- Lock order position: 2 of 3.
  --
  -- Absence of this row indicates a data integrity anomaly (the
  -- create_design_month_image_slots trigger should always create it).
  -- ================================================================
  select * into v_monthly
  from public.design_month_images
  where design_id = p_design_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'month_images_row_missing');
  end if;

  -- ================================================================
  -- STEP 4: Validate all 12 monthly preview paths against snapshot.
  --
  -- Each check: reject if the application did not supply the path,
  -- if the DB value is NULL, or if the DB value differs from the
  -- snapshot. Mismatches accumulate rather than fail-fast so that
  -- the admin sees all missing/changed paths in one response.
  -- ================================================================

  v_snap_month := p_preview_snapshot->'months'->>'january';
  if v_snap_month is null or v_snap_month = '' then
    return jsonb_build_object('ok', false, 'code', 'snapshot_incomplete', 'detail', 'january');
  end if;
  if v_monthly.january_preview_image_path is null then
    v_mismatches := v_mismatches || 'january:null_in_db';
  elsif v_monthly.january_preview_image_path <> v_snap_month then
    v_mismatches := v_mismatches || 'january:path_changed';
  end if;

  v_snap_month := p_preview_snapshot->'months'->>'february';
  if v_snap_month is null or v_snap_month = '' then
    return jsonb_build_object('ok', false, 'code', 'snapshot_incomplete', 'detail', 'february');
  end if;
  if v_monthly.february_preview_image_path is null then
    v_mismatches := v_mismatches || 'february:null_in_db';
  elsif v_monthly.february_preview_image_path <> v_snap_month then
    v_mismatches := v_mismatches || 'february:path_changed';
  end if;

  v_snap_month := p_preview_snapshot->'months'->>'march';
  if v_snap_month is null or v_snap_month = '' then
    return jsonb_build_object('ok', false, 'code', 'snapshot_incomplete', 'detail', 'march');
  end if;
  if v_monthly.march_preview_image_path is null then
    v_mismatches := v_mismatches || 'march:null_in_db';
  elsif v_monthly.march_preview_image_path <> v_snap_month then
    v_mismatches := v_mismatches || 'march:path_changed';
  end if;

  v_snap_month := p_preview_snapshot->'months'->>'april';
  if v_snap_month is null or v_snap_month = '' then
    return jsonb_build_object('ok', false, 'code', 'snapshot_incomplete', 'detail', 'april');
  end if;
  if v_monthly.april_preview_image_path is null then
    v_mismatches := v_mismatches || 'april:null_in_db';
  elsif v_monthly.april_preview_image_path <> v_snap_month then
    v_mismatches := v_mismatches || 'april:path_changed';
  end if;

  v_snap_month := p_preview_snapshot->'months'->>'may';
  if v_snap_month is null or v_snap_month = '' then
    return jsonb_build_object('ok', false, 'code', 'snapshot_incomplete', 'detail', 'may');
  end if;
  if v_monthly.may_preview_image_path is null then
    v_mismatches := v_mismatches || 'may:null_in_db';
  elsif v_monthly.may_preview_image_path <> v_snap_month then
    v_mismatches := v_mismatches || 'may:path_changed';
  end if;

  v_snap_month := p_preview_snapshot->'months'->>'june';
  if v_snap_month is null or v_snap_month = '' then
    return jsonb_build_object('ok', false, 'code', 'snapshot_incomplete', 'detail', 'june');
  end if;
  if v_monthly.june_preview_image_path is null then
    v_mismatches := v_mismatches || 'june:null_in_db';
  elsif v_monthly.june_preview_image_path <> v_snap_month then
    v_mismatches := v_mismatches || 'june:path_changed';
  end if;

  v_snap_month := p_preview_snapshot->'months'->>'july';
  if v_snap_month is null or v_snap_month = '' then
    return jsonb_build_object('ok', false, 'code', 'snapshot_incomplete', 'detail', 'july');
  end if;
  if v_monthly.july_preview_image_path is null then
    v_mismatches := v_mismatches || 'july:null_in_db';
  elsif v_monthly.july_preview_image_path <> v_snap_month then
    v_mismatches := v_mismatches || 'july:path_changed';
  end if;

  v_snap_month := p_preview_snapshot->'months'->>'august';
  if v_snap_month is null or v_snap_month = '' then
    return jsonb_build_object('ok', false, 'code', 'snapshot_incomplete', 'detail', 'august');
  end if;
  if v_monthly.august_preview_image_path is null then
    v_mismatches := v_mismatches || 'august:null_in_db';
  elsif v_monthly.august_preview_image_path <> v_snap_month then
    v_mismatches := v_mismatches || 'august:path_changed';
  end if;

  v_snap_month := p_preview_snapshot->'months'->>'september';
  if v_snap_month is null or v_snap_month = '' then
    return jsonb_build_object('ok', false, 'code', 'snapshot_incomplete', 'detail', 'september');
  end if;
  if v_monthly.september_preview_image_path is null then
    v_mismatches := v_mismatches || 'september:null_in_db';
  elsif v_monthly.september_preview_image_path <> v_snap_month then
    v_mismatches := v_mismatches || 'september:path_changed';
  end if;

  v_snap_month := p_preview_snapshot->'months'->>'october';
  if v_snap_month is null or v_snap_month = '' then
    return jsonb_build_object('ok', false, 'code', 'snapshot_incomplete', 'detail', 'october');
  end if;
  if v_monthly.october_preview_image_path is null then
    v_mismatches := v_mismatches || 'october:null_in_db';
  elsif v_monthly.october_preview_image_path <> v_snap_month then
    v_mismatches := v_mismatches || 'october:path_changed';
  end if;

  v_snap_month := p_preview_snapshot->'months'->>'november';
  if v_snap_month is null or v_snap_month = '' then
    return jsonb_build_object('ok', false, 'code', 'snapshot_incomplete', 'detail', 'november');
  end if;
  if v_monthly.november_preview_image_path is null then
    v_mismatches := v_mismatches || 'november:null_in_db';
  elsif v_monthly.november_preview_image_path <> v_snap_month then
    v_mismatches := v_mismatches || 'november:path_changed';
  end if;

  v_snap_month := p_preview_snapshot->'months'->>'december';
  if v_snap_month is null or v_snap_month = '' then
    return jsonb_build_object('ok', false, 'code', 'snapshot_incomplete', 'detail', 'december');
  end if;
  if v_monthly.december_preview_image_path is null then
    v_mismatches := v_mismatches || 'december:null_in_db';
  elsif v_monthly.december_preview_image_path <> v_snap_month then
    v_mismatches := v_mismatches || 'december:path_changed';
  end if;

  -- ================================================================
  -- STEP 5: Lock existing promotional rows and validate against snapshot.
  --
  -- FOR UPDATE inside the loop:
  --   • Locks each existing promotional row individually as it is fetched.
  --   • Blocks concurrent NULLing of preview_image_path on any locked row.
  --   • Concurrent DELETEs that completed before this loop are simply
  --     absent from the result set and are not locked. The count-mismatch
  --     check in Step 5b detects that case.
  --   • Concurrent INSERTs are blocked by the FOR UPDATE lock on the
  --     calendar_designs row acquired in Step 1 (the FK check acquires
  --     a KEY SHARE lock on the referenced row; KEY SHARE conflicts with
  --     FOR UPDATE, so the INSERT waits for this transaction to complete).
  --
  -- NOTE: SELECT ... FOR UPDATE cannot be combined with aggregate functions
  -- in PostgreSQL. The count is accumulated in the loop body instead.
  -- Lock order position: 3 of 3.
  -- ================================================================
  for v_promo_rec in
    select *
    from public.design_promotional_materials
    where design_id = p_design_id
    for update
  loop
    v_promo_total    := v_promo_total + 1;
    v_snap_promo_id  := v_promo_rec.id::text;
    v_snap_promo_path := p_preview_snapshot->'promotional'->>v_snap_promo_id;

    if v_snap_promo_path is null or v_snap_promo_path = '' then
      v_mismatches := v_mismatches ||
        ('promotional:' || v_snap_promo_id || ':missing_from_snapshot');
    elsif v_promo_rec.preview_image_path is null then
      v_mismatches := v_mismatches ||
        ('promotional:' || v_snap_promo_id || ':null_in_db');
    elsif v_promo_rec.preview_image_path <> v_snap_promo_path then
      v_mismatches := v_mismatches ||
        ('promotional:' || v_snap_promo_id || ':path_changed');
    end if;
  end loop;

  -- ================================================================
  -- STEP 5b: Detect snapshot entries for promotional materials that
  -- no longer exist in the DB.
  --
  -- If the snapshot has more entries than the locked rows, a material
  -- was deleted between the application's snapshot-building step and
  -- this RPC call. The counts must match exactly.
  --
  -- IMPLEMENTATION NOTE
  -- jsonb_object_length() does not exist in PostgreSQL.
  -- The correct approach is a subquery over pg_catalog.jsonb_object_keys(),
  -- which is a set-returning function available since PostgreSQL 9.4.
  -- Calling jsonb_object_keys() on a non-object value raises a runtime
  -- error, so the promotional value is type-checked with
  -- pg_catalog.jsonb_typeof() first.
  --
  -- pg_catalog.jsonb_typeof() return values for all possible inputs:
  --   SQL NULL                   → returns SQL NULL (IS NULL guard handles this)
  --   JSON null  (literal null)  → returns 'null'
  --   JSON object {}             → returns 'object'   ← the only valid case
  --   JSON array  []             → returns 'array'
  --   JSON string "..."          → returns 'string'
  --   JSON number                → returns 'number'
  --   JSON boolean               → returns 'boolean'
  --
  -- Any type other than 'object' means the snapshot is malformed.
  -- An empty object '{}' correctly returns 'object' and the subquery
  -- count returns 0, which matches v_promo_total = 0 for a design
  -- with no promotional materials.
  -- ================================================================
  v_promo_field := p_preview_snapshot->'promotional';

  if pg_catalog.jsonb_typeof(v_promo_field) is distinct from 'object' then
    -- NULL, JSON null, array, string, number, or boolean — all malformed.
    return jsonb_build_object(
      'ok',    false,
      'code',  'snapshot_incomplete',
      'detail','promotional field must be a JSON object'
    );
  end if;

  -- Count the keys in the validated object using the set-returning
  -- built-in. The subquery is safe because the type guard above
  -- ensures the value is a JSON object before this executes.
  select pg_catalog.count(*)
  into   v_snap_promo_count
  from   pg_catalog.jsonb_object_keys(v_promo_field);

  if v_snap_promo_count <> v_promo_total then
    v_mismatches := v_mismatches || (
      'promotional:count_mismatch:snapshot=' || v_snap_promo_count::text ||
      ':db=' || v_promo_total::text
    );
  end if;

  -- ================================================================
  -- STEP 6: Reject if any mismatch or missing path was found.
  --
  -- The application must re-read all preview paths from the DB,
  -- re-validate each Storage object, rebuild the snapshot, and
  -- retry the RPC.
  -- ================================================================
  if array_length(v_mismatches, 1) > 0 then
    return jsonb_build_object(
      'ok',         false,
      'code',       'snapshot_mismatch',
      'mismatches', to_jsonb(v_mismatches)
    );
  end if;

  -- ================================================================
  -- STEP 7: Atomic status update.
  --
  -- All DB validations passed. The status change is part of the same
  -- transaction as the row locks above, so no concurrent modification
  -- of the validated columns can occur between this point and commit.
  --
  -- Storage objects are NOT part of this transaction. The residual risk
  -- that a Storage object is deleted after snapshot validation but before
  -- this UPDATE commits is documented and accepted (see migration notes).
  -- ================================================================
  update public.calendar_designs
  set status = 'published'
  where id = p_design_id
    and status <> 'published';   -- idempotency guard

  return jsonb_build_object('ok', true);

end;
$$;

-- ================================================================
-- PRIVILEGES
-- ================================================================

-- Remove the default PUBLIC grant that Postgres adds automatically
-- to any newly created function.
revoke all on function public.publish_design_with_previews(uuid, jsonb)
  from public;

-- Explicitly deny anon (belt-and-suspenders; already covered by the
-- PUBLIC revocation above, but documents intent unambiguously).
revoke all on function public.publish_design_with_previews(uuid, jsonb)
  from anon;

-- Explicitly clear any residual authenticated grant before the
-- targeted grant below, ensuring no stale privilege survives a
-- CREATE OR REPLACE.
revoke all on function public.publish_design_with_previews(uuid, jsonb)
  from authenticated;

-- Grant EXECUTE only to authenticated. The admin membership check
-- inside the function body is the actual enforcement boundary.
-- anon users cannot call this function; non-admin authenticated
-- users are rejected at the first statement of the function body.
grant execute on function public.publish_design_with_previews(uuid, jsonb)
  to authenticated;

commit;

-- ================================================================
-- ROLLBACK INSTRUCTIONS
-- ================================================================
-- To remove this function, run in the Supabase SQL Editor:
--
--   drop function if exists
--     public.publish_design_with_previews(uuid, jsonb);
--
-- This has no effect on any table, column, row, or Storage object.
-- The existing updateAdminDesign() path in admin-repository.ts
-- continues to work for status changes after the function is dropped
-- (Stage 3 application code is what routes publish requests to this
-- RPC; dropping the function before Stage 3 is deployed is safe).
