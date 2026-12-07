import { NextResponse } from "next/server";
import { adminApiError, requireAdminApiClient } from "@/lib/supabase/admin-api";
import {
  createAdminPromotionalMaterialWithPreview,
  listAdminPromotionalMaterials,
  removeUnreferencedPromotionalUpload,
  removeUnreferencedPreviewUpload,
  readAdminDesign,
  updateAdminPromotionalMaterialSortOrder,
} from "@/lib/supabase/admin-repository";
import { validateStoredCalendarImage } from "@/lib/supabase/storage-image-validation";
import { generateAndUploadPreview } from "@/lib/supabase/preview-storage";
import { isDesignUuid } from "@/lib/supabase/admin-validation";
import { isValidPromotionalAltText, isValidPromotionalUploadPath } from "@/lib/promotional-upload-validation";
import {
  persistPromotionalOrderUpdates,
  planPromotionalMaterialMove,
  promotionalOrderSnapshotMatches,
} from "@/lib/promotional-ordering";

const BUCKET = "abumma-calendar-assets";
const SIGNED_URL_TTL_SECONDS = 300;
type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: RouteContext) {
  const authorization = await requireAdminApiClient();
  if (authorization.response) return authorization.response;

  const { id } = await context.params;
  if (!isDesignUuid(id)) {
    return NextResponse.json({ error: "ID desain tidak valid." }, { status: 400 });
  }

  try {
    await readAdminDesign(authorization.client, id);
    const materials = await listAdminPromotionalMaterials(authorization.client, id);
    const previews = await Promise.all(materials.map(async (material) => {
      try {
        const { data, error } = await authorization.client.storage
          .from(BUCKET)
          .createSignedUrl(material.image_path, SIGNED_URL_TTL_SECONDS);

        return {
          id: material.id,
          alt_text: material.alt_text,
          sort_order: material.sort_order,
          created_at: material.created_at,
          signedUrl: error ? null : data?.signedUrl ?? null,
          previewError: error || !data?.signedUrl ? "Preview gambar belum dapat dimuat." : null,
        };
      } catch {
        return {
          id: material.id,
          alt_text: material.alt_text,
          sort_order: material.sort_order,
          created_at: material.created_at,
          signedUrl: null,
          previewError: "Preview gambar belum dapat dimuat.",
        };
      }
    }));

    return NextResponse.json(
      { materials: previews },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return adminApiError(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  const authorization = await requireAdminApiClient();
  if (authorization.response) return authorization.response;

  const { id } = await context.params;
  if (!isDesignUuid(id)) {
    return NextResponse.json({ error: "ID desain tidak valid." }, { status: 400 });
  }

  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Path atau teks alternatif materi promosi tidak valid." }, { status: 400 });
  }
  const input = body as Record<string, unknown>;
  if (!isValidPromotionalUploadPath(input.path, id) || !isValidPromotionalAltText(input.altText)) {
    return NextResponse.json({ error: "Path atau teks alternatif materi promosi tidak valid." }, { status: 400 });
  }
  const path = input.path;
  const altText = input.altText.trim();

  let previewPath: string | null = null;

  try {
    await readAdminDesign(authorization.client, id);
    const storage = authorization.client.storage.from(BUCKET);
    if (!await validateStoredCalendarImage(storage, path)) {
      await removeUnreferencedPromotionalUpload(authorization.client, id, path).catch(() => false);
      return NextResponse.json({ error: "Ukuran atau format file materi promosi tidak diizinkan." }, { status: 400 });
    }

    // Generate preview before inserting the DB row. If generation fails,
    // clean up the original and return an error. Never fall back to original.
    try {
      previewPath = await generateAndUploadPreview(storage, path);
    } catch (genError) {
      await removeUnreferencedPromotionalUpload(authorization.client, id, path).catch(() => false);
      console.warn("Promotional preview generation failed, original upload cleaned up.", genError);
      return NextResponse.json({ error: "Gagal membuat preview materi promosi. Coba unggah ulang." }, { status: 500 });
    }

    // Insert with both image_path and preview_image_path in one statement.
    let material;
    try {
      material = await createAdminPromotionalMaterialWithPreview(authorization.client, {
        designId: id,
        imagePath: path,
        previewImagePath: previewPath,
        altText,
      });
    } catch (dbError) {
      await removeUnreferencedPromotionalUpload(authorization.client, id, path).catch(() => false);
      await removeUnreferencedPreviewUpload(authorization.client, previewPath).catch(() => false);
      throw dbError;
    }

    return NextResponse.json({ material }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    await removeUnreferencedPromotionalUpload(authorization.client, id, path).catch(() => false);
    if (previewPath) {
      await removeUnreferencedPreviewUpload(authorization.client, previewPath).catch(() => false);
    }
    return adminApiError(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const authorization = await requireAdminApiClient();
  if (authorization.response) return authorization.response;

  const { id } = await context.params;
  if (!isDesignUuid(id)) {
    return NextResponse.json({ error: "ID desain tidak valid." }, { status: 400 });
  }

  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Permintaan pengurutan tidak valid." }, { status: 400 });
  }
  const input = body as Record<string, unknown>;
  if (Object.keys(input).length !== 2 || typeof input.materialId !== "string" || !isDesignUuid(input.materialId)
    || (input.direction !== "up" && input.direction !== "down")) {
    return NextResponse.json({ error: "ID materi atau arah perpindahan tidak valid." }, { status: 400 });
  }
  const materialId = input.materialId;
  const direction = input.direction;

  try {
    await readAdminDesign(authorization.client, id);
    const materials = await listAdminPromotionalMaterials(authorization.client, id);
    const plan = planPromotionalMaterialMove(materials, id, materialId, direction);
    if (plan.status === "not-found") {
      return NextResponse.json({ error: "Materi promosi tidak ditemukan pada desain ini." }, { status: 404 });
    }
    if (plan.status === "invalid-order") {
      return NextResponse.json({ error: "Urutan tersimpan tidak valid. Muat ulang dan periksa data materi." }, { status: 409 });
    }
    if (plan.status === "boundary") {
      return NextResponse.json({ moved: false, order: plan.order }, { headers: { "Cache-Control": "no-store" } });
    }

    const latestMaterials = await listAdminPromotionalMaterials(authorization.client, id);
    if (!promotionalOrderSnapshotMatches(materials, latestMaterials, id)) {
      return NextResponse.json(
        { error: "Daftar materi berubah saat pengurutan dimulai. Muat ulang lalu coba lagi.", reloadRequired: true },
        { status: 409, headers: { "Cache-Control": "no-store" } },
      );
    }

    const result = await persistPromotionalOrderUpdates(
      plan.updates,
      (rowId, sortOrder) => updateAdminPromotionalMaterialSortOrder(
        authorization.client,
        id,
        rowId,
        sortOrder,
      ),
    );
    if (!result.success) {
      return NextResponse.json(
        {
          error: result.rolledBack
            ? "Urutan gagal disimpan. Perubahan yang sempat dilakukan sudah dikembalikan."
            : "Urutan hanya tersimpan sebagian. Muat ulang daftar untuk melihat urutan aktual.",
          rolledBack: result.rolledBack,
          reloadRequired: true,
        },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }

    return NextResponse.json(
      { moved: true, order: plan.order },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return adminApiError(error);
  }
}
