import assert from "node:assert/strict";
import test from "node:test";
import {
  isValidPromotionalAltText,
  isValidPromotionalUploadPath,
  isRecentPromotionalUploadCandidate,
  mayRemoveUnreferencedStorageObject,
} from "./promotional-upload-validation.ts";

const designId = "11111111-1111-4111-8111-111111111111";
const assetId = "22222222-2222-4222-8222-222222222222";

test("accepts a UUID-named image path under the requested design folder", () => {
  for (const extension of ["jpg", "png", "webp", "avif"]) {
    assert.equal(isValidPromotionalUploadPath(`designs/${designId}/promotional/${assetId}.${extension}`, designId), true);
  }
});

test("rejects a different design, non-promotional folder, traversal, or unsupported extension", () => {
  assert.equal(isValidPromotionalUploadPath(`designs/${assetId}/promotional/${assetId}.jpg`, designId), false);
  assert.equal(isValidPromotionalUploadPath(`designs/${designId}/cover/${assetId}.jpg`, designId), false);
  assert.equal(isValidPromotionalUploadPath(`designs/${designId}/promotional/../cover/${assetId}.jpg`, designId), false);
  assert.equal(isValidPromotionalUploadPath(`designs/${designId}/promotional/${assetId}.svg`, designId), false);
});

test("accepts bounded alt text only", () => {
  assert.equal(isValidPromotionalAltText("  Calendar artwork  "), true);
  assert.equal(isValidPromotionalAltText("x".repeat(501)), false);
  assert.equal(isValidPromotionalAltText(null), false);
});

test("cleanup is allowed only when reference checks prove the path is unused", () => {
  assert.equal(mayRemoveUnreferencedStorageObject(false), true);
  assert.equal(mayRemoveUnreferencedStorageObject(true), false);
  assert.equal(mayRemoveUnreferencedStorageObject(null), false);
});

test("cleanup candidacy is limited to recent Storage objects with timestamps", () => {
  const now = Date.now();
  assert.equal(isRecentPromotionalUploadCandidate(new Date(now - 60_000).toISOString(), now), true);
  assert.equal(isRecentPromotionalUploadCandidate(new Date(now - 11 * 60_000).toISOString(), now), false);
  assert.equal(isRecentPromotionalUploadCandidate(null, now), false);
  assert.equal(isRecentPromotionalUploadCandidate(new Date(now + 120_000).toISOString(), now), false);
});
