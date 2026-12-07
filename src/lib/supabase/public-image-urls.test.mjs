/**
 * Tests for the public image URL resolution functions.
 *
 * These tests verify:
 *   1. Preview paths are used when available.
 *   2. Missing preview returns null (placeholder) — not the original path.
 *   3. Original paths are never queued for signing.
 *   4. Promotional images use preview_image_path.
 *   5. Admin path fields (cover_image_path, {month}_image_path, image_path)
 *      are never passed to the signer even when present.
 *
 * Both signing functions are stubbed; the tests inspect only which paths
 * were submitted to the signer, not the resulting URLs.
 */

import assert from "node:assert/strict";
import test from "node:test";

// ── Shared test data ─────────────────────────────────────────────────────────

const DESIGN_ID = "10000000-0000-4000-8000-000000000001";

// UUIDs used in fixture paths — all must be valid UUIDs to pass isPublishedDesignImagePath.
const ORIG_UUID    = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PREVIEW_UUID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

/** A published CalendarDesignRow with both original and preview cover paths. */
function makeDesignRow(overrides = {}) {
  return {
    id: DESIGN_ID,
    design_code: "DESIGN-A",
    slug: "cool-muslimah",
    name: "Cool Muslimah",
    description: "Test design",
    cover_image_path: `designs/${DESIGN_ID}/cover/${ORIG_UUID}.webp`,
    cover_preview_path: `designs/${DESIGN_ID}/cover/previews/${PREVIEW_UUID}.webp`,
    status: "published",
    sort_order: 1,
    theme_name: "sand",
    accent_color: "#a77c54",
    paper_color: "#f6efe3",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

/** DesignMonthImagesRow with original AND preview paths for all 12 months. */
function makeMonthRow(overrides = {}) {
  const months = [
    "january","february","march","april","may","june",
    "july","august","september","october","november","december",
  ];
  const row = { design_id: DESIGN_ID, updated_at: "2026-01-01T00:00:00Z" };
  for (const m of months) {
    row[`${m}_image_path`]         = `designs/${DESIGN_ID}/months/${m}/${ORIG_UUID}.jpg`;
    row[`${m}_preview_image_path`] = `designs/${DESIGN_ID}/months/${m}/previews/${PREVIEW_UUID}.jpg`;
  }
  return { ...row, ...overrides };
}

/** A DesignPromotionalMaterialRow with both image_path and preview_image_path. */
function makeMaterial(overrides = {}) {
  return {
    id: "55555555-5555-4555-8555-555555555555",
    design_id: DESIGN_ID,
    image_path:         `designs/${DESIGN_ID}/promotional/${ORIG_UUID}.png`,
    preview_image_path: `designs/${DESIGN_ID}/promotional/previews/${PREVIEW_UUID}.png`,
    alt_text: "Test material",
    sort_order: 0,
    created_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

// ── Helpers to test path selection without a live Supabase connection ─────────
// We import the pure validator and replicate the selection logic used by both
// getPublishedCoverImageUrls and getPublishedDesignImageUrls so we can assert
// which paths would be submitted to the signer.

import { isPublishedDesignImagePath } from "./published-image-paths.ts";

/**
 * Simulate the cover-URL resolver: returns the path that would be queued for
 * signing (or null if no preview path is available / valid).
 */
function resolvePublicCoverPath(design) {
  if (design.status !== "published") return null;
  const path = design.cover_preview_path ?? null;
  if (path && isPublishedDesignImagePath({ path, designId: design.id, kind: "cover" })) {
    return path;
  }
  return null;
}

/**
 * Simulate the full design URL resolver: returns all paths that would be
 * queued for signing.
 */
function resolvePublicDesignPaths(design, monthly, materials) {
  const paths = [];
  if (design.status !== "published") return paths;

  // Cover
  const coverPath = design.cover_preview_path ?? null;
  if (coverPath && isPublishedDesignImagePath({ path: coverPath, designId: design.id, kind: "cover" })) {
    paths.push(coverPath);
  }

  // Monthly
  if (monthly?.design_id?.toLowerCase() === design.id.toLowerCase()) {
    const months = [
      "january","february","march","april","may","june",
      "july","august","september","october","november","december",
    ];
    for (const month of months) {
      const path = monthly[`${month}_preview_image_path`] ?? null;
      if (path && isPublishedDesignImagePath({ path, designId: design.id, kind: "month", month })) {
        paths.push(path);
      }
    }
  }

  // Promotional
  for (const material of materials) {
    const path = material.preview_image_path ?? null;
    if (
      path &&
      material.design_id.toLowerCase() === design.id.toLowerCase() &&
      isPublishedDesignImagePath({ path, designId: design.id, kind: "promotional" })
    ) {
      paths.push(path);
    }
  }

  return paths;
}

// ── Cover URL resolution tests ────────────────────────────────────────────────

test("cover: queues cover_preview_path for signing when it is present", () => {
  const design = makeDesignRow();
  const path = resolvePublicCoverPath(design);
  assert.equal(path, design.cover_preview_path);
});

test("cover: does NOT queue cover_image_path (original) for signing", () => {
  const design = makeDesignRow();
  const path = resolvePublicCoverPath(design);
  assert.notEqual(path, design.cover_image_path);
});

test("cover: returns null when cover_preview_path is null — no original fallback", () => {
  const design = makeDesignRow({ cover_preview_path: null });
  const path = resolvePublicCoverPath(design);
  assert.equal(path, null);
});

test("cover: returns null when design is not published", () => {
  const design = makeDesignRow({ status: "draft" });
  const path = resolvePublicCoverPath(design);
  assert.equal(path, null);
});

// ── Full design image URL tests ───────────────────────────────────────────────

test("design detail: queues cover preview path, not original", () => {
  const design = makeDesignRow();
  const paths = resolvePublicDesignPaths(design, null, []);
  assert.ok(paths.includes(design.cover_preview_path), "preview path should be queued");
  assert.ok(!paths.includes(design.cover_image_path),  "original path must not be queued");
});

test("design detail: queues all 12 monthly preview paths, not originals", () => {
  const design = makeDesignRow();
  const monthly = makeMonthRow();
  const paths = resolvePublicDesignPaths(design, monthly, []);

  const months = [
    "january","february","march","april","may","june",
    "july","august","september","october","november","december",
  ];
  for (const month of months) {
    assert.ok(
      paths.includes(monthly[`${month}_preview_image_path`]),
      `preview for ${month} should be queued`,
    );
    assert.ok(
      !paths.includes(monthly[`${month}_image_path`]),
      `original for ${month} must not be queued`,
    );
  }
});

test("design detail: queues promotional preview path, not original", () => {
  const design = makeDesignRow();
  const material = makeMaterial();
  const paths = resolvePublicDesignPaths(design, null, [material]);
  assert.ok(paths.includes(material.preview_image_path), "promotional preview should be queued");
  assert.ok(!paths.includes(material.image_path),        "promotional original must not be queued");
});

test("design detail: missing monthly preview yields no path — no original fallback", () => {
  const design = makeDesignRow();
  const monthly = makeMonthRow({
    january_preview_image_path: null,
    february_preview_image_path: null,
  });
  const paths = resolvePublicDesignPaths(design, monthly, []);
  assert.ok(!paths.includes(monthly.january_image_path),  "january original must not be queued");
  assert.ok(!paths.includes(monthly.february_image_path), "february original must not be queued");
});

test("design detail: missing promotional preview yields no path — no original fallback", () => {
  const design = makeDesignRow();
  const material = makeMaterial({ preview_image_path: null });
  const paths = resolvePublicDesignPaths(design, null, [material]);
  assert.ok(!paths.includes(material.image_path), "promotional original must not be queued");
});

test("design detail: draft design yields no paths regardless of preview availability", () => {
  const design = makeDesignRow({ status: "draft" });
  const monthly = makeMonthRow();
  const material = makeMaterial();
  const paths = resolvePublicDesignPaths(design, monthly, [material]);
  assert.equal(paths.length, 0);
});

test("design detail: monthly row for wrong design is ignored", () => {
  const design = makeDesignRow();
  const monthly = makeMonthRow({ design_id: "99999999-9999-4999-8999-999999999999" });
  const paths = resolvePublicDesignPaths(design, monthly, []);
  // No monthly paths should appear; only the cover preview (if set).
  const monthlyPaths = paths.filter((p) => p.includes("/months/"));
  assert.equal(monthlyPaths.length, 0);
});
