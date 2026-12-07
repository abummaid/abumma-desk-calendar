export type ReplaceResult =
  | { status: "database-failed"; newFileCleanup: "removed" | "retained" }
  | { status: "replaced"; oldFile: "removed" | "still-referenced" | "reference-unknown" | "remove-failed" };

/**
 * Coordinates non-transactional Storage/DB replacement. The database row is
 * updated first; an old object is only considered for removal afterward.
 */
export async function finalizePromotionalReplace(input: {
  updateRow: () => Promise<void>;
  cleanupNewFile: () => Promise<boolean>;
  isOldPathReferenced: () => Promise<boolean | null>;
  removeOldFile: () => Promise<boolean>;
}): Promise<ReplaceResult> {
  try {
    await input.updateRow();
  } catch {
    let removed = false;
    try {
      removed = await input.cleanupNewFile();
    } catch {
      removed = false;
    }
    return { status: "database-failed", newFileCleanup: removed ? "removed" : "retained" };
  }

  let referenced: boolean | null;
  try {
    referenced = await input.isOldPathReferenced();
  } catch {
    referenced = null;
  }
  if (referenced === true) return { status: "replaced", oldFile: "still-referenced" };
  if (referenced === null) return { status: "replaced", oldFile: "reference-unknown" };

  try {
    return { status: "replaced", oldFile: (await input.removeOldFile()) ? "removed" : "remove-failed" };
  } catch {
    return { status: "replaced", oldFile: "remove-failed" };
  }
}

export type DeleteResult =
  | { status: "database-failed" }
  | { status: "deleted"; storage: "removed" | "still-referenced" | "reference-unknown" | "remove-failed" };

/** Delete the DB row first, then remove its object only after a clear reference check. */
export async function deletePromotionalMaterialSafely(input: {
  deleteRow: () => Promise<void>;
  isPathReferenced: () => Promise<boolean | null>;
  removeFile: () => Promise<boolean>;
}): Promise<DeleteResult> {
  try {
    await input.deleteRow();
  } catch {
    return { status: "database-failed" };
  }

  let referenced: boolean | null;
  try {
    referenced = await input.isPathReferenced();
  } catch {
    referenced = null;
  }
  if (referenced === true) return { status: "deleted", storage: "still-referenced" };
  if (referenced === null) return { status: "deleted", storage: "reference-unknown" };

  try {
    return { status: "deleted", storage: (await input.removeFile()) ? "removed" : "remove-failed" };
  } catch {
    return { status: "deleted", storage: "remove-failed" };
  }
}

export type PromotionalDeletePhase = "deleting-data" | "data-deleted-checking-file" | "cleaning-file";
export type PromotionalDeleteOperationResult = {
  status: "database-not-deleted" | "database-outcome-unknown" | "reference-check-unknown" | "still-referenced" | "complete" | "storage-remove-failed" | "storage-remove-unknown";
  rowDeleted: boolean | "unknown";
  referenceCheck: "not-run" | "unreferenced" | "referenced" | "unknown";
  storageRemoval: "not-attempted" | "removed" | "failed" | "unknown";
  requiresInvestigation: boolean;
};

export function promotionalDeleteResultMessage(result: PromotionalDeleteOperationResult): string {
  switch (result.status) {
    case "database-not-deleted": return "Data belum dihapus. Muat ulang status sebelum mencoba lagi.";
    case "database-outcome-unknown": return "Status penghapusan belum dapat dipastikan. Silakan periksa status.";
    case "reference-check-unknown": return "Data terhapus, tetapi pemeriksaan file tidak pasti. File dipertahankan untuk investigasi.";
    case "still-referenced": return "Data terhapus. File tetap disimpan karena masih digunakan oleh data lain.";
    case "complete": return "Selesai. Data dan file berhasil dihapus.";
    case "storage-remove-failed": return "Data terhapus, tetapi file Storage gagal dibersihkan dan perlu investigasi.";
    case "storage-remove-unknown": return "Data terhapus, tetapi hasil pembersihan file belum dapat dipastikan dan perlu investigasi.";
  }
}

export async function waitForCompletionOrDeadline<T>(
  operation: Promise<T>,
  timeoutMs: number,
): Promise<{ timedOut: true } | { timedOut: false; value: T }> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<{ timedOut: true }>((resolve) => {
    timeoutId = setTimeout(() => resolve({ timedOut: true }), timeoutMs);
  });
  try {
    return await Promise.race([
      operation.then((value) => ({ timedOut: false as const, value })),
      deadline,
    ]);
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

export function reconcileDeleteObservation(input: {
  rowPresent: boolean;
  requestStillActive: boolean;
}): {
  releaseLock: boolean;
  rowStatus: "present" | "deleted" | "pending";
  cleanupStatus: "unknown" | "not-applicable";
} {
  if (input.requestStillActive) {
    return { releaseLock: false, rowStatus: "pending", cleanupStatus: "unknown" };
  }
  if (input.rowPresent) {
    // A read that still sees the row cannot prove that a timed-out DELETE
    // request has stopped before it commits. Keep the destructive lock.
    return { releaseLock: false, rowStatus: "present", cleanupStatus: "unknown" };
  }
  return { releaseLock: true, rowStatus: "deleted", cleanupStatus: "unknown" };
}

export function acquirePromotionalDeleteLock(locks: Set<string>, materialId: string): boolean {
  if (locks.has(materialId)) return false;
  locks.add(materialId);
  return true;
}

export async function deletePromotionalMaterialWithProgress(input: {
  deleteRow: () => Promise<void>;
  checkReferences: () => Promise<boolean | null>;
  removeAfterReferenceCheck: () => Promise<boolean | null>;
  isDefiniteDeleteRejection?: (error: unknown) => boolean;
  deleteTimeoutMs: number;
  referenceTimeoutMs: number;
  storageTimeoutMs: number;
  onPhase?: (phase: PromotionalDeletePhase) => void;
}): Promise<PromotionalDeleteOperationResult> {
  input.onPhase?.("deleting-data");
  let deleteResult: Awaited<ReturnType<typeof waitForCompletionOrDeadline<void>>>;
  try {
    deleteResult = await waitForCompletionOrDeadline(Promise.resolve().then(input.deleteRow), input.deleteTimeoutMs);
  } catch (error) {
    if (input.isDefiniteDeleteRejection?.(error)) {
      return { status: "database-not-deleted", rowDeleted: false, referenceCheck: "not-run", storageRemoval: "not-attempted", requiresInvestigation: false };
    }
    return { status: "database-outcome-unknown", rowDeleted: "unknown", referenceCheck: "not-run", storageRemoval: "not-attempted", requiresInvestigation: true };
  }
  if (deleteResult.timedOut) {
    return { status: "database-outcome-unknown", rowDeleted: "unknown", referenceCheck: "not-run", storageRemoval: "not-attempted", requiresInvestigation: true };
  }

  input.onPhase?.("data-deleted-checking-file");
  let referenceResult: Awaited<ReturnType<typeof waitForCompletionOrDeadline<boolean | null>>>;
  try {
    referenceResult = await waitForCompletionOrDeadline(Promise.resolve().then(input.checkReferences), input.referenceTimeoutMs);
  } catch {
    referenceResult = { timedOut: false, value: null };
  }
  if (referenceResult.timedOut || referenceResult.value !== false) {
    const referenced = !referenceResult.timedOut && referenceResult.value === true;
    return {
      status: referenced ? "still-referenced" : "reference-check-unknown",
      rowDeleted: true,
      referenceCheck: referenced ? "referenced" : "unknown",
      storageRemoval: "not-attempted",
      requiresInvestigation: !referenced,
    };
  }

  input.onPhase?.("cleaning-file");
  let storageResult: Awaited<ReturnType<typeof waitForCompletionOrDeadline<boolean | null>>>;
  try {
    storageResult = await waitForCompletionOrDeadline(Promise.resolve().then(input.removeAfterReferenceCheck), input.storageTimeoutMs);
  } catch {
    storageResult = { timedOut: false, value: null };
  }
  if (storageResult.timedOut || storageResult.value === null) {
    return { status: "storage-remove-unknown", rowDeleted: true, referenceCheck: "unreferenced", storageRemoval: "unknown", requiresInvestigation: true };
  }
  if (!storageResult.value) {
    return { status: "storage-remove-failed", rowDeleted: true, referenceCheck: "unreferenced", storageRemoval: "failed", requiresInvestigation: true };
  }
  return { status: "complete", rowDeleted: true, referenceCheck: "unreferenced", storageRemoval: "removed", requiresInvestigation: false };
}

export type PreviewCleanupResult =
  | { status: "skipped"; reason: "no-preview-path" | "row-not-confirmed-deleted" }
  | { status: "not-removed"; reason: "still-referenced" | "reference-check-failed" }
  | { status: "removed" }
  | { status: "remove-failed" };

/**
 * Best-effort cleanup of a promotional material's preview Storage object
 * after the database row has been deleted.
 *
 * Rules enforced:
 *   - Cleanup only runs when rowDeleted is explicitly true (not "unknown").
 *   - previewPath must be a non-empty string; otherwise skipped.
 *   - isPreviewReferenced is called before any removal attempt (fail-closed).
 *   - If the reference check returns true or null, the object is never deleted.
 *   - If removePreview throws or returns false, the error is surfaced via the
 *     result type, NOT as an exception — the caller's DB delete outcome is
 *     unaffected.
 *
 * The injected callbacks allow full unit testing without Supabase.
 */
export async function cleanupPreviewAfterDelete(input: {
  rowDeleted: boolean | "unknown";
  previewPath: string | null;
  isPreviewReferenced: () => Promise<boolean | null>;
  removePreview: () => Promise<boolean>;
}): Promise<PreviewCleanupResult> {
  if (input.rowDeleted !== true) {
    return { status: "skipped", reason: "row-not-confirmed-deleted" };
  }
  if (!input.previewPath) {
    return { status: "skipped", reason: "no-preview-path" };
  }

  let referenced: boolean | null;
  try {
    referenced = await input.isPreviewReferenced();
  } catch {
    referenced = null;
  }

  if (referenced === true) {
    return { status: "not-removed", reason: "still-referenced" };
  }
  if (referenced !== false) {
    // null or any unexpected value → fail-closed, do not delete
    return { status: "not-removed", reason: "reference-check-failed" };
  }

  try {
    return (await input.removePreview()) ? { status: "removed" } : { status: "remove-failed" };
  } catch {
    return { status: "remove-failed" };
  }
}
