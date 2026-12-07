import "server-only";

import { NextResponse } from "next/server";
import { adminApiError, requireAdminApiClient } from "@/lib/supabase/admin-api";
import {
  listAdminDesigns,
  listAdminPromotionalMaterials,
  removeUnreferencedPreviewUpload,
  updateAdminCoverPreviewPath,
  updateAdminJanuaryPreviewPath,
  updateAdminMonthPreviewPath,
  updateAdminPromotionalMaterialPreviewPath,
  ADMIN_DESIGN_PAGE_SIZE_MAX,
} from "@/lib/supabase/admin-repository";
import { generateAndUploadPreview } from "@/lib/supabase/preview-storage";
import { validateStoredCalendarImage } from "@/lib/supabase/storage-image-validation";
import { ADDITIONAL_CALENDAR_MONTHS } from "@/lib/calendar-months";
import { isDesignUuid } from "@/lib/supabase/admin-validation";
import { backfillDesign, type BackfillSummary } from "@/lib/preview-backfill";

const BUCKET = "abumma-calendar-assets";

/** Maximum items processed per request. Prevents timeouts for large catalogs. */
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 20;

/**
 * POST /api/admin/backfill-previews
 *
 * Generates watermark previews for existing assets that have an original path
 * but no preview path. Processes cover, 12 monthly images, and promotional
 * materials across ALL designs (draft, published, hidden).
 *
 * Request body (all optional):
 *   {
 *     "dryRun": true,   // classify items without generating; default false
 *     "force": true,    // regenerate existing previews; default false
 *     "staleOnly": true, // with force: skip previews already ending in ".webp"; default false
 *     "limit": 20       // max items to actively process; default 20, max 20
 *   }
 *
 * To resume after a partial run, call the endpoint again. Already-previewed
 * items are skipped automatically; only remaining items are processed.
 * With force: true, existing previews are regenerated: the new WebP preview
 * is uploaded and verified before the database is updated, and the old
 * preview is deleted only after the new path is referenced.
 *
 * Staged migration (recommended for platforms with short function timeouts):
 * call repeatedly with { force: true, staleOnly: true, limit: 1 }. Each
 * request processes exactly the first slot whose preview is missing or not
 * yet WebP, so no already-migrated slot is ever repeated.
 *
 * Rules:
 *   - Admin authentication required.
 *   - Original paths are never modified.
 *   - Design status is never changed.
 *   - Existing preview paths are never overwritten.
 *   - Preview path is written to DB only after Storage upload and verification.
 *   - If DB write fails, the orphaned preview upload is cleaned up.
 *   - dryRun: true performs no uploads, DB writes, or deletions.
 *   - Storage paths are not included in error messages returned to the client.
 */
export async function POST(request: Request) {
  const authorization = await requireAdminApiClient();
  if (authorization.response) return authorization.response;

  // ── Parse and validate request body ───────────────────────────────────────
  const body: unknown = await request.json().catch(() => null);
  const isBodyObject = body !== null && typeof body === "object" && !Array.isArray(body);

  const dryRun = isBodyObject && "dryRun" in (body as object)
    ? (body as Record<string, unknown>).dryRun === true
    : false;

  const force = isBodyObject && "force" in (body as object)
    ? (body as Record<string, unknown>).force === true
    : false;

  const staleOnly = isBodyObject && "staleOnly" in (body as object)
    ? (body as Record<string, unknown>).staleOnly === true
    : false;

  let limit = DEFAULT_LIMIT;
  if (isBodyObject && "limit" in (body as object)) {
    const rawLimit = (body as Record<string, unknown>).limit;
    if (typeof rawLimit !== "number" || !Number.isInteger(rawLimit) || rawLimit < 1) {
      return NextResponse.json(
        { error: "Parameter 'limit' harus bilangan bulat positif." },
        { status: 400 },
      );
    }
    limit = Math.min(rawLimit, MAX_LIMIT);
  }

  // ── Optional designId filter ───────────────────────────────────────────────
  // When provided, only the design with this exact ID is processed.
  // All other designs are skipped before any DB query is made for them.
  // When absent, all designs are processed (existing behaviour unchanged).
  let designIdFilter: string | null = null;
  if (isBodyObject && "designId" in (body as object)) {
    const raw = (body as Record<string, unknown>).designId;
    if (typeof raw !== "string") {
      return NextResponse.json(
        { error: "Parameter 'designId' harus berupa string UUID yang valid." },
        { status: 400 },
      );
    }
    if (!isDesignUuid(raw)) {
      return NextResponse.json(
        { error: "Parameter 'designId' harus berupa UUID desain yang valid." },
        { status: 400 },
      );
    }
    designIdFilter = raw;
  }

  // ── Build summary ──────────────────────────────────────────────────────────
  const storage = authorization.client.storage.from(BUCKET);
  const summary: BackfillSummary = {
    designs: [],
    totalSucceeded: 0,
    totalSkipped: 0,
    totalFailed: 0,
    totalNotReached: 0,
  };

  try {
    // Load all designs via admin client (bypasses RLS — returns draft/hidden too)
    let offset = 0;
    const allDesigns = [];
    while (true) {
      const { designs, total } = await listAdminDesigns(
        authorization.client,
        offset,
        ADMIN_DESIGN_PAGE_SIZE_MAX,
      );
      allDesigns.push(...designs);
      offset += designs.length;
      if (offset >= total) break;
    }

    let processedSoFar = 0;

    for (const design of allDesigns) {
      // Apply designId filter: skip this design entirely (no slot building,
      // no additional DB queries) if it is not the requested target.
      if (designIdFilter !== null && design.id !== designIdFilter) {
        continue;
      }

      const slots: Parameters<typeof backfillDesign>[0]["slots"] = [];

      // ── Cover ──────────────────────────────────────────────────────────────
      slots.push({
        slot: "cover",
        originalPath: design.cover_image_path ?? null,
        previewPath: design.cover_preview_path ?? null,
        dryRun,
        generateUpload: (origPath) => generateAndUploadPreview(storage, origPath),
        verifyPreview: async (prevPath) => validateStoredCalendarImage(storage, prevPath),
        savePreviewPath: (prevPath) =>
          updateAdminCoverPreviewPath(authorization.client, design.id, prevPath),
        cleanupOrphan: (prevPath) =>
          removeUnreferencedPreviewUpload(authorization.client, prevPath).then(() => {}),
      });

      // ── Monthly images ─────────────────────────────────────────────────────
      const { data: monthRow } = await authorization.client
        .from("design_month_images")
        .select(
          "january_image_path, january_preview_image_path, " +
          "february_image_path, february_preview_image_path, " +
          "march_image_path, march_preview_image_path, " +
          "april_image_path, april_preview_image_path, " +
          "may_image_path, may_preview_image_path, " +
          "june_image_path, june_preview_image_path, " +
          "july_image_path, july_preview_image_path, " +
          "august_image_path, august_preview_image_path, " +
          "september_image_path, september_preview_image_path, " +
          "october_image_path, october_preview_image_path, " +
          "november_image_path, november_preview_image_path, " +
          "december_image_path, december_preview_image_path",
        )
        .eq("design_id", design.id)
        .maybeSingle();

      if (monthRow) {
        const row = monthRow as unknown as Record<string, string | null>;

        // January
        slots.push({
          slot: "january",
          originalPath: row.january_image_path ?? null,
          previewPath: row.january_preview_image_path ?? null,
          dryRun,
          generateUpload: (op) => generateAndUploadPreview(storage, op),
          verifyPreview: async (pp) => validateStoredCalendarImage(storage, pp),
          savePreviewPath: (pp) =>
            updateAdminJanuaryPreviewPath(authorization.client, design.id, pp),
          cleanupOrphan: (pp) =>
            removeUnreferencedPreviewUpload(authorization.client, pp).then(() => {}),
        });

        // February–December
        for (const { key: month } of ADDITIONAL_CALENDAR_MONTHS) {
          slots.push({
            slot: month,
            originalPath: row[`${month}_image_path`] ?? null,
            previewPath: row[`${month}_preview_image_path`] ?? null,
            dryRun,
            generateUpload: (op) => generateAndUploadPreview(storage, op),
            verifyPreview: async (pp) => validateStoredCalendarImage(storage, pp),
            savePreviewPath: (pp) =>
              updateAdminMonthPreviewPath(authorization.client, design.id, month, pp),
            cleanupOrphan: (pp) =>
              removeUnreferencedPreviewUpload(authorization.client, pp).then(() => {}),
          });
        }
      }

      // ── Promotional materials ──────────────────────────────────────────────
      const materials = await listAdminPromotionalMaterials(authorization.client, design.id);
      for (const material of materials) {
        slots.push({
          slot: `promotional:${material.id}`,
          originalPath: material.image_path,
          previewPath: material.preview_image_path,
          dryRun,
          generateUpload: (op) => generateAndUploadPreview(storage, op),
          verifyPreview: async (pp) => validateStoredCalendarImage(storage, pp),
          savePreviewPath: (pp) =>
            updateAdminPromotionalMaterialPreviewPath(
              authorization.client,
              design.id,
              material.id,
              pp,
            ),
          cleanupOrphan: (pp) =>
            removeUnreferencedPreviewUpload(authorization.client, pp).then(() => {}),
        });
      }

      const { result, processedAfter } = await backfillDesign({
        designId: design.id,
        designCode: design.design_code,
        limit,
        processedSoFar,
        force,
        staleOnly,
        slots,
      });

      processedSoFar = processedAfter;
      summary.designs.push(result);
      summary.totalSucceeded   += result.succeeded;
      summary.totalSkipped     += result.skipped;
      summary.totalFailed      += result.failed;
      summary.totalNotReached  += result.notReached;
    }
  } catch (error) {
    return adminApiError(error);
  }

  return NextResponse.json(
    { dryRun, force, staleOnly, limit, designIdFilter, ...summary },
    { headers: { "Cache-Control": "no-store" } },
  );
}
