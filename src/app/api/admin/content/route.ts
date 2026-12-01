import { NextResponse } from "next/server";
import { adminApiError, requireAdminApiClient } from "@/lib/supabase/admin-api";
import { readAdminSiteContent, updateAdminSiteContent } from "@/lib/supabase/admin-repository";
import { parseAdminSiteContent } from "@/lib/supabase/admin-validation";

export async function GET() {
  const authorization = await requireAdminApiClient();
  if (authorization.response) return authorization.response;

  try {
    const content = await readAdminSiteContent(authorization.client);
    return NextResponse.json(content, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return adminApiError(error);
  }
}

export async function PUT(request: Request) {
  const authorization = await requireAdminApiClient();
  if (authorization.response) return authorization.response;

  const body: unknown = await request.json().catch(() => null);
  const content = parseAdminSiteContent(body);
  if (!content) {
    return NextResponse.json(
      { error: "Periksa kembali teks dan tahun koleksi (1900–9999)." },
      { status: 400 },
    );
  }

  try {
    await updateAdminSiteContent(authorization.client, content);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return adminApiError(error);
  }
}
