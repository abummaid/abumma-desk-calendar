import { NextResponse } from "next/server";
import { adminApiError, requireAdminApiClient } from "@/lib/supabase/admin-api";
import {
  isStoragePathReferenced,
  readAdminDesign,
  removeUnreferencedCoverUpload,
  removeUnreferencedPreviewUpload,
  updateAdminDesignCoverPathAndPreview,
} from "@/lib/supabase/admin-repository";
import { validateStoredCalendarImage } from "@/lib/supabase/storage-image-validation";
import { generateAndUploadPreview } from "@/lib/supabase/preview-storage";
import { isDesignUuid } from "@/lib/supabase/admin-validation";

const BUCKET = "abumma-calendar-assets";
const SIGNED_URL_TTL_SECONDS = 300;
const COVER_UPLOAD_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp|avif)$/i;
type RouteContext = { params: Promise<{ id: string }> };

async function readId(context: RouteContext): Promise<string | null> {
  const { id } = await context.params;
  return isDesignUuid(id) ? id : null;
}

function pathBelongsToDesign(path: unknown, designId: string): path is string {
  if (typeof path !== "string") return false;
  const prefix = `designs/${designId}/cover/`;
  return path.startsWith(prefix) && COVER_UPLOAD_PATTERN.test(path.slice(prefix.length));
}

export async function GET(_request: Request, context: RouteContext) {
  const authorization = await requireAdminApiClient();
  if (authorization.response) return authorization.response;

  const id = await readId(context);
  if (!id) return NextResponse.json({ error: "ID desain tidak valid." }, { status: 400 });

  try {
    const design = await readAdminDesign(authorization.client, id);
    if (!design.cover_image_path) {
      return NextResponse.json(
        { coverImagePath: null, signedUrl: null },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    const { data, error } = await authorization.client.storage
      .from(BUCKET)
      .createSignedUrl(design.cover_image_path, SIGNED_URL_TTL_SECONDS);
    if (error || !data?.signedUrl) {
      return NextResponse.json({ error: "Preview cover belum dapat dimuat." }, { status: 404 });
    }

    return NextResponse.json(
      { coverImagePath: design.cover_image_path, signedUrl: data.signedUrl },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return adminApiError(error);
  }
}

export async function PUT(request: Request, context: RouteContext) {
  const authorization = await requireAdminApiClient();
  if (authorization.response) return authorization.response;

  const id = await readId(context);
  if (!id) return NextResponse.json({ error: "ID desain tidak valid." }, { status: 400 });

  const body: unknown = await request.json().catch(() => null);
  const path = body && typeof body === "object" && "path" in body ? body.path : null;
  if (!pathBelongsToDesign(path, id)) {
    return NextResponse.json({ error: "Path cover tidak valid." }, { status: 400 });
  }

  // Track new preview path so it can be cleaned up on failure.
  let previewPath: string | null = null;

  try {
    // Read current design to obtain the existing cover path for the
    // optimistic lock and later cleanup of the old preview.
    const existingDesign = await readAdminDesign(authorization.client, id);
    const oldOriginalPath = existingDesign.cover_image_path;
    const oldPreviewPath = existingDesign.cover_preview_path;

    const storage = authorization.client.storage.from(BUCKET);

    // Recheck size, extension, Storage MIME metadata and file signature on the
    // server before allowing the database to reference this object.
    if (!await validateStoredCalendarImage(storage, path)) {
      await removeUnreferencedCoverUpload(authorization.client, id, path).catch(() => false);
      return NextResponse.json({ error: "Ukuran atau format file cover tidak diizinkan." }, { status: 400 });
    }

    // Generate and upload the watermarked preview. If this fails, clean up
    // the original upload and return an error. Never fall back to the original.
    try {
      previewPath = await generateAndUploadPreview(storage, path);
    } catch (genError) {
      await removeUnreferencedCoverUpload(authorization.client, id, path).catch(() => false);
      console.warn("Cover preview generation failed, original upload cleaned up.", genError);
      return NextResponse.json({ error: "Gagal membuat preview cover. Coba unggah ulang." }, { status: 500 });
    }

    // Atomically write both original and preview paths. The optimistic lock on
    // oldOriginalPath prevents a concurrent replacement from being silently
    // overwritten — the second request will receive a 409.
    let design;
    try {
      design = await updateAdminDesignCoverPathAndPreview(
        authorization.client,
        id,
        path,
        previewPath,
        oldOriginalPath,
      );
    } catch (dbError) {
      // Database write failed — clean up both new files before surfacing the error.
      await removeUnreferencedCoverUpload(authorization.client, id, path).catch(() => false);
      await removeUnreferencedPreviewUpload(authorization.client, previewPath).catch(() => false);
      throw dbError;
    }

    // Database commit succeeded. Creating a short-lived URL for the admin
    // panel still uses the original (admin access is unrestricted by RLS).
    const { data: signedData, error: signedError } = await storage.createSignedUrl(path, SIGNED_URL_TTL_SECONDS);
    if (signedError || !signedData?.signedUrl) {
      // Not fatal — admin panel can refresh. The DB and Storage are consistent.
      console.warn("Cover signed URL could not be created after successful save.", signedError);
    }

    // Best-effort cleanup of old original and preview after the DB has been
    // updated. isStoragePathReferenced ensures nothing used by other rows is deleted.
    if (oldOriginalPath) {
      const oldOriginalReferenced = await isStoragePathReferenced(authorization.client, oldOriginalPath).catch(() => null);
      if (oldOriginalReferenced === false) {
        await authorization.client.storage.from(BUCKET).remove([oldOriginalPath]).catch(() => false);
      }
    }
    if (oldPreviewPath) {
      await removeUnreferencedPreviewUpload(authorization.client, oldPreviewPath).catch(() => false);
    }

    return NextResponse.json(
      { design, signedUrl: signedData?.signedUrl ?? null },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    // Catch-all: clean up new original and preview if they were uploaded but
    // the database write did not complete (or we can't be certain it did).
    await removeUnreferencedCoverUpload(authorization.client, id, path).catch(() => false);
    if (previewPath) {
      await removeUnreferencedPreviewUpload(authorization.client, previewPath).catch(() => false);
    }
    return adminApiError(error);
  }
}
