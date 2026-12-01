import { NextResponse } from "next/server";
import { adminApiError, requireAdminApiClient } from "@/lib/supabase/admin-api";
import { createAdminDesign, listAdminDesigns } from "@/lib/supabase/admin-repository";
import { parseAdminDesignInput } from "@/lib/supabase/admin-validation";

const DEFAULT_PAGE_SIZE = 25;

export async function GET(request: Request) {
  const authorization = await requireAdminApiClient();
  if (authorization.response) return authorization.response;

  const url = new URL(request.url);
  const offsetValue = url.searchParams.get("offset");
  const pageSizeValue = url.searchParams.get("pageSize");
  const offset = offsetValue === null || /^\d+$/.test(offsetValue) ? Number(offsetValue ?? 0) : Number.NaN;
  const pageSize = pageSizeValue === null || /^\d+$/.test(pageSizeValue)
    ? Number(pageSizeValue ?? DEFAULT_PAGE_SIZE)
    : Number.NaN;

  if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(pageSize)) {
    return NextResponse.json({ error: "Parameter halaman tidak valid." }, { status: 400 });
  }

  try {
    const result = await listAdminDesigns(authorization.client, offset, pageSize);
    return NextResponse.json(
      { ...result, offset, pageSize },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return adminApiError(error);
  }
}

export async function POST(request: Request) {
  const authorization = await requireAdminApiClient();
  if (authorization.response) return authorization.response;

  const body: unknown = await request.json().catch(() => null);
  const design = parseAdminDesignInput(body);
  if (!design) {
    return NextResponse.json({ error: "Periksa kode, slug, nama, status, urutan, tema, dan warna desain." }, { status: 400 });
  }

  try {
    const created = await createAdminDesign(authorization.client, design);
    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    return adminApiError(error);
  }
}
