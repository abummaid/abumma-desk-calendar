import { NextResponse } from "next/server";
import { adminApiError, requireAdminApiClient } from "@/lib/supabase/admin-api";
import {
  deleteAdminDesign,
  readAdminDesign,
  updateAdminDesign,
} from "@/lib/supabase/admin-repository";
import { isDesignUuid, parseAdminDesignPatch } from "@/lib/supabase/admin-validation";

type RouteContext = { params: Promise<{ id: string }> };

async function readId(context: RouteContext): Promise<string | null> {
  const { id } = await context.params;
  return isDesignUuid(id) ? id : null;
}

export async function GET(_request: Request, context: RouteContext) {
  const authorization = await requireAdminApiClient();
  if (authorization.response) return authorization.response;

  const id = await readId(context);
  if (!id) return NextResponse.json({ error: "ID desain tidak valid." }, { status: 400 });

  try {
    const design = await readAdminDesign(authorization.client, id);
    return NextResponse.json(design, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return adminApiError(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const authorization = await requireAdminApiClient();
  if (authorization.response) return authorization.response;

  const id = await readId(context);
  if (!id) return NextResponse.json({ error: "ID desain tidak valid." }, { status: 400 });

  const body: unknown = await request.json().catch(() => null);
  const changes = parseAdminDesignPatch(body);
  if (!changes) {
    return NextResponse.json({ error: "Perubahan desain tidak valid atau tidak memiliki field yang dapat disimpan." }, { status: 400 });
  }

  try {
    const design = await updateAdminDesign(authorization.client, id, changes);
    return NextResponse.json(design);
  } catch (error) {
    return adminApiError(error);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const authorization = await requireAdminApiClient();
  if (authorization.response) return authorization.response;

  const id = await readId(context);
  if (!id) return NextResponse.json({ error: "ID desain tidak valid." }, { status: 400 });

  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || !("confirm" in body) || body.confirm !== true) {
    return NextResponse.json({ error: "Konfirmasi penghapusan wajib diberikan." }, { status: 400 });
  }

  try {
    await deleteAdminDesign(authorization.client, id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return adminApiError(error);
  }
}
