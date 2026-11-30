import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  ADMIN_COOKIE_NAME,
  adminCookieOptions,
  configuredAdminPassword,
  createAdminSessionToken,
  isValidAdminPassword,
} from "@/lib/admin-session";

export async function POST(request: Request) {
  const expectedPassword = configuredAdminPassword();
  if (!expectedPassword) {
    return NextResponse.json(
      { error: "Password admin belum dikonfigurasi di .env.local." },
      { status: 503 },
    );
  }

  const body = (await request.json().catch(() => null)) as { password?: unknown } | null;
  const candidate = typeof body?.password === "string" ? body.password : "";
  if (!isValidAdminPassword(candidate, expectedPassword)) {
    return NextResponse.json({ error: "Password tidak cocok." }, { status: 401 });
  }

  const cookieStore = await cookies();
  cookieStore.set(ADMIN_COOKIE_NAME, createAdminSessionToken(expectedPassword), adminCookieOptions);
  return NextResponse.json({ ok: true });
}

export async function DELETE() {
  const cookieStore = await cookies();
  cookieStore.delete(ADMIN_COOKIE_NAME);
  return NextResponse.json({ ok: true });
}
