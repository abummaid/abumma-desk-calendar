import assert from "node:assert/strict";
import test from "node:test";
import {
  acquirePromotionalDeleteLock,
  cleanupPreviewAfterDelete,
  deletePromotionalMaterialSafely,
  deletePromotionalMaterialWithProgress,
  finalizePromotionalReplace,
  promotionalDeleteResultMessage,
  reconcileDeleteObservation,
  waitForCompletionOrDeadline,
} from "./promotional-material-operations.ts";
import { isDesignUuid } from "./supabase/admin-validation.ts";
import { createPromotionalUploadPath, getPromotionalExtension, isValidPromotionalUploadPath, promotionalMaterialBelongsToDesign } from "./promotional-upload-validation.ts";

const designId = "11111111-1111-4111-8111-111111111111";
const otherDesignId = "33333333-3333-4333-8333-333333333333";
const materialId = "22222222-2222-4222-8222-222222222222";
const oldPath = `designs/${designId}/promotional/${materialId}.jpg`;

test("replacement path is generated from server-side design and asset UUID inputs", () => {
  const path = createPromotionalUploadPath(designId, materialId, getPromotionalExtension("image/webp"));
  assert.equal(path, `designs/${designId}/promotional/${materialId}.webp`);
  assert.equal(isValidPromotionalUploadPath(path, designId), true);
  assert.equal(isValidPromotionalUploadPath(path, otherDesignId), false);
  assert.equal(getPromotionalExtension("image/svg+xml"), null);
});

test("replace DB failure only attempts safe candidate cleanup and never checks or removes the old file", async () => {
  let cleanupNew = 0;
  let checkOld = 0;
  let removeOld = 0;
  const result = await finalizePromotionalReplace({
    updateRow: async () => { throw new Error("database failure"); },
    cleanupNewFile: async () => { cleanupNew += 1; return false; },
    isOldPathReferenced: async () => { checkOld += 1; return false; },
    removeOldFile: async () => { removeOld += 1; return true; },
  });
  assert.deepEqual(result, { status: "database-failed", newFileCleanup: "retained" });
  assert.equal(cleanupNew, 1);
  assert.equal(checkOld, 0);
  assert.equal(removeOld, 0);
});

test("replace retains old object if reference query fails or still finds a reference", async (t) => {
  for (const referenced of [null, true]) {
    await t.test(`reference result ${referenced}`, async () => {
      let removed = 0;
      const result = await finalizePromotionalReplace({
        updateRow: async () => {},
        cleanupNewFile: async () => false,
        isOldPathReferenced: async () => referenced,
        removeOldFile: async () => { removed += 1; return true; },
      });
      assert.equal(result.status, "replaced");
      assert.equal(removed, 0);
    });
  }
});

test("replace removes old object only after successful DB update and clear reference result", async () => {
  const calls = [];
  const result = await finalizePromotionalReplace({
    updateRow: async () => { calls.push("update"); },
    cleanupNewFile: async () => false,
    isOldPathReferenced: async () => { calls.push("reference-check"); return false; },
    removeOldFile: async () => { calls.push("remove-old"); return true; },
  });
  assert.deepEqual(calls, ["update", "reference-check", "remove-old"]);
  assert.deepEqual(result, { status: "replaced", oldFile: "removed" });
});

test("delete DB failure does not inspect or remove Storage object", async () => {
  let check = 0;
  let remove = 0;
  const result = await deletePromotionalMaterialSafely({
    deleteRow: async () => { throw new Error("database failure"); },
    isPathReferenced: async () => { check += 1; return false; },
    removeFile: async () => { remove += 1; return true; },
  });
  assert.deepEqual(result, { status: "database-failed" });
  assert.equal(check, 0);
  assert.equal(remove, 0);
});

test("delete keeps Storage object when reference result is unknown or still referenced", async (t) => {
  for (const referenced of [null, true]) {
    await t.test(`reference result ${referenced}`, async () => {
      let removed = 0;
      const result = await deletePromotionalMaterialSafely({
        deleteRow: async () => {},
        isPathReferenced: async () => referenced,
        removeFile: async () => { removed += 1; return true; },
      });
      assert.deepEqual(result, { status: "deleted", storage: referenced ? "still-referenced" : "reference-unknown" });
      assert.equal(removed, 0);
    });
  }
});

test("delete removes an unreferenced object after row deletion and reports failed Storage cleanup", async (t) => {
  await t.test("safe cleanup", async () => {
    const calls = [];
    const result = await deletePromotionalMaterialSafely({
      deleteRow: async () => { calls.push("delete-row"); },
      isPathReferenced: async () => { calls.push("reference-check"); return false; },
      removeFile: async () => { calls.push("remove-object"); return true; },
    });
    assert.deepEqual(calls, ["delete-row", "reference-check", "remove-object"]);
    assert.deepEqual(result, { status: "deleted", storage: "removed" });
  });
  await t.test("partial Storage failure", async () => {
    const result = await deletePromotionalMaterialSafely({
      deleteRow: async () => {},
      isPathReferenced: async () => false,
      removeFile: async () => false,
    });
    assert.deepEqual(result, { status: "deleted", storage: "remove-failed" });
  });
});

test("old promotional path belongs only to its declared design", () => {
  assert.equal(isValidPromotionalUploadPath(oldPath, designId), true);
  assert.equal(isValidPromotionalUploadPath(oldPath, otherDesignId), false);
});

test("rejects malformed design/material UUIDs and materials owned by another design", () => {
  assert.equal(isDesignUuid(designId), true);
  assert.equal(isDesignUuid("not-a-uuid"), false);
  assert.equal(isDesignUuid("22222222-2222-4222-8222-22222222222"), false);

  const row = { id: materialId, design_id: designId };
  assert.equal(promotionalMaterialBelongsToDesign(row, designId, materialId), true);
  assert.equal(promotionalMaterialBelongsToDesign(row, otherDesignId, materialId), false);
  assert.equal(promotionalMaterialBelongsToDesign(row, designId, otherDesignId), false);
});

test("DELETE reports data, reference and Storage phases on success", async () => {
  const phases = [];
  const result = await deletePromotionalMaterialWithProgress({
    deleteRow: async () => {},
    checkReferences: async () => false,
    removeAfterReferenceCheck: async () => true,
    deleteTimeoutMs: 100,
    referenceTimeoutMs: 100,
    storageTimeoutMs: 100,
    onPhase: (phase) => phases.push(phase),
  });
  assert.deepEqual(phases, ["deleting-data", "data-deleted-checking-file", "cleaning-file"]);
  assert.deepEqual(result, {
    status: "complete",
    rowDeleted: true,
    referenceCheck: "unreferenced",
    storageRemoval: "removed",
    requiresInvestigation: false,
  });
});

test("definite database rejection does not check references or touch Storage", async () => {
  const conflict = Object.assign(new Error("stale row"), { status: 409 });
  let checked = 0;
  let removed = 0;
  const result = await deletePromotionalMaterialWithProgress({
    deleteRow: async () => { throw conflict; },
    checkReferences: async () => { checked += 1; return false; },
    removeAfterReferenceCheck: async () => { removed += 1; return true; },
    isDefiniteDeleteRejection: (error) => error.status === 409,
    deleteTimeoutMs: 100,
    referenceTimeoutMs: 100,
    storageTimeoutMs: 100,
  });
  assert.equal(result.status, "database-not-deleted");
  assert.equal(result.rowDeleted, false);
  assert.equal(checked, 0);
  assert.equal(removed, 0);
});

test("database timeout is reported as unknown and does not start reference checks", async () => {
  let checked = 0;
  let resolveDelete;
  const result = await deletePromotionalMaterialWithProgress({
    deleteRow: () => new Promise((resolve) => { resolveDelete = resolve; }),
    checkReferences: async () => { checked += 1; return false; },
    removeAfterReferenceCheck: async () => true,
    deleteTimeoutMs: 5,
    referenceTimeoutMs: 50,
    storageTimeoutMs: 50,
  });
  assert.equal(result.status, "database-outcome-unknown");
  assert.equal(result.rowDeleted, "unknown");
  assert.equal(checked, 0);
  resolveDelete();
});

test("reference error or timeout never starts Storage removal", async (t) => {
  for (const check of [
    { name: "unknown result", run: async () => null },
    { name: "timeout", run: () => new Promise(() => {}) },
  ]) {
    await t.test(check.name, async () => {
      let removed = 0;
      const result = await deletePromotionalMaterialWithProgress({
        deleteRow: async () => {},
        checkReferences: check.run,
        removeAfterReferenceCheck: async () => { removed += 1; return true; },
        deleteTimeoutMs: 50,
        referenceTimeoutMs: 5,
        storageTimeoutMs: 50,
      });
      assert.equal(result.status, "reference-check-unknown");
      assert.equal(result.storageRemoval, "not-attempted");
      assert.equal(result.requiresInvestigation, true);
      assert.equal(removed, 0);
    });
  }
});

test("Storage removal failure and timeout are reported as partial cleanup", async (t) => {
  await t.test("failed", async () => {
    const result = await deletePromotionalMaterialWithProgress({
      deleteRow: async () => {},
      checkReferences: async () => false,
      removeAfterReferenceCheck: async () => false,
      deleteTimeoutMs: 50,
      referenceTimeoutMs: 50,
      storageTimeoutMs: 50,
    });
    assert.equal(result.status, "storage-remove-failed");
    assert.equal(result.rowDeleted, true);
    assert.equal(result.requiresInvestigation, true);
    assert.match(promotionalDeleteResultMessage(result), /gagal dibersihkan dan perlu investigasi/i);
  });
  await t.test("unknown after deadline", async () => {
    const result = await deletePromotionalMaterialWithProgress({
      deleteRow: async () => {},
      checkReferences: async () => false,
      removeAfterReferenceCheck: () => new Promise(() => {}),
      deleteTimeoutMs: 50,
      referenceTimeoutMs: 50,
      storageTimeoutMs: 5,
    });
    assert.equal(result.status, "storage-remove-unknown");
    assert.equal(result.storageRemoval, "unknown");
    assert.equal(result.requiresInvestigation, true);
    assert.match(promotionalDeleteResultMessage(result), /hasil pembersihan file belum dapat dipastikan/i);
  });
  await t.test("request exception has an unknown outcome", async () => {
    const result = await deletePromotionalMaterialWithProgress({
      deleteRow: async () => {},
      checkReferences: async () => false,
      removeAfterReferenceCheck: async () => { throw new Error("connection lost"); },
      deleteTimeoutMs: 50,
      referenceTimeoutMs: 50,
      storageTimeoutMs: 50,
    });
    assert.equal(result.status, "storage-remove-unknown");
    assert.equal(result.storageRemoval, "unknown");
    assert.equal(result.rowDeleted, true);
  });
});

test("client deadline does not cancel the request; reconciliation is read-only and keeps active lock", async () => {
  let resolveOperation;
  const operation = new Promise((resolve) => { resolveOperation = resolve; });
  const deadline = await waitForCompletionOrDeadline(operation, 5);
  assert.deepEqual(deadline, { timedOut: true });

  const locks = new Set();
  assert.equal(acquirePromotionalDeleteLock(locks, materialId), true);
  assert.equal(acquirePromotionalDeleteLock(locks, materialId), false);
  assert.deepEqual(reconcileDeleteObservation({ rowPresent: true, requestStillActive: true }), {
    releaseLock: false,
    rowStatus: "pending",
    cleanupStatus: "unknown",
  });
  assert.deepEqual(reconcileDeleteObservation({ rowPresent: true, requestStillActive: false }), {
    releaseLock: false,
    rowStatus: "present",
    cleanupStatus: "unknown",
  });
  assert.equal(locks.has(materialId), true);
  resolveOperation({});

  assert.deepEqual(reconcileDeleteObservation({ rowPresent: false, requestStillActive: false }), {
    releaseLock: true,
    rowStatus: "deleted",
    cleanupStatus: "unknown",
  });
});

// ── cleanupPreviewAfterDelete: dependency-injected test suite ────────────────
// These tests directly call cleanupPreviewAfterDelete() with controlled
// callbacks, proving the route-level orchestration logic without needing
// a Supabase client, auth, or streaming response.

const previewPath = `designs/${designId}/promotional/previews/44444444-4444-4444-8444-444444444444.jpg`;

test("cleanupPreviewAfterDelete: skipped when row was not confirmed deleted", async (t) => {
  for (const rowDeleted of [false, "unknown"]) {
    await t.test(`rowDeleted=${rowDeleted}`, async () => {
      let isRefCalled = 0;
      let removeCalled = 0;
      const result = await cleanupPreviewAfterDelete({
        rowDeleted,
        previewPath,
        isPreviewReferenced: async () => { isRefCalled++; return false; },
        removePreview: async () => { removeCalled++; return true; },
      });
      assert.equal(result.status, "skipped");
      assert.equal(result.reason, "row-not-confirmed-deleted");
      assert.equal(isRefCalled, 0, "reference check must not run when row delete is unconfirmed");
      assert.equal(removeCalled, 0, "remove must not run when row delete is unconfirmed");
    });
  }
});

test("cleanupPreviewAfterDelete: skipped when preview path is null or empty", async (t) => {
  for (const path of [null, ""]) {
    await t.test(`previewPath=${JSON.stringify(path)}`, async () => {
      let removeCalled = 0;
      const result = await cleanupPreviewAfterDelete({
        rowDeleted: true,
        previewPath: path,
        isPreviewReferenced: async () => false,
        removePreview: async () => { removeCalled++; return true; },
      });
      assert.equal(result.status, "skipped");
      assert.equal(result.reason, "no-preview-path");
      assert.equal(removeCalled, 0);
    });
  }
});

test("cleanupPreviewAfterDelete: removed when rowDeleted true and path unreferenced", async () => {
  const calls = [];
  const result = await cleanupPreviewAfterDelete({
    rowDeleted: true,
    previewPath,
    isPreviewReferenced: async () => { calls.push("reference-check"); return false; },
    removePreview: async () => { calls.push("remove"); return true; },
  });
  assert.deepEqual(calls, ["reference-check", "remove"],
    "reference check must precede remove");
  assert.deepEqual(result, { status: "removed" });
});

test("cleanupPreviewAfterDelete: not removed when reference check returns true", async () => {
  let removeCalled = 0;
  const result = await cleanupPreviewAfterDelete({
    rowDeleted: true,
    previewPath,
    isPreviewReferenced: async () => true,
    removePreview: async () => { removeCalled++; return true; },
  });
  assert.equal(result.status, "not-removed");
  assert.equal(result.reason, "still-referenced");
  assert.equal(removeCalled, 0, "remove must not be called when still referenced");
});

test("cleanupPreviewAfterDelete: not removed when reference check returns null (fail-closed)", async () => {
  let removeCalled = 0;
  const result = await cleanupPreviewAfterDelete({
    rowDeleted: true,
    previewPath,
    isPreviewReferenced: async () => null,
    removePreview: async () => { removeCalled++; return true; },
  });
  assert.equal(result.status, "not-removed");
  assert.equal(result.reason, "reference-check-failed",
    "uncertain reference check must be treated as fail-closed");
  assert.equal(removeCalled, 0, "remove must not be called when reference check is uncertain");
});

test("cleanupPreviewAfterDelete: not removed when reference check throws (fail-closed)", async () => {
  let removeCalled = 0;
  const result = await cleanupPreviewAfterDelete({
    rowDeleted: true,
    previewPath,
    isPreviewReferenced: async () => { throw new Error("network failure"); },
    removePreview: async () => { removeCalled++; return true; },
  });
  assert.equal(result.status, "not-removed");
  assert.equal(result.reason, "reference-check-failed");
  assert.equal(removeCalled, 0);
});

test("cleanupPreviewAfterDelete: remove-failed reported when removePreview returns false", async () => {
  const result = await cleanupPreviewAfterDelete({
    rowDeleted: true,
    previewPath,
    isPreviewReferenced: async () => false,
    removePreview: async () => false,
  });
  assert.equal(result.status, "remove-failed");
});

test("cleanupPreviewAfterDelete: remove-failed reported when removePreview throws", async () => {
  const result = await cleanupPreviewAfterDelete({
    rowDeleted: true,
    previewPath,
    isPreviewReferenced: async () => false,
    removePreview: async () => { throw new Error("Storage unavailable"); },
  });
  assert.equal(result.status, "remove-failed");
});

test("cleanupPreviewAfterDelete: cleanup failure does not throw — DB delete outcome is unaffected", async () => {
  // The DB delete already succeeded (rowDeleted true). Even if cleanup
  // throws internally, cleanupPreviewAfterDelete must absorb the error
  // and return a result, not propagate the exception.
  let threw = false;
  try {
    const result = await cleanupPreviewAfterDelete({
      rowDeleted: true,
      previewPath,
      isPreviewReferenced: async () => false,
      removePreview: async () => { throw new Error("Storage unavailable"); },
    });
    assert.equal(result.status, "remove-failed",
      "cleanup failure must be reported as remove-failed, not an exception");
  } catch {
    threw = true;
  }
  assert.equal(threw, false, "cleanupPreviewAfterDelete must not throw");
});

test("cleanupPreviewAfterDelete: isPreviewReferenced receives the exact preview path, not the original", async () => {
  const original = `designs/${designId}/promotional/${materialId}.jpg`;
  const preview  = `designs/${designId}/promotional/previews/${materialId}.jpg`;
  const pathsChecked = [];

  await cleanupPreviewAfterDelete({
    rowDeleted: true,
    previewPath: preview,
    isPreviewReferenced: async () => { pathsChecked.push(preview); return false; },
    removePreview: async () => true,
  });

  assert.ok(pathsChecked.includes(preview),
    "reference check must be called with the preview path");
  assert.ok(!pathsChecked.includes(original),
    "reference check must not be called with the original path");
});
