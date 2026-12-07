import { NextResponse } from "next/server";
import { requireAdminApiClient } from "@/lib/supabase/admin-api";
import { removeUnreferencedCoverUpload } from "@/lib/supabase/admin-repository";
import { isDesignUuid } from "@/lib/supabase/admin-validation";

type RouteContext = { params: Promise<{ id: string }> };
const COVER_UPLOAD_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp|avif)$/i;

export async function POST(request: Request, context: RouteContext) {
  const authorization = await requireAdminApiClient();
  if (authorization.response) return authorization.response;

  const { id } = await context.params;
  if (!isDesignUuid(id)) return NextResponse.json({ error: "ID desain tidak valid." }, { status: 400 });

  const body: unknown = await request.json().catch(() => null);
  const path = body && typeof body === "object" && "path" in body ? body.path : null;
  const prefix = `designs/${id}/cover/`;
  if (typeof path !== "string" || !path.startsWith(prefix) || !COVER_UPLOAD_PATTERN.test(path.slice(prefix.length))) {
    return NextResponse.json({ error: "Path cover tidak valid." }, { status: 400 });
  }

  try {
    const removed = await removeUnreferencedCoverUpload(authorization.client, id, path);
    return NextResponse.json({ removed });
  } catch {
    return NextResponse.json({ error: "File sementara dipertahankan karena pemakaiannya belum dapat dipastikan." }, { status: 503 });
  }
}
