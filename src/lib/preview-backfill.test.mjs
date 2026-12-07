/**
 * Unit tests for src/lib/preview-backfill.ts
 *
 * Tests the orchestration logic using dependency injection.
 * No Supabase, Storage, or Sharp calls are made.
 */

import assert from "node:assert/strict";
import test from "node:test";
import { backfillDesign, processBackfillItem } from "./preview-backfill.ts";

const designId = "10000000-0000-4000-8000-000000000001";
const designCode = "DESIGN A";
const originalPath = "designs/10000000-0000-4000-8000-000000000001/cover/abc.png";
const generatedPreviewPath = "designs/10000000-0000-4000-8000-000000000001/cover/previews/xyz.png";

// Helper: build a no-op slot that skips (no original)
function noopSlot(slot) {
  return {
    slot,
    originalPath: null,
    previewPath: null,
    generateUpload: async () => { throw new Error("must not be called"); },
    verifyPreview: async () => true,
    savePreviewPath: async () => {},
    cleanupOrphan: async () => {},
  };
}

// Helper: build a slot that succeeds
function successSlot(slot, orig = originalPath) {
  return {
    slot,
    originalPath: orig,
    previewPath: null,
    generateUpload: async () => generatedPreviewPath,
    verifyPreview: async () => true,
    savePreviewPath: async () => {},
    cleanupOrphan: async () => {},
  };
}

// ── processBackfillItem — live mode ───────────────────────────────────────────

test("skipped when original path is null", async () => {
  let generateCalled = 0;
  const result = await processBackfillItem({
    slot: "cover",
    originalPath: null,
    previewPath: null,
    generateUpload: async () => { generateCalled++; return generatedPreviewPath; },
    verifyPreview: async () => true,
    savePreviewPath: async () => {},
    cleanupOrphan: async () => {},
  });
  assert.equal(result.status, "skipped");
  assert.equal(generateCalled, 0, "generator must not be called when original is null");
});

test("skipped when preview path already exists — not overwritten", async () => {
  const existingPreview = "designs/.../cover/previews/existing.png";
  let saveCalled = 0;
  const result = await processBackfillItem({
    slot: "cover",
    originalPath,
    previewPath: existingPreview,
    generateUpload: async () => { throw new Error("must not be called"); },
    verifyPreview: async () => true,
    savePreviewPath: async () => { saveCalled++; },
    cleanupOrphan: async () => {},
  });
  assert.equal(result.status, "skipped");
  assert.equal(saveCalled, 0, "save must not be called when preview already exists");
});

test("success: generate, verify, and save are called in correct order", async () => {
  const calls = [];
  const result = await processBackfillItem({
    slot: "cover",
    originalPath,
    previewPath: null,
    generateUpload: async (op) => { calls.push("generate:" + op); return generatedPreviewPath; },
    verifyPreview: async (pp) => { calls.push("verify:" + pp); return true; },
    savePreviewPath: async (pp) => { calls.push("save:" + pp); },
    cleanupOrphan: async () => {},
  });
  assert.equal(result.status, "success");
  assert.deepEqual(calls, [
    "generate:" + originalPath,
    "verify:" + generatedPreviewPath,
    "save:" + generatedPreviewPath,
  ]);
});

test("failed and original not modified when generator throws", async () => {
  let cleanupCalled = 0;
  const result = await processBackfillItem({
    slot: "cover",
    originalPath,
    previewPath: null,
    generateUpload: async () => { throw new Error("sharp failed"); },
    verifyPreview: async () => { throw new Error("must not be called"); },
    savePreviewPath: async () => { throw new Error("must not be called"); },
    cleanupOrphan: async () => { cleanupCalled++; },
  });
  assert.equal(result.status, "failed");
  assert.ok(result.errorMessage?.includes("sharp failed"));
  assert.equal(cleanupCalled, 0, "nothing to clean up if generate failed");
});

test("failed when verify returns false — cleanup called for orphaned upload", async () => {
  let cleanupCalled = 0;
  const result = await processBackfillItem({
    slot: "cover",
    originalPath,
    previewPath: null,
    generateUpload: async () => generatedPreviewPath,
    verifyPreview: async () => false,
    savePreviewPath: async () => { throw new Error("must not be called"); },
    cleanupOrphan: async (pp) => { cleanupCalled++; assert.equal(pp, generatedPreviewPath); },
  });
  assert.equal(result.status, "failed");
  assert.ok(result.errorMessage?.includes("could not be verified"));
  assert.equal(cleanupCalled, 1, "orphaned preview must be cleaned up after verify failure");
});

test("failed and cleanup called when DB write fails after successful upload", async () => {
  let cleanupCalled = 0;
  const result = await processBackfillItem({
    slot: "cover",
    originalPath,
    previewPath: null,
    generateUpload: async () => generatedPreviewPath,
    verifyPreview: async () => true,
    savePreviewPath: async () => { throw new Error("db connection lost"); },
    cleanupOrphan: async (pp) => { cleanupCalled++; assert.equal(pp, generatedPreviewPath); },
  });
  assert.equal(result.status, "failed");
  assert.ok(result.errorMessage?.includes("db connection lost"));
  assert.equal(cleanupCalled, 1, "preview must be cleaned up when DB write fails");
});

test("failed is reported but cleanup failure does not throw", async () => {
  let threw = false;
  let result;
  try {
    result = await processBackfillItem({
      slot: "cover",
      originalPath,
      previewPath: null,
      generateUpload: async () => generatedPreviewPath,
      verifyPreview: async () => true,
      savePreviewPath: async () => { throw new Error("db failed"); },
      cleanupOrphan: async () => { throw new Error("cleanup also failed"); },
    });
  } catch {
    threw = true;
  }
  assert.equal(threw, false, "processBackfillItem must not throw even when cleanup fails");
  assert.equal(result?.status, "failed");
});

// ── processBackfillItem — dry-run mode ────────────────────────────────────────

test("dry-run: missing original returns missing-original without calling any callback", async () => {
  let called = 0;
  const noop = async () => { called++; };
  const result = await processBackfillItem({
    slot: "cover", originalPath: null, previewPath: null, dryRun: true,
    generateUpload: async () => { called++; return ""; },
    verifyPreview: async () => { called++; return true; },
    savePreviewPath: noop,
    cleanupOrphan: noop,
  });
  assert.equal(result.status, "missing-original");
  assert.equal(called, 0, "no callbacks must be invoked in dry-run");
});

test("dry-run: existing preview returns already-exists without calling any callback", async () => {
  let called = 0;
  const noop = async () => { called++; };
  const result = await processBackfillItem({
    slot: "cover", originalPath, previewPath: "existing.png", dryRun: true,
    generateUpload: async () => { called++; return ""; },
    verifyPreview: async () => { called++; return true; },
    savePreviewPath: noop,
    cleanupOrphan: noop,
  });
  assert.equal(result.status, "already-exists");
  assert.equal(called, 0);
});

test("dry-run: original set + no preview returns would-process without calling any callback", async () => {
  let called = 0;
  const noop = async () => { called++; };
  const result = await processBackfillItem({
    slot: "cover", originalPath, previewPath: null, dryRun: true,
    generateUpload: async () => { called++; return ""; },
    verifyPreview: async () => { called++; return true; },
    savePreviewPath: noop,
    cleanupOrphan: noop,
  });
  assert.equal(result.status, "would-process");
  assert.equal(called, 0);
});

// ── backfillDesign — limit and not-reached ────────────────────────────────────

test("items needing work beyond the limit are marked not-reached", async () => {
  const slots = [
    successSlot("cover"),
    successSlot("january"),
    successSlot("february"),    // this one should be not-reached with limit=2
  ];
  const { result } = await backfillDesign({
    designId, designCode, limit: 2, processedSoFar: 0, slots,
  });
  assert.equal(result.succeeded, 2);
  assert.equal(result.notReached, 1);
  assert.equal(result.items.at(-1)?.status, "not-reached");
});

test("already-skipped items do not count against the limit", async () => {
  const slots = [
    noopSlot("cover"),          // null original — skipped, free
    noopSlot("january"),        // null original — skipped, free
    successSlot("february"),    // needs work — counts as 1
    successSlot("march"),       // needs work — counts as 2 → limit hit with limit=2
    successSlot("april"),       // needs work — not-reached
  ];
  const { result } = await backfillDesign({
    designId, designCode, limit: 2, processedSoFar: 0, slots,
  });
  assert.equal(result.skipped, 2, "two null-original slots skipped");
  assert.equal(result.succeeded, 2, "two slots processed within limit");
  assert.equal(result.notReached, 1, "one slot beyond limit");
});

test("processedSoFar from previous designs reduces available capacity", async () => {
  const slots = [successSlot("cover"), successSlot("january")];
  // limit=3, already 2 processed → only 1 slot can run
  const { result, processedAfter } = await backfillDesign({
    designId, designCode, limit: 3, processedSoFar: 2, slots,
  });
  assert.equal(result.succeeded, 1);
  assert.equal(result.notReached, 1);
  assert.equal(processedAfter, 3);
});

test("processedAfter reflects total items processed across call", async () => {
  const slots = [successSlot("cover"), successSlot("january"), successSlot("february")];
  const { processedAfter } = await backfillDesign({
    designId, designCode, limit: 10, processedSoFar: 0, slots,
  });
  assert.equal(processedAfter, 3);
});

test("resumability: second call skips already-previewed items", async () => {
  // First call: generate cover
  const slots1 = [successSlot("cover"), successSlot("january")];
  const { result: r1 } = await backfillDesign({
    designId, designCode, limit: 1, processedSoFar: 0, slots: slots1,
  });
  assert.equal(r1.succeeded, 1);
  assert.equal(r1.notReached, 1);

  // Second call: cover now has a preview; january does not
  const slots2 = [
    { ...slots1[0], previewPath: generatedPreviewPath },  // cover already done
    successSlot("january"),                               // still needs work
  ];
  const { result: r2 } = await backfillDesign({
    designId, designCode, limit: 1, processedSoFar: 0, slots: slots2,
  });
  assert.equal(r2.skipped, 1,   "cover must be skipped (preview exists)");
  assert.equal(r2.succeeded, 1, "january must be processed");
  assert.equal(r2.notReached, 0);
});

test("backfillDesign: all slots processed, counts are correct", async () => {
  const { result } = await backfillDesign({
    designId, designCode, limit: 10, processedSoFar: 0,
    slots: [
      successSlot("cover"),
      noopSlot("january"),                                 // null → skipped
      { ...successSlot("february"), previewPath: "p.png" }, // existing → skipped
      {
        slot: "march", originalPath: "orig/mar.png", previewPath: null,
        generateUpload: async () => { throw new Error("fail"); },
        verifyPreview: async () => true, savePreviewPath: async () => {},
        cleanupOrphan: async () => {},
      },
    ],
  });
  assert.equal(result.succeeded, 1);
  assert.equal(result.skipped, 2);
  assert.equal(result.failed, 1);
  assert.equal(result.notReached, 0);
});

test("one failure does not stop processing of remaining slots", async () => {
  const processed = [];
  const { result } = await backfillDesign({
    designId, designCode, limit: 10, processedSoFar: 0,
    slots: [
      {
        slot: "cover", originalPath: "orig/cover.png", previewPath: null,
        generateUpload: async () => { throw new Error("first slot fails"); },
        verifyPreview: async () => true, savePreviewPath: async () => {},
        cleanupOrphan: async () => {},
      },
      {
        slot: "january", originalPath: "orig/jan.png", previewPath: null,
        generateUpload: async (op) => { processed.push(op); return "prev/jan.png"; },
        verifyPreview: async () => true, savePreviewPath: async () => {},
        cleanupOrphan: async () => {},
      },
    ],
  });
  assert.equal(processed.length, 1, "second slot must still be processed after first fails");
  assert.equal(result.failed, 1);
  assert.equal(result.succeeded, 1);
});

test("design with no assets produces all-skipped result", async () => {
  const { result } = await backfillDesign({
    designId, designCode: "DESIGN B", limit: 20, processedSoFar: 0,
    slots: Array.from({ length: 14 }, (_, i) => noopSlot(`slot-${i}`)),
  });
  assert.equal(result.succeeded, 0);
  assert.equal(result.failed, 0);
  assert.equal(result.notReached, 0);
  assert.equal(result.skipped, 14);
});

test("original paths in slots are never mutated during processing", async () => {
  const slot = {
    slot: "cover", originalPath, previewPath: null,
    generateUpload: async () => generatedPreviewPath,
    verifyPreview: async () => true,
    savePreviewPath: async () => {},
    cleanupOrphan: async () => {},
  };
  const originalPathBefore = slot.originalPath;
  await backfillDesign({ designId, designCode, limit: 10, processedSoFar: 0, slots: [slot] });
  assert.equal(slot.originalPath, originalPathBefore, "originalPath must not be mutated");
});

// ── processBackfillItem — force mode (regeneration) ──────────────────────────

test("force: existing preview is regenerated, saved, and old preview cleaned after success", async () => {
  const oldPreview = "designs/.../cover/previews/old.png";
  const newPreview = "designs/.../cover/previews/new.webp";
  const calls = [];
  let cleaned = [];
  const result = await processBackfillItem({
    slot: "cover",
    originalPath,
    previewPath: oldPreview,
    force: true,
    generateUpload: async () => { calls.push("generate"); return newPreview; },
    verifyPreview: async (pp) => { calls.push("verify"); return pp === newPreview; },
    savePreviewPath: async (pp) => { calls.push("save:" + pp); },
    cleanupOrphan: async (pp) => { cleaned.push(pp); },
  });
  assert.equal(result.status, "success");
  assert.deepEqual(calls, ["generate", "verify", "save:" + newPreview], "generate → verify → save order");
  assert.deepEqual(cleaned, [oldPreview], "old preview must be cleaned up exactly once, after save");
});

test("force: DB write failure cleans the new preview and retains the old preview", async () => {
  const oldPreview = "designs/.../cover/previews/old.png";
  const newPreview = "designs/.../cover/previews/new.webp";
  let cleaned = [];
  const result = await processBackfillItem({
    slot: "cover",
    originalPath,
    previewPath: oldPreview,
    force: true,
    generateUpload: async () => newPreview,
    verifyPreview: async () => true,
    savePreviewPath: async () => { throw new Error("db connection lost"); },
    cleanupOrphan: async (pp) => { cleaned.push(pp); },
  });
  assert.equal(result.status, "failed");
  assert.deepEqual(cleaned, [newPreview], "only the new (orphaned) preview may be cleaned");
  assert.ok(result.errorMessage?.includes("db connection lost"));
});

test("force: verification failure cleans the new preview and retains the old preview", async () => {
  const oldPreview = "designs/.../cover/previews/old.png";
  const newPreview = "designs/.../cover/previews/new.webp";
  let cleaned = [];
  const result = await processBackfillItem({
    slot: "cover",
    originalPath,
    previewPath: oldPreview,
    force: true,
    generateUpload: async () => newPreview,
    verifyPreview: async () => false,
    savePreviewPath: async () => { throw new Error("must not be called"); },
    cleanupOrphan: async (pp) => { cleaned.push(pp); },
  });
  assert.equal(result.status, "failed");
  assert.ok(result.errorMessage?.includes("could not be verified"));
  assert.deepEqual(cleaned, [newPreview], "only the new upload may be cleaned on verify failure");
});

test("force: missing original is still skipped", async () => {
  const result = await processBackfillItem({
    slot: "cover",
    originalPath: null,
    previewPath: "designs/.../cover/previews/old.png",
    force: true,
    generateUpload: async () => { throw new Error("must not be called"); },
    verifyPreview: async () => true,
    savePreviewPath: async () => {},
    cleanupOrphan: async () => {},
  });
  assert.equal(result.status, "skipped");
});

test("force: dry-run classifies an existing preview as would-process", async () => {
  let called = 0;
  const result = await processBackfillItem({
    slot: "cover", originalPath, previewPath: "existing.png", dryRun: true, force: true,
    generateUpload: async () => { called++; return ""; },
    verifyPreview: async () => { called++; return true; },
    savePreviewPath: async () => { called++; },
    cleanupOrphan: async () => { called++; },
  });
  assert.equal(result.status, "would-process");
  assert.equal(called, 0, "no callbacks in dry-run");
});

test("force: old-preview cleanup failure does not turn a success into a failure", async () => {
  const result = await processBackfillItem({
    slot: "cover",
    originalPath,
    previewPath: "designs/.../cover/previews/old.png",
    force: true,
    generateUpload: async () => "designs/.../cover/previews/new.webp",
    verifyPreview: async () => true,
    savePreviewPath: async () => {},
    cleanupOrphan: async () => { throw new Error("cleanup failed"); },
  });
  assert.equal(result.status, "success", "cleanup failure is non-fatal after a committed save");
});

// ── backfillDesign — force mode ───────────────────────────────────────────────

test("force mode: existing-preview slots are processed and counted against the limit", async () => {
  const regenerated = [];
  const makeForceSlot = (slot, previewPath) => ({
    slot,
    originalPath: `orig/${slot}.png`,
    previewPath,
    generateUpload: async (op) => { regenerated.push(op); return `prev/${slot}.webp`; },
    verifyPreview: async () => true,
    savePreviewPath: async () => {},
    cleanupOrphan: async () => {},
  });
  const { result, processedAfter } = await backfillDesign({
    designId, designCode, limit: 20, processedSoFar: 0, force: true,
    slots: [
      makeForceSlot("cover", "prev/old-cover.png"),     // has preview → force processes
      makeForceSlot("january", null),                     // no preview → processes anyway
      { ...makeForceSlot("february", null), originalPath: null, previewPath: null,
        generateUpload: async () => { throw new Error("must not be called"); } }, // null orig → skipped
    ],
  });
  assert.equal(regenerated.length, 2, "cover and january must be regenerated");
  assert.equal(result.succeeded, 2);
  assert.equal(result.skipped, 1);
  assert.equal(result.notReached, 0);
  assert.equal(processedAfter, 2);
});

test("non-force mode still skips existing previews after the force feature is added", async () => {
  const { result } = await backfillDesign({
    designId, designCode, limit: 20, processedSoFar: 0,
    slots: [
      { ...successSlot("cover"), previewPath: "prev/old-cover.png" }, // existing → skipped
      successSlot("january"),                                        // fresh → processed
    ],
  });
  assert.equal(result.skipped, 1);
  assert.equal(result.succeeded, 1);
});

// ── staleOnly mode (staged WebP migration) ───────────────────────────────────

test("staleOnly: WebP preview is skipped even with force", async () => {
  let generateCalled = 0;
  const result = await processBackfillItem({
    slot: "cover",
    originalPath,
    previewPath: "designs/.../cover/previews/abc.webp",
    force: true,
    staleOnly: true,
    generateUpload: async () => { generateCalled++; throw new Error("must not be called"); },
    verifyPreview: async () => true,
    savePreviewPath: async () => {},
    cleanupOrphan: async () => {},
  });
  assert.equal(result.status, "skipped");
  assert.equal(generateCalled, 0, "an already-optimized WebP preview must never be regenerated");
});

test("staleOnly: legacy PNG preview is regenerated with force", async () => {
  const oldPreview = "designs/.../cover/previews/old.png";
  const newPreview = "designs/.../cover/previews/new.webp";
  let cleaned = [];
  const result = await processBackfillItem({
    slot: "cover",
    originalPath,
    previewPath: oldPreview,
    force: true,
    staleOnly: true,
    generateUpload: async () => newPreview,
    verifyPreview: async () => true,
    savePreviewPath: async () => {},
    cleanupOrphan: async (pp) => { cleaned.push(pp); },
  });
  assert.equal(result.status, "success");
  assert.deepEqual(cleaned, [oldPreview], "the legacy PNG preview is cleaned after the swap");
});

test("staleOnly: slot without any preview but with an original is processed", async () => {
  const result = await processBackfillItem({
    slot: "january",
    originalPath,
    previewPath: null,
    force: true,
    staleOnly: true,
    generateUpload: async () => "designs/.../months/january/previews/new.webp",
    verifyPreview: async () => true,
    savePreviewPath: async () => {},
    cleanupOrphan: async () => {},
  });
  assert.equal(result.status, "success");
});

test("staleOnly: slot without an original is still skipped", async () => {
  const result = await processBackfillItem({
    slot: "march",
    originalPath: null,
    previewPath: null,
    force: true,
    staleOnly: true,
    generateUpload: async () => { throw new Error("must not be called"); },
    verifyPreview: async () => true,
    savePreviewPath: async () => {},
    cleanupOrphan: async () => {},
  });
  assert.equal(result.status, "skipped");
});

test("force without staleOnly still regenerates a WebP preview (old behaviour)", async () => {
  let generateCalled = 0;
  const result = await processBackfillItem({
    slot: "cover",
    originalPath,
    previewPath: "designs/.../cover/previews/already.webp",
    force: true,
    generateUpload: async () => { generateCalled++; return "designs/.../cover/previews/newer.webp"; },
    verifyPreview: async () => true,
    savePreviewPath: async () => {},
    cleanupOrphan: async () => {},
  });
  assert.equal(result.status, "success");
  assert.equal(generateCalled, 1, "force without staleOnly regenerates even optimized WebP");
});

test("staleOnly: dry-run eligibility matches live processing", async () => {
  // WebP preview → dry-run "already-exists", live "skipped"
  const dryWebp = await processBackfillItem({
    slot: "cover", originalPath, previewPath: "x.webp", dryRun: true, force: true, staleOnly: true,
    generateUpload: async () => "", verifyPreview: async () => true,
    savePreviewPath: async () => {}, cleanupOrphan: async () => {},
  });
  const liveWebp = await processBackfillItem({
    slot: "cover", originalPath, previewPath: "x.webp", force: true, staleOnly: true,
    generateUpload: async () => { throw new Error("must not be called"); },
    verifyPreview: async () => true, savePreviewPath: async () => {}, cleanupOrphan: async () => {},
  });
  assert.equal(dryWebp.status, "already-exists");
  assert.equal(liveWebp.status, "skipped");

  // PNG preview → dry-run "would-process", live "success"
  const dryPng = await processBackfillItem({
    slot: "cover", originalPath, previewPath: "x.png", dryRun: true, force: true, staleOnly: true,
    generateUpload: async () => "", verifyPreview: async () => true,
    savePreviewPath: async () => {}, cleanupOrphan: async () => {},
  });
  const livePng = await processBackfillItem({
    slot: "cover", originalPath, previewPath: "x.png", force: true, staleOnly: true,
    generateUpload: async () => "n.webp", verifyPreview: async () => true,
    savePreviewPath: async () => {}, cleanupOrphan: async () => {},
  });
  assert.equal(dryPng.status, "would-process");
  assert.equal(livePng.status, "success");
});

test("limit:1 + force + staleOnly advances to the next non-WebP slot on each request", async () => {
  const makeSlot = (slot, previewPath) => ({
    slot,
    originalPath: `orig/${slot}.png`,
    previewPath,
    generateUpload: async () => `prev/${slot}.webp`,
    verifyPreview: async () => true,
    savePreviewPath: async () => {},
    cleanupOrphan: async () => {},
  });

  // Request 1: cover is already WebP (skipped, free); january still PNG →
  // processed (limit 1); february still PNG → not-reached.
  const slots1 = [
    makeSlot("cover", "prev/cover.webp"),
    makeSlot("january", "prev/january.png"),
    makeSlot("february", "prev/february.png"),
  ];
  const r1 = await backfillDesign({
    designId, designCode, limit: 1, processedSoFar: 0, force: true, staleOnly: true,
    slots: slots1,
  });
  assert.equal(r1.result.skipped, 1, "cover (already WebP) is skipped for free");
  assert.equal(r1.result.succeeded, 1, "january is the first non-WebP slot processed");
  assert.equal(r1.result.items[1].status, "success");
  assert.equal(r1.result.notReached, 1, "february is beyond the limit");
  assert.equal(r1.processedAfter, 1);

  // Request 2: cover WebP (skip), january now WebP (skip), february PNG →
  // processed. The migration advances without ever repeating a done slot.
  const slots2 = [
    makeSlot("cover", "prev/cover.webp"),
    makeSlot("january", "prev/january.webp"),   // updated by request 1
    makeSlot("february", "prev/february.png"),
  ];
  const r2 = await backfillDesign({
    designId, designCode, limit: 1, processedSoFar: 0, force: true, staleOnly: true,
    slots: slots2,
  });
  assert.equal(r2.result.skipped, 2, "cover and january are both already WebP");
  assert.equal(r2.result.succeeded, 1, "february is now the first non-WebP slot");
  assert.equal(r2.result.items[2].status, "success");
  assert.equal(r2.result.notReached, 0);

  // Request 3: everything WebP → nothing left to do.
  const slots3 = [
    makeSlot("cover", "prev/cover.webp"),
    makeSlot("january", "prev/january.webp"),
    makeSlot("february", "prev/february.webp"),
  ];
  const r3 = await backfillDesign({
    designId, designCode, limit: 1, processedSoFar: 0, force: true, staleOnly: true,
    slots: slots3,
  });
  assert.equal(r3.result.skipped, 3);
  assert.equal(r3.result.succeeded, 0);
  assert.equal(r3.result.notReached, 0);
});
