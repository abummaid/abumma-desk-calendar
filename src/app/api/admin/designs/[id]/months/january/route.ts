import { NextResponse } from "next/server";
import { adminApiError, requireAdminApiClient } from "@/lib/supabase/admin-api";
import {
  isStoragePathReferenced,
  readAdminDesign,
  readAdminJanuaryImagePath,
  readAdminJanuaryPreviewPath,
  removeUnreferencedJanuaryUpload,
  removeUnreferencedPreviewUpload,
  updateAdminJanuaryImagePathAndPreview,
} from "@/lib/supabase/admin-repository";
import { isDesignUuid } from "@/lib/supabase/admin-validation";
import { validateStoredCalendarImage } from "@/lib/supabase/storage-image-validation";
import { generateAndUploadPreview } from "@/lib/supabase/preview-storage";

const BUCKET = "abumma-calendar-assets";
const SIGNED_URL_TTL_SECONDS = 300;
const ASSET_PATTERN = /^([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\.(jpg|png|webp|avif)$/i;
type RouteContext = { params: Promise<{ id: string }> };

async function readId(context: RouteContext): Promise<string | null> {
  const { id } = await context.params;
  return isDesignUuid(id) ? id : null;
}

function isJanuaryPath(path: unknown, designId: string): path is string {
  if (typeof path !== "string") return false;
  const prefix = `designs/${designId}/months/january/`;
  return path.startsWith(prefix) && ASSET_PATTERN.test(path.slice(prefix.length));
}

export async function GET(_request: Request, context: RouteContext) {
  const authorization = await requireAdminApiClient();
  if (authorization.response) return authorization.response;
  const id = await readId(context);
  if (!id) return NextResponse.json({ error: "ID desain tidak valid." }, { status: 400 });

  try {
    await readAdminDesign(authorization.client, id);
    const imagePath = await readAdminJanuaryImagePath(authorization.client, id);
    if (!imagePath) {
      return NextResponse.json({ imagePath: null, signedUrl: null }, { headers: { "Cache-Control": "no-store" } });
    }

    const { data, error } = await authorization.client.storage
      .from(BUCKET)
      .createSignedUrl(imagePath, SIGNED_URL_TTL_SECONDS);
    if (error || !data?.signedUrl) {
      return NextResponse.json({ error: "Preview gambar Januari belum dapat dimuat." }, { status: 404 });
    }
    return NextResponse.json(
      { imagePath, signedUrl: data.signedUrl },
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
  if (!isJanuaryPath(path, id)) {
    return NextResponse.json({ error: "Path gambar Januari tidak valid." }, { status: 400 });
  }

  let previewPath: string | null = null;

  try {
    await readAdminDesign(authorization.client, id);
    const oldOriginalPath = await readAdminJanuaryImagePath(authorization.client, id);
    const oldPreviewPath = await readAdminJanuaryPreviewPath(authorization.client, id);

    const storage = authorization.client.storage.from(BUCKET);
    if (!await validateStoredCalendarImage(storage, path)) {
      await removeUnreferencedJanuaryUpload(authorization.client, id, path).catch(() => false);
      return NextResponse.json({ error: "File Januari tidak valid atau tidak dapat diakses." }, { status: 400 });
    }

    try {
      previewPath = await generateAndUploadPreview(storage, path);
    } catch (genError) {
      await removeUnreferencedJanuaryUpload(authorization.client, id, path).catch(() => false);
      console.warn("January preview generation failed, original upload cleaned up.", genError);
      return NextResponse.json({ error: "Gagal membuat preview Januari. Coba unggah ulang." }, { status: 500 });
    }

    try {
      await updateAdminJanuaryImagePathAndPreview(
        authorization.client,
        id,
        path,
        previewPath,
        oldOriginalPath,
      );
    } catch (dbError) {
      await removeUnreferencedJanuaryUpload(authorization.client, id, path).catch(() => false);
      await removeUnreferencedPreviewUpload(authorization.client, previewPath).catch(() => false);
      throw dbError;
    }

    const { data: signedData, error: signedError } = await storage.createSignedUrl(path, SIGNED_URL_TTL_SECONDS);
    if (signedError || !signedData?.signedUrl) {
      console.warn("January signed URL could not be created after successful save.", signedError);
    }

    if (oldOriginalPath) {
      const oldRef = await isStoragePathReferenced(authorization.client, oldOriginalPath).catch(() => null);
      if (oldRef === false) {
        await authorization.client.storage.from(BUCKET).remove([oldOriginalPath]).catch(() => false);
      }
    }
    if (oldPreviewPath) {
      await removeUnreferencedPreviewUpload(authorization.client, oldPreviewPath).catch(() => false);
    }

    return NextResponse.json(
      { imagePath: path, signedUrl: signedData?.signedUrl ?? null },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    await removeUnreferencedJanuaryUpload(authorization.client, id, path).catch(() => false);
    if (previewPath) {
      await removeUnreferencedPreviewUpload(authorization.client, previewPath).catch(() => false);
    }
    return adminApiError(error);
  }
}
