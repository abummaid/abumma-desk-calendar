import "server-only";

import type { AdminSupabaseClient } from "@/lib/supabase/admin";
import { isValidStoredCalendarImage, MAX_CALENDAR_IMAGE_BYTES } from "@/lib/image-validation";

type StorageBucketClient = ReturnType<AdminSupabaseClient["storage"]["from"]>;

/** Validate an uploaded Storage object before the database references it. */
export async function validateStoredCalendarImage(
  storage: StorageBucketClient,
  path: string,
): Promise<boolean> {
  const { data: info, error: infoError } = await storage.info(path);
  if (infoError || !info || !info.size || info.size > MAX_CALENDAR_IMAGE_BYTES) return false;

  const { data: image, error: downloadError } = await storage.download(path);
  if (downloadError || !image || image.size !== info.size) return false;

  const signature = new Uint8Array(await image.slice(0, 32).arrayBuffer());
  return isValidStoredCalendarImage({
    path,
    contentType: info.contentType ?? "",
    size: image.size,
    signature,
  });
}
