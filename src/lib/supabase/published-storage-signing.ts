import "server-only";

import { createClient as createSupabaseServerClient } from "@/lib/supabase/server";

export const PUBLISHED_IMAGE_SIGNED_URL_TTL_SECONDS = 300;
const BUCKET = "abumma-calendar-assets";

/** Batch sign paths already validated against published database rows. */
export async function signPublishedImagePaths(paths: string[]): Promise<Record<string, string>> {
  const uniquePaths = [...new Set(paths)];
  const signedByPath: Record<string, string> = {};
  if (uniquePaths.length === 0) return signedByPath;

  try {
    const supabase = await createSupabaseServerClient();
    const storage = supabase.storage.from(BUCKET);
    for (let start = 0; start < uniquePaths.length; start += 100) {
      const { data, error } = await storage.createSignedUrls(
        uniquePaths.slice(start, start + 100),
        PUBLISHED_IMAGE_SIGNED_URL_TTL_SECONDS,
      );
      if (error || !data) continue;
      for (const row of data) {
        if (row.path && row.signedUrl && !row.error) signedByPath[row.path] = row.signedUrl;
      }
    }
  } catch {
    // The caller renders placeholders. Do not log signed URLs or upstream details.
    console.warn("Published image previews could not be signed.");
  }

  return signedByPath;
}
