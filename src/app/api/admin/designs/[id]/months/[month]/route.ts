import { NextResponse } from "next/server";
import { adminApiError, requireAdminApiClient } from "@/lib/supabase/admin-api";
import {
  isStoragePathReferenced,
  readAdminDesign,
  readAdminMonthImagePath,
  readAdminMonthPreviewPath,
  removeUnreferencedMonthUpload,
  removeUnreferencedPreviewUpload,
  updateAdminMonthImagePathAndPreview,
} from "@/lib/supabase/admin-repository";
import { isAdditionalCalendarMonth, type AdditionalCalendarMonth } from "@/lib/calendar-months";
import { validateStoredCalendarImage } from "@/lib/supabase/storage-image-validation";
import { generateAndUploadPreview } from "@/lib/supabase/preview-storage";
import { isDesignUuid } from "@/lib/supabase/admin-validation";

const BUCKET = "abumma-calendar-assets";
const SIGNED_URL_TTL_SECONDS = 300;
const ASSET_PATTERN = /^([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\.(jpg|png|webp|avif)$/i;
type RouteContext = { params: Promise<{ id: string; month: string }> };

async function readRoute(context: RouteContext): Promise<{ id: string; month: AdditionalCalendarMonth } | null> {
  const { id, month } = await context.params;
  if (!isDesignUuid(id) || !isAdditionalCalendarMonth(month)) return null;
  return { id, month };
}

function isMonthPath(path: unknown, designId: string, month: AdditionalCalendarMonth): path is string {
  if (typeof path !== "string") return false;
  const prefix = `designs/${designId}/months/${month}/`;
  return path.startsWith(prefix) && ASSET_PATTERN.test(path.slice(prefix.length));
}

export async function GET(_request: Request, context: RouteContext) {
  const authorization = await requireAdminApiClient();
  if (authorization.response) return authorization.response;
  const route = await readRoute(context);
  if (!route) return NextResponse.json({ error: "ID desain atau bulan tidak valid." }, { status: 400 });

  try {
    await readAdminDesign(authorization.client, route.id);
    const imagePath = await readAdminMonthImagePath(authorization.client, route.id, route.month);
    if (!imagePath) {
      return NextResponse.json({ imagePath: null, signedUrl: null }, { headers: { "Cache-Control": "no-store" } });
    }

    const { data, error } = await authorization.client.storage
      .from(BUCKET)
      .createSignedUrl(imagePath, SIGNED_URL_TTL_SECONDS);
    if (error || !data?.signedUrl) {
      return NextResponse.json({ error: "Preview gambar bulan ini belum dapat dimuat." }, { status: 404 });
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
  const route = await readRoute(context);
  if (!route) return NextResponse.json({ error: "ID desain atau bulan tidak valid." }, { status: 400 });

  const body: unknown = await request.json().catch(() => null);
  const path = body && typeof body === "object" && "path" in body ? body.path : null;
  if (!isMonthPath(path, route.id, route.month)) {
    return NextResponse.json({ error: "Path gambar bulan ini tidak valid." }, { status: 400 });
  }

  let previewPath: string | null = null;

  try {
    await readAdminDesign(authorization.client, route.id);
    const oldOriginalPath = await readAdminMonthImagePath(authorization.client, route.id, route.month);
    const oldPreviewPath = await readAdminMonthPreviewPath(authorization.client, route.id, route.month);

    const storage = authorization.client.storage.from(BUCKET);
    if (!await validateStoredCalendarImage(storage, path)) {
      await removeUnreferencedMonthUpload(authorization.client, route.id, route.month, path).catch(() => false);
      return NextResponse.json({ error: "File gambar tidak valid atau tidak dapat diakses." }, { status: 400 });
    }

    try {
      previewPath = await generateAndUploadPreview(storage, path);
    } catch (genError) {
      await removeUnreferencedMonthUpload(authorization.client, route.id, route.month, path).catch(() => false);
      console.warn(`${route.month} preview generation failed, original upload cleaned up.`, genError);
      return NextResponse.json({ error: "Gagal membuat preview gambar bulan ini. Coba unggah ulang." }, { status: 500 });
    }

    try {
      await updateAdminMonthImagePathAndPreview(
        authorization.client,
        route.id,
        route.month,
        path,
        previewPath,
        oldOriginalPath,
      );
    } catch (dbError) {
      await removeUnreferencedMonthUpload(authorization.client, route.id, route.month, path).catch(() => false);
      await removeUnreferencedPreviewUpload(authorization.client, previewPath).catch(() => false);
      throw dbError;
    }

    const { data: signedData, error: signedError } = await storage.createSignedUrl(path, SIGNED_URL_TTL_SECONDS);
    if (signedError || !signedData?.signedUrl) {
      console.warn(`${route.month} signed URL could not be created after successful save.`, signedError);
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
    await removeUnreferencedMonthUpload(authorization.client, route.id, route.month, path).catch(() => false);
    if (previewPath) {
      await removeUnreferencedPreviewUpload(authorization.client, previewPath).catch(() => false);
    }
    return adminApiError(error);
  }
}
