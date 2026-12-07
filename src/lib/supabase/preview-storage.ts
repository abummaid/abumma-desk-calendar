/**
 * Server-side helper: download an original image from Storage, generate a
 * watermarked preview, and upload the preview as a separate Storage object.
 *
 * This module is the single place where the watermark generator integrates
 * with Supabase Storage. No route or repository calls this module directly —
 * route handlers call generateAndUploadPreview() and receive the preview path
 * to store in the database.
 *
 * Rules enforced here:
 *   - The original Storage object is never modified.
 *   - The preview is always a separate object at a path containing /previews/.
 *   - On any failure, an error is thrown. The caller is responsible for
 *     cleaning up both the original and the preview upload if the database
 *     update subsequently fails.
 */

import "server-only";

import { randomUUID } from "node:crypto";
import type { AdminSupabaseClient } from "@/lib/supabase/admin";
import { generateWatermarkedPreview } from "@/lib/watermark";

type StorageBucketClient = ReturnType<AdminSupabaseClient["storage"]["from"]>;

const BUCKET = "abumma-calendar-assets";

/**
 * Derive the preview Storage path from an original path by inserting a
 * /previews/ segment before the filename and replacing the UUID with a
 * new unique UUID.
 *
 * Examples:
 *   designs/{id}/cover/{uuid}.webp          → designs/{id}/cover/previews/{newUuid}.webp
 *   designs/{id}/months/march/{uuid}.jpg    → designs/{id}/months/march/previews/{newUuid}.jpg
 *   designs/{id}/promotional/{uuid}.png     → designs/{id}/promotional/previews/{newUuid}.png
 */
function derivePreviewPath(originalPath: string): string {
  const lastSlash = originalPath.lastIndexOf("/");
  const directory = originalPath.slice(0, lastSlash);
  const filename = originalPath.slice(lastSlash + 1);
  const extension = filename.includes(".") ? filename.slice(filename.lastIndexOf(".")) : "";
  return `${directory}/previews/${randomUUID()}${extension}`;
}

/**
 * Download the original image from Storage, generate a watermarked preview
 * copy, and upload the preview to a new path derived from the original path.
 *
 * @param storage       A bucket client already scoped to "abumma-calendar-assets".
 * @param originalPath  Storage path of the original image (never modified).
 * @returns             The Storage path of the uploaded preview object.
 * @throws              An Error if download, generation, or upload fails.
 *                      The caller must clean up both the original and the
 *                      preview path if the subsequent database write fails.
 */
export async function generateAndUploadPreview(
  storage: StorageBucketClient,
  originalPath: string,
): Promise<string> {
  // ── Download the original ─────────────────────────────────────────────────

  const { data: infoData, error: infoError } = await storage.info(originalPath);
  if (infoError || !infoData) {
    throw new Error(
      `Preview generation failed: could not read metadata for original "${originalPath}".`,
    );
  }
  const mimeType = infoData.contentType ?? "";

  const { data: blob, error: downloadError } = await storage.download(originalPath);
  if (downloadError || !blob) {
    throw new Error(
      `Preview generation failed: could not download original "${originalPath}".`,
    );
  }

  const inputBuffer = Buffer.from(await blob.arrayBuffer());

  // ── Generate the watermarked preview ─────────────────────────────────────

  // generateWatermarkedPreview throws on any failure — no fallback to original.
  const { buffer: previewBuffer, mimeType: previewMimeType } =
    await generateWatermarkedPreview(inputBuffer, mimeType, originalPath);

  // ── Upload the preview ────────────────────────────────────────────────────

  const previewPath = derivePreviewPath(originalPath);

  const { error: uploadError } = await storage.upload(previewPath, previewBuffer, {
    contentType: previewMimeType,
    upsert: false,
  });

  if (uploadError) {
    throw new Error(
      `Preview generation failed: could not upload preview to "${previewPath}". ` +
      uploadError.message,
    );
  }

  return previewPath;
}

/**
 * Remove a preview Storage object from the bucket only after the caller has
 * already verified (via isStoragePathReferenced) that it is unreferenced.
 * This is a thin wrapper provided so routes do not need to import the bucket
 * name constant directly.
 */
export async function deleteStorageObject(
  client: AdminSupabaseClient,
  path: string,
): Promise<boolean> {
  const { error } = await client.storage.from(BUCKET).remove([path]);
  return !error;
}
