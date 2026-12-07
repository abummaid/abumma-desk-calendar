import { NextResponse } from "next/server";
import { requireAdminApiClient } from "@/lib/supabase/admin-api";
import { isAdditionalCalendarMonth } from "@/lib/calendar-months";
import { removeUnreferencedMonthUpload } from "@/lib/supabase/admin-repository";
import { isDesignUuid } from "@/lib/supabase/admin-validation";

const ASSET_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp|avif)$/i;

export async function POST(request: Request, context: { params: Promise<{ id: string; month: string }> }) {
  const authorization = await requireAdminApiClient();
  if (authorization.response) return authorization.response;

  const { id, month: rawMonth } = await context.params;
  if (!isDesignUuid(id) || !isAdditionalCalendarMonth(rawMonth)) {
    return NextResponse.json({ error: "ID desain atau bulan tidak valid." }, { status: 400 });
  }
  const month = rawMonth;

  const body: unknown = await request.json().catch(() => null);
  const path = body && typeof body === "object" && "path" in body ? body.path : null;
  const prefix = `designs/${id}/months/${month}/`;
  if (typeof path !== "string" || !path.startsWith(prefix) || !ASSET_PATTERN.test(path.slice(prefix.length))) {
    return NextResponse.json({ error: "Path gambar bulan ini tidak valid." }, { status: 400 });
  }

  try {
    const removed = await removeUnreferencedMonthUpload(authorization.client, id, month, path);
    return NextResponse.json({ removed });
  } catch {
    return NextResponse.json(
      { error: "File sementara dipertahankan karena pemakaiannya belum dapat dipastikan." },
      { status: 503 },
    );
  }
}
