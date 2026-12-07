import "server-only";

import type { CalendarDesignRow } from "@/lib/supabase/repository";
import { isPublishedDesignImagePath } from "@/lib/supabase/published-image-paths";
import { signPublishedImagePaths } from "@/lib/supabase/published-storage-signing";

/**
 * Sign the watermark preview cover for each published design.
 *
 * Uses cover_preview_path exclusively — the original cover_image_path is
 * never signed or served to the public. If a design has no preview path yet,
 * its entry in the returned map is null and the caller renders a placeholder.
 */
export async function getPublishedCoverImageUrls(
  designs: CalendarDesignRow[],
): Promise<Record<string, string | null>> {
  const urls: Record<string, string | null> = {};
  const pathToDesignId = new Map<string, string>();

  for (const design of designs) {
    urls[design.id] = null;
    // Use preview path only. Never fall back to cover_image_path (original).
    const path = design.cover_preview_path ?? null;
    if (design.status === "published" && path && isPublishedDesignImagePath({ path, designId: design.id, kind: "cover" })) {
      pathToDesignId.set(path, design.id);
    }
  }

  const signedByPath = await signPublishedImagePaths([...pathToDesignId.keys()]);
  for (const [path, designId] of pathToDesignId) urls[designId] = signedByPath[path] ?? null;

  return urls;
}
