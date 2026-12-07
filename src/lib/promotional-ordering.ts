export type PromotionalOrderItem = {
  id: string;
  design_id: string;
  sort_order: number;
  created_at: string;
};

export type PromotionalSortOrderUpdate = {
  id: string;
  previousSortOrder: number;
  nextSortOrder: number;
};

export type PromotionalMovePlan = {
  status: "ready" | "boundary" | "not-found" | "invalid-order";
  order: Array<{ id: string; sort_order: number }>;
  updates: PromotionalSortOrderUpdate[];
};

export function planPromotionalMaterialMove(
  items: readonly PromotionalOrderItem[],
  designId: string,
  materialId: string,
  direction: "up" | "down",
): PromotionalMovePlan {
  const ownedItems = items
    .filter((item) => item.design_id === designId)
    .slice()
    .sort((left, right) => left.sort_order - right.sort_order
      || left.created_at.localeCompare(right.created_at)
      || left.id.localeCompare(right.id));
  if (ownedItems.some((item) => !Number.isSafeInteger(item.sort_order) || item.sort_order < 0 || item.sort_order > 2_147_483_647)) {
    return { status: "invalid-order", order: [], updates: [] };
  }
  const selectedIndex = ownedItems.findIndex((item) => item.id === materialId);

  if (selectedIndex === -1) {
    return { status: "not-found", order: [], updates: [] };
  }

  const nextIndex = direction === "up" ? selectedIndex - 1 : selectedIndex + 1;
  if (nextIndex < 0 || nextIndex >= ownedItems.length) {
    return {
      status: "boundary",
      order: ownedItems.map((item) => ({ id: item.id, sort_order: item.sort_order })),
      updates: [],
    };
  }

  [ownedItems[selectedIndex], ownedItems[nextIndex]] = [ownedItems[nextIndex], ownedItems[selectedIndex]];
  const updates = ownedItems.flatMap((item, index) => {
    const nextSortOrder = index;
    return item.sort_order === nextSortOrder
      ? []
      : [{ id: item.id, previousSortOrder: item.sort_order, nextSortOrder }];
  });

  return {
    status: "ready",
    order: ownedItems.map((item, index) => ({ id: item.id, sort_order: index })),
    updates,
  };
}

/** Detect order changes made between the initial read and the write preflight. */
export function promotionalOrderSnapshotMatches(
  expected: readonly PromotionalOrderItem[],
  current: readonly PromotionalOrderItem[],
  designId: string,
): boolean {
  const snapshot = (items: readonly PromotionalOrderItem[]) => items
    .filter((item) => item.design_id === designId)
    .map((item) => [item.id, item.sort_order] as const)
    .sort(([leftId], [rightId]) => leftId.localeCompare(rightId));
  const left = snapshot(expected);
  const right = snapshot(current);
  return left.length === right.length && left.every(([id, sortOrder], index) =>
    right[index]?.[0] === id && right[index]?.[1] === sortOrder);
}

/**
 * Apply row updates sequentially and make a best-effort compensating rollback
 * if any write fails. This is deliberately not described as a transaction.
 */
export async function persistPromotionalOrderUpdates(
  updates: readonly PromotionalSortOrderUpdate[],
  writeSortOrder: (materialId: string, sortOrder: number) => Promise<boolean>,
): Promise<{ success: true } | { success: false; rolledBack: boolean }> {
  const attempted: PromotionalSortOrderUpdate[] = [];

  for (const update of updates) {
    // Include the current write before awaiting: a network error can leave its
    // result uncertain, so rollback must try to restore it too.
    attempted.push(update);
    try {
      if (!await writeSortOrder(update.id, update.nextSortOrder)) throw new Error("write failed");
    } catch {
      let rolledBack = true;
      for (const attemptedUpdate of attempted.reverse()) {
        try {
          if (!await writeSortOrder(attemptedUpdate.id, attemptedUpdate.previousSortOrder)) rolledBack = false;
        } catch {
          rolledBack = false;
        }
      }
      return { success: false, rolledBack };
    }
  }

  return { success: true };
}
