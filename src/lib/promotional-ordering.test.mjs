import assert from "node:assert/strict";
import test from "node:test";
import { isValidPromotionalAltText } from "./promotional-upload-validation.ts";
import {
  persistPromotionalOrderUpdates,
  planPromotionalMaterialMove,
  promotionalOrderSnapshotMatches,
} from "./promotional-ordering.ts";

const designId = "11111111-1111-4111-8111-111111111111";
const otherDesignId = "33333333-3333-4333-8333-333333333333";
const items = [
  { id: "a", design_id: designId, sort_order: 0, created_at: "2026-01-01T00:00:00Z" },
  { id: "b", design_id: designId, sort_order: 1, created_at: "2026-01-02T00:00:00Z" },
  { id: "c", design_id: designId, sort_order: 2, created_at: "2026-01-03T00:00:00Z" },
];

test("Alt Text permits empty decorative text and rejects values over 500 characters", () => {
  assert.equal(isValidPromotionalAltText(""), true);
  assert.equal(isValidPromotionalAltText("  Calendar artwork  "), true);
  assert.equal(isValidPromotionalAltText("x".repeat(500)), true);
  assert.equal(isValidPromotionalAltText("x".repeat(501)), false);
  assert.equal(isValidPromotionalAltText(null), false);
});

test("empty list and foreign-design material cannot be moved", () => {
  assert.equal(planPromotionalMaterialMove([], designId, "a", "up").status, "not-found");
  assert.equal(planPromotionalMaterialMove([
    { ...items[0], design_id: otherDesignId },
  ], designId, "a", "up").status, "not-found");
});

test("one item has no available move and produces no writes", () => {
  const plan = planPromotionalMaterialMove(items.slice(0, 1), designId, "a", "up");
  assert.equal(plan.status, "boundary");
  assert.deepEqual(plan.updates, []);
});

test("negative or out-of-range stored values are rejected before reorder", () => {
  const plan = planPromotionalMaterialMove([
    { ...items[0], sort_order: -1 },
  ], designId, "a", "down");
  assert.equal(plan.status, "invalid-order");
});

test("first and last items stay at their boundary", () => {
  assert.equal(planPromotionalMaterialMove(items, designId, "a", "up").status, "boundary");
  assert.equal(planPromotionalMaterialMove(items, designId, "c", "down").status, "boundary");
});

test("moving an item up or down swaps only within this design and assigns nonnegative order", () => {
  const up = planPromotionalMaterialMove(items, designId, "c", "up");
  assert.deepEqual(up.order, [
    { id: "a", sort_order: 0 },
    { id: "c", sort_order: 1 },
    { id: "b", sort_order: 2 },
  ]);
  assert.ok(up.updates.every((update) => update.nextSortOrder >= 0));

  const down = planPromotionalMaterialMove(items, designId, "a", "down");
  assert.deepEqual(down.order.map((item) => item.id), ["b", "a", "c"]);
});

test("snapshot preflight detects stale reorder data and ignores other designs", () => {
  assert.equal(promotionalOrderSnapshotMatches(items, items, designId), true);
  assert.equal(promotionalOrderSnapshotMatches(items, items.map((item) => item.id === "a" ? { ...item, sort_order: 1 } : item), designId), false);
  assert.equal(promotionalOrderSnapshotMatches(items, [...items, { ...items[0], id: "other", design_id: otherDesignId }], designId), true);
});

test("a failed write triggers compensation for attempted rows", async () => {
  const updates = [
    { id: "a", previousSortOrder: 0, nextSortOrder: 1 },
    { id: "b", previousSortOrder: 1, nextSortOrder: 0 },
  ];
  const state = { a: 0, b: 1 };
  let failedOnce = false;
  const result = await persistPromotionalOrderUpdates(updates, async (id, order) => {
    if (id === "b" && order === 0 && !failedOnce) {
      failedOnce = true;
      return false;
    }
    state[id] = order;
    return true;
  });

  assert.deepEqual(result, { success: false, rolledBack: true });
  assert.deepEqual(state, { a: 0, b: 1 });
});

test("failed compensation is reported as a possible partial update", async () => {
  const updates = [
    { id: "a", previousSortOrder: 0, nextSortOrder: 1 },
    { id: "b", previousSortOrder: 1, nextSortOrder: 0 },
  ];
  let failedNewWrite = false;
  const result = await persistPromotionalOrderUpdates(updates, async (id, order) => {
    if (id === "b" && order === 0) {
      failedNewWrite = true;
      return false;
    }
    if (id === "a" && order === 0 && failedNewWrite) return false;
    return true;
  });

  assert.deepEqual(result, { success: false, rolledBack: false });
});
