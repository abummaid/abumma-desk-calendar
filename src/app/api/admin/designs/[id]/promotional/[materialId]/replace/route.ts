import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { adminApiError, requireAdminApiClient } from "@/lib/supabase/admin-api";
import { readAdminDesign, readAdminPromotionalMaterial } from "@/lib/supabase/admin-repository";
import { createPromotionalUploadPath, getPromotionalExtension, isValidPromotionalUploadPath, promotionalMaterialBelongsToDesign } from "@/lib/promotional-upload-validation";
import { isDesignUuid } from "@/lib/supabase/admin-validation";

type RouteContext = { params: Promise<{ id: string; materialId: string }> };

/** Return a server-generated, design-scoped unique path for direct browser Storage upload. */
export async function POST(request: Request, context: RouteContext) {
  const authorization = await requireAdminApiClient();
  if (authorization.response) return authorization.response;

  const { id, materialId } = await context.params;
  if (!isDesignUuid(id) || !isDesignUuid(materialId)) {
    return NextResponse.json({ error: "ID desain atau materi tidak valid." }, { status: 400 });
  }

  const body: unknown = await request.json().catch(() => null);
  const mimeType = body && typeof body === "object" && "mimeType" in body ? body.mimeType : null;
  const extension = getPromotionalExtension(mimeType);
  if (!extension) return NextResponse.json({ error: "Format gambar tidak didukung." }, { status: 400 });

  try {
    await readAdminDesign(authorization.client, id);
    const material = await readAdminPromotionalMaterial(authorization.client, id, materialId);
    if (!promotionalMaterialBelongsToDesign(material, id, materialId)) {
      return NextResponse.json({ error: "Materi promosi tidak ditemukan pada desain ini." }, { status: 404 });
    }

    const path = createPromotionalUploadPath(id, randomUUID(), extension);
    if (!isValidPromotionalUploadPath(path, id)) {
      return NextResponse.json({ error: "Path unggahan tidak dapat dibuat." }, { status: 500 });
    }

    return NextResponse.json({ path }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return adminApiError(error);
  }
}
