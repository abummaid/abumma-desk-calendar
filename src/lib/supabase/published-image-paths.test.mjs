import assert from "node:assert/strict";
import test from "node:test";
import { isPublishedDesignImagePath } from "./published-image-paths.ts";

const designId = "10000000-0000-4000-8000-000000000001";
const assetId  = "22222222-2222-4222-8222-222222222222";
const previewId = "33333333-3333-4333-8333-333333333333";

// ── Original paths (still valid — used by Admin) ─────────────────────────────

test("accepts a cover and promotional original path belonging to the design", () => {
  assert.equal(isPublishedDesignImagePath({ path: `designs/${designId}/cover/${assetId}.webp`, designId, kind: "cover" }), true);
  assert.equal(isPublishedDesignImagePath({ path: `designs/${designId}/promotional/${assetId}.png`, designId, kind: "promotional" }), true);
});

test("accepts a monthly original path only under its matching month folder", () => {
  assert.equal(isPublishedDesignImagePath({ path: `designs/${designId}/months/january/${assetId}.avif`, designId, kind: "month", month: "january" }), true);
  assert.equal(isPublishedDesignImagePath({ path: `designs/${designId}/months/february/${assetId}.jpg`, designId, kind: "month", month: "january" }), false);
});

// ── Preview paths (the /previews/ segment inserted by preview-storage.ts) ────

test("accepts a cover preview path", () => {
  assert.equal(isPublishedDesignImagePath({ path: `designs/${designId}/cover/previews/${previewId}.webp`, designId, kind: "cover" }), true);
});

test("accepts a promotional preview path", () => {
  assert.equal(isPublishedDesignImagePath({ path: `designs/${designId}/promotional/previews/${previewId}.png`, designId, kind: "promotional" }), true);
});

test("accepts monthly preview paths for all twelve months", () => {
  const months = [
    "january", "february", "march", "april", "may", "june",
    "july", "august", "september", "october", "november", "december",
  ];
  for (const month of months) {
    assert.equal(
      isPublishedDesignImagePath({ path: `designs/${designId}/months/${month}/previews/${previewId}.jpg`, designId, kind: "month", month }),
      true,
      `Expected preview path for ${month} to be accepted`,
    );
  }
});

test("rejects a preview path for a different month folder", () => {
  // Path says march, kind says january — must be rejected.
  assert.equal(
    isPublishedDesignImagePath({ path: `designs/${designId}/months/march/previews/${previewId}.jpg`, designId, kind: "month", month: "january" }),
    false,
  );
});

// ── Cross-design and security rejection ──────────────────────────────────────

test("rejects a preview path belonging to a different design ID", () => {
  const otherDesign = "99999999-9999-4999-8999-999999999999";
  assert.equal(
    isPublishedDesignImagePath({ path: `designs/${otherDesign}/cover/previews/${previewId}.webp`, designId, kind: "cover" }),
    false,
  );
});

test("rejects traversal, unsupported extensions, and malformed months", () => {
  assert.equal(isPublishedDesignImagePath({ path: `designs/${assetId}/cover/${assetId}.jpg`, designId, kind: "cover" }), false);
  assert.equal(isPublishedDesignImagePath({ path: `designs/${designId}/months/january/../cover/${assetId}.jpg`, designId, kind: "month", month: "january" }), false);
  assert.equal(isPublishedDesignImagePath({ path: `designs/${designId}/cover/${assetId}.svg`, designId, kind: "cover" }), false);
  assert.equal(isPublishedDesignImagePath({ path: `designs/${designId}/cover/previews/${previewId}.svg`, designId, kind: "cover" }), false);
  assert.equal(isPublishedDesignImagePath({ path: `designs/${designId}/months/january/${assetId}.jpg`, designId, kind: "month", month: "not-a-month" }), false);
});

// ── Preview segments that are not exactly /previews/ ─────────────────────────

test("rejects paths with a mutated previews segment", () => {
  // 'preview' (no s) must not be accepted.
  assert.equal(
    isPublishedDesignImagePath({ path: `designs/${designId}/cover/preview/${previewId}.webp`, designId, kind: "cover" }),
    false,
  );
  // Double /previews/previews/ must not be accepted.
  assert.equal(
    isPublishedDesignImagePath({ path: `designs/${designId}/cover/previews/previews/${previewId}.webp`, designId, kind: "cover" }),
    false,
  );
});
