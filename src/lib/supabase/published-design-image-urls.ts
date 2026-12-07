import "server-only";

import type {
  CalendarDesignRow,
  DesignMonthImagesRow,
  DesignPromotionalMaterialRow,
} from "@/lib/supabase/repository";
import { isPublishedDesignImagePath } from "@/lib/supabase/published-image-paths";
import { signPublishedImagePaths } from "@/lib/supabase/published-storage-signing";

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const UUID_RE = new RegExp(`^${UUID}$`, "i");
const MONTHS = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
] as const;

export type PublishedDesignImageUrls = {
  cover: string | null;
  months: Record<(typeof MONTHS)[number], string | null>;
  promotional: Record<string, string | null>;
};

/**
 * Sign watermark preview paths for all image slots of a published design.
 *
 * Uses preview columns exclusively for public signing:
 *   - cover_preview_path  (not cover_image_path)
 *   - {month}_preview_image_path  (not {month}_image_path)
 *   - material.preview_image_path  (not material.image_path)
 *
 * If a slot has no preview path the signed URL for that slot is null, and the
 * caller renders a placeholder. Original paths are never signed or exposed.
 */
export async function getPublishedDesignImageUrls(
  design: CalendarDesignRow,
  monthly: DesignMonthImagesRow | null,
  materials: DesignPromotionalMaterialRow[],
): Promise<PublishedDesignImageUrls> {
  const monthUrls = Object.fromEntries(MONTHS.map((month) => [month, null])) as PublishedDesignImageUrls["months"];
  const promotionalUrls: Record<string, string | null> = {};
  for (const material of materials) promotionalUrls[material.id] = null;
  const result: PublishedDesignImageUrls = { cover: null, months: monthUrls, promotional: promotionalUrls };
  if (design.status !== "published" || !UUID_RE.test(design.id)) return result;

  const pathToTarget = new Map<string, { kind: "cover" } | { kind: "month"; month: (typeof MONTHS)[number] } | { kind: "promotional"; id: string }>();

  // Cover — use preview path only, never original.
  const coverPath = design.cover_preview_path ?? null;
  if (coverPath && isPublishedDesignImagePath({ path: coverPath, designId: design.id, kind: "cover" })) {
    pathToTarget.set(coverPath, { kind: "cover" });
  }

  // Monthly — use {month}_preview_image_path only, never {month}_image_path.
  if (monthly?.design_id.toLowerCase() === design.id.toLowerCase()) {
    for (const month of MONTHS) {
      const path = monthly[`${month}_preview_image_path`] ?? null;
      if (path && isPublishedDesignImagePath({ path, designId: design.id, kind: "month", month })) {
        pathToTarget.set(path, { kind: "month", month });
      }
    }
  }

  // Promotional — use preview_image_path only, never image_path.
  for (const material of materials) {
    const path = material.preview_image_path ?? null;
    if (
      path &&
      material.design_id.toLowerCase() === design.id.toLowerCase() &&
      isPublishedDesignImagePath({ path, designId: design.id, kind: "promotional" })
    ) {
      pathToTarget.set(path, { kind: "promotional", id: material.id });
    }
  }

  const paths = [...pathToTarget.keys()];
  if (!paths.length) return result;

  const signedByPath = await signPublishedImagePaths(paths);
  for (const [path, target] of pathToTarget) {
    const signedUrl = signedByPath[path];
    if (!signedUrl) continue;
    if (target.kind === "cover") result.cover = signedUrl;
    else if (target.kind === "month") result.months[target.month] = signedUrl;
    else result.promotional[target.id] = signedUrl;
  }

  return result;
}
