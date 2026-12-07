/**
 * Preview backfill logic for Abumma Desk Calendar 2027.
 *
 * This module contains the pure orchestration logic for generating watermark
 * previews for existing assets. All side-effectful operations (Storage,
 * database) are injected as callbacks so the logic can be tested without
 * a live Supabase connection.
 *
 * Rules enforced:
 *   - Normal mode (force unset): only items whose original path is set AND
 *     whose preview path is null are processed. Existing previews are never
 *     overwritten.
 *   - Force mode: existing previews are regenerated. The new preview is
 *     uploaded and verified first; the old preview is deleted only after the
 *     database references the new path. On any failure the old preview stays.
 *   - Force + staleOnly mode: only previews that are missing or not yet
 *     WebP (path does not end in ".webp") are regenerated; already-optimized
 *     WebP previews are skipped. Enables staged limit:1 migration runs.
 *   - Original paths and original Storage objects are never modified.
 *   - Design status (published/draft/hidden) is never changed.
 *   - Database is updated only after Storage upload succeeds and is verified.
 *   - If database update fails, the new preview upload is cleaned up.
 *   - Cleanup failures are logged but do not alter the item's reported outcome.
 *   - Generator failures are reported per-item without stopping the batch.
 *   - Items beyond the per-request limit are reported as "not-reached" so the
 *     caller can resume in a subsequent request.
 *   - In dry-run mode no uploads, DB writes, or deletions are performed; each
 *     item is classified as "would-process", "already-exists", or
 *     "missing-original" to show what a real run would do.
 */

/** Status for a live (non-dry-run) backfill item. */
export type BackfillItemStatus =
  | "success"       // preview generated and saved
  | "skipped"       // original null or preview already set
  | "failed"        // generation, upload, or db write failed
  | "not-reached";  // item was not processed because the per-request limit was reached

/** Status for a dry-run backfill item. */
export type DryRunItemStatus =
  | "would-process"    // has original, no preview — would generate
  | "already-exists"   // preview already set — would skip
  | "missing-original" // no original path — would skip
  | "not-reached";     // beyond the limit

export type BackfillItemResult = {
  slot: string;             // e.g. "cover", "january", "promotional:uuid"
  status: BackfillItemStatus | DryRunItemStatus;
  errorMessage?: string;    // present only on failed
};

export type BackfillDesignResult = {
  designId: string;
  designCode: string;
  items: BackfillItemResult[];
  succeeded: number;
  skipped: number;
  failed: number;
  notReached: number;
};

export type BackfillSummary = {
  designs: BackfillDesignResult[];
  totalSucceeded: number;
  totalSkipped: number;
  totalFailed: number;
  totalNotReached: number;
};

/**
 * Process one backfill item: generate preview, upload, verify, and persist.
 *
 * In dry-run mode all callbacks are ignored; the function classifies the item
 * and returns immediately without any side effects.
 *
 * In live mode:
 *   - Without `force`: items whose preview path is already set are skipped
 *     (existing previews are never overwritten).
 *   - With `force`: an existing preview is REGENERATED. The new preview is
 *     uploaded and verified FIRST; only after the database successfully
 *     references the new path is the old preview deleted (via the injected
 *     reference-checked cleanup callback). If generation, verification, or
 *     the database write fails, the old preview remains in place and the
 *     item is reported as failed — the design never loses its preview.
 *   - With `force` AND `staleOnly`: regeneration is limited to previews
 *     that are still in a legacy format (path not ending in ".webp") or
 *     missing. Previews that are already optimized WebP are skipped. This
 *     enables staged, one-item-per-request migration runs with limit: 1 —
 *     each request processes the first slot whose preview is not yet WebP
 *     and never repeats an already-migrated slot.
 *
 * @param input.slot            Human-readable name for logging ("cover", "january", etc.)
 * @param input.originalPath    Storage path of the original. Must be non-null.
 * @param input.previewPath     Current DB preview path. Null to process; non-null requires force.
 * @param input.dryRun          When true: classify only, no uploads or DB writes.
 * @param input.force           When true: regenerate even if a preview already exists.
 * @param input.staleOnly       When true (with force): skip previews already ending in ".webp".
 * @param input.generateUpload  Calls generateAndUploadPreview; returns new preview path.
 * @param input.verifyPreview   Calls storage.info to confirm the preview object exists.
 * @param input.savePreviewPath Writes the new preview path to DB.
 * @param input.cleanupOrphan   Removes an orphaned/unreferenced preview (best-effort).
 */
export async function processBackfillItem(input: {
  slot: string;
  originalPath: string | null;
  previewPath: string | null;
  dryRun?: boolean;
  force?: boolean;
  staleOnly?: boolean;
  generateUpload: (originalPath: string) => Promise<string>;
  verifyPreview: (previewPath: string) => Promise<boolean>;
  savePreviewPath: (previewPath: string) => Promise<void>;
  cleanupOrphan: (previewPath: string) => Promise<void>;
}): Promise<BackfillItemResult> {
  // ── Dry-run mode: classify without side effects ──────────────────────────
  // Eligibility mirrors the live mode exactly: an existing preview blocks
  // processing unless force is set, and — under force + staleOnly — only
  // non-WebP previews remain eligible for regeneration.
  if (input.dryRun) {
    if (!input.originalPath) {
      return { slot: input.slot, status: "missing-original" };
    }
    if (input.previewPath && (!input.force || (input.staleOnly === true && input.previewPath.endsWith(".webp")))) {
      return { slot: input.slot, status: "already-exists" };
    }
    return { slot: input.slot, status: "would-process" };
  }

  // ── Live mode ─────────────────────────────────────────────────────────────

  // Skip: original not available
  if (!input.originalPath) {
    return { slot: input.slot, status: "skipped" };
  }

  // Skip: preview already exists and either force is not requested, or
  // (force + staleOnly) the preview is already an optimized WebP.
  if (input.previewPath && (!input.force || (input.staleOnly === true && input.previewPath.endsWith(".webp")))) {
    return { slot: input.slot, status: "skipped" };
  }

  // In force mode this is the OLD preview, replaced only after the new one is
  // uploaded, verified, and referenced by the database.
  const oldPreviewPath = input.previewPath ?? null;

  let newPreviewPath: string | null = null;

  try {
    // Generate and upload the watermarked preview
    newPreviewPath = await input.generateUpload(input.originalPath);

    // Verify the uploaded object exists in Storage before writing DB
    const verified = await input.verifyPreview(newPreviewPath);
    if (!verified) {
      // Verification failed — preview may be orphaned in Storage; clean it up
      await input.cleanupOrphan(newPreviewPath).catch(() => {});
      throw new Error(
        `Preview was uploaded to "${newPreviewPath}" but could not be verified in Storage.`,
      );
    }

    // Persist the preview path to DB
    try {
      await input.savePreviewPath(newPreviewPath);
    } catch (dbError) {
      // DB write failed — clean up the orphaned preview upload. The OLD
      // preview (if any) remains referenced by the database and is NOT touched.
      await input.cleanupOrphan(newPreviewPath).catch(() => {
        // Cleanup failure is non-fatal; the orphan will remain in Storage
        // but is unreferenced and cannot be served publicly.
      });
      throw dbError;
    }

    // Database now references the new preview. The old preview (force mode)
    // is unreferenced — remove it with the reference-checked cleanup callback.
    // Cleanup failure is non-fatal and reported only in logs; the old object
    // stays in Storage as an unreferenced orphan that cannot be served.
    if (oldPreviewPath && oldPreviewPath !== newPreviewPath) {
      await input.cleanupOrphan(oldPreviewPath).catch(() => {});
    }

    return { slot: input.slot, status: "success" };
  } catch (err) {
    return {
      slot: input.slot,
      status: "failed",
      errorMessage: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Run backfill for a single design. Processes cover, all 12 monthly slots,
 * and all promotional materials sequentially.
 *
 * Items are counted against the shared `processedSoFar` counter. Any item
 * that would exceed `limit` is marked "not-reached" without processing.
 * The updated count is returned so the caller can thread it across designs.
 *
 * @param input.designId         UUID of the design.
 * @param input.designCode       Design code for reporting.
 * @param input.slots            All slots to process for this design.
 * @param input.limit            Maximum number of items to actively process.
 * @param input.processedSoFar   Items already processed before this design.
 * @param input.force            When true, regenerate existing previews too.
 * @param input.staleOnly        When true (with force): skip previews already ending in ".webp".
 */
export async function backfillDesign(input: {
  designId: string;
  designCode: string;
  limit: number;
  processedSoFar: number;
  force?: boolean;
  staleOnly?: boolean;
  slots: Array<{
    slot: string;
    originalPath: string | null;
    previewPath: string | null;
    dryRun?: boolean;
    generateUpload: (originalPath: string) => Promise<string>;
    verifyPreview: (previewPath: string) => Promise<boolean>;
    savePreviewPath: (previewPath: string) => Promise<void>;
    cleanupOrphan: (previewPath: string) => Promise<void>;
  }>;
}): Promise<{ result: BackfillDesignResult; processedAfter: number }> {
  const items: BackfillItemResult[] = [];
  let processedCount = input.processedSoFar;

  for (const slot of input.slots) {
    // Items that would be skipped (no original, an existing preview without
    // force, or — under force + staleOnly — an already-optimized WebP preview)
    // do NOT consume the limit; only items that actually need work are counted.
    // In force mode an existing non-WebP preview still needs work; in
    // force + staleOnly mode a WebP preview does not.
    const hasBlockingPreview = Boolean(
      slot.previewPath
      && (!input.force || (input.staleOnly === true && slot.previewPath.endsWith(".webp"))),
    );
    const wouldProcess = slot.originalPath !== null && !hasBlockingPreview;

    if (wouldProcess && processedCount >= input.limit) {
      items.push({ slot: slot.slot, status: "not-reached" });
      continue;
    }

    const result = await processBackfillItem({ ...slot, force: input.force, staleOnly: input.staleOnly });
    items.push(result);

    if (result.status === "success" || result.status === "failed" || result.status === "would-process") {
      processedCount += 1;
    }
  }

  const succeeded  = items.filter((i) => i.status === "success").length;
  const skipped    = items.filter((i) => i.status === "skipped" || i.status === "already-exists" || i.status === "missing-original").length;
  const failed     = items.filter((i) => i.status === "failed").length;
  const notReached = items.filter((i) => i.status === "not-reached").length;

  return {
    result: { designId: input.designId, designCode: input.designCode, items, succeeded, skipped, failed, notReached },
    processedAfter: processedCount,
  };
}
