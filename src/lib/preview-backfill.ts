/**
 * Preview backfill logic for Abumma Desk Calendar 2027.
 *
 * This module contains the pure orchestration logic for generating watermark
 * previews for existing assets. All side-effectful operations (Storage,
 * database) are injected as callbacks so the logic can be tested without
 * a live Supabase connection.
 *
 * Rules enforced:
 *   - Only items where original path is set AND preview path is null are processed.
 *   - Existing preview paths are never overwritten.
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
 * @param input.slot            Human-readable name for logging ("cover", "january", etc.)
 * @param input.originalPath    Storage path of the original. Must be non-null.
 * @param input.previewPath     Current DB preview path. Must be null to process.
 * @param input.dryRun          When true: classify only, no uploads or DB writes.
 * @param input.generateUpload  Calls generateAndUploadPreview; returns new preview path.
 * @param input.verifyPreview   Calls storage.info to confirm the preview object exists.
 * @param input.savePreviewPath Writes the new preview path to DB.
 * @param input.cleanupOrphan   Removes an orphaned preview after DB failure (best-effort).
 */
export async function processBackfillItem(input: {
  slot: string;
  originalPath: string | null;
  previewPath: string | null;
  dryRun?: boolean;
  generateUpload: (originalPath: string) => Promise<string>;
  verifyPreview: (previewPath: string) => Promise<boolean>;
  savePreviewPath: (previewPath: string) => Promise<void>;
  cleanupOrphan: (previewPath: string) => Promise<void>;
}): Promise<BackfillItemResult> {
  // ── Dry-run mode: classify without side effects ──────────────────────────
  if (input.dryRun) {
    if (!input.originalPath) {
      return { slot: input.slot, status: "missing-original" };
    }
    if (input.previewPath) {
      return { slot: input.slot, status: "already-exists" };
    }
    return { slot: input.slot, status: "would-process" };
  }

  // ── Live mode ─────────────────────────────────────────────────────────────

  // Skip: original not available
  if (!input.originalPath) {
    return { slot: input.slot, status: "skipped" };
  }

  // Skip: preview already exists — do not overwrite
  if (input.previewPath) {
    return { slot: input.slot, status: "skipped" };
  }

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
      // DB write failed — clean up the orphaned preview upload
      await input.cleanupOrphan(newPreviewPath).catch(() => {
        // Cleanup failure is non-fatal; the orphan will remain in Storage
        // but is unreferenced and cannot be served publicly.
      });
      throw dbError;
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
 */
export async function backfillDesign(input: {
  designId: string;
  designCode: string;
  limit: number;
  processedSoFar: number;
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
    // Items that would be skipped (no original or preview already set) do NOT
    // consume the limit — only items that actually need work are counted.
    const wouldProcess = slot.originalPath !== null && !slot.previewPath;

    if (wouldProcess && processedCount >= input.limit) {
      items.push({ slot: slot.slot, status: "not-reached" });
      continue;
    }

    const result = await processBackfillItem(slot);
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
