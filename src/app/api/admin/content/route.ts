import { cookies } from "next/headers";
import { revalidatePath, revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import type { SiteContent } from "@/data/site-content";
import { ADMIN_COOKIE_NAME, configuredAdminPassword, isValidAdminSession } from "@/lib/admin-session";
import { readSiteContent, writeSiteContent } from "@/lib/content-database";

function authorized(token: string | undefined) {
  return isValidAdminSession(token, configuredAdminPassword());
}

function isText(value: unknown, maximumLength: number) {
  return typeof value === "string" && value.length <= maximumLength;
}

function validateContent(value: unknown): value is SiteContent {
  if (!value || typeof value !== "object") return false;
  const content = value as Record<string, unknown>;
  const fields = [
    "brandName", "collectionYear", "homeHeadline", "homeSubtitle", "heroDescription",
    "heroCtaLabel", "heroTagline", "collectionTitle", "collectionDescription", "aboutTitle",
    "aboutDescription", "footerTagline",
  ];

  if (!fields.every((field) => isText(content[field], 3000))) return false;
  if (!String(content.brandName).trim() || !/^\d{4}$/.test(String(content.collectionYear))) return false;
  if (!Array.isArray(content.products) || content.products.length !== 10) return false;

  return content.products.every((item, index) => {
    if (!item || typeof item !== "object") return false;
    const product = item as Record<string, unknown>;
    return product.id === `design-${"abcdefghij"[index]}` &&
      isText(product.title, 160) && isText(product.description, 1200);
  });
}

export async function GET() {
  const cookieStore = await cookies();
  if (!authorized(cookieStore.get(ADMIN_COOKIE_NAME)?.value)) {
    return NextResponse.json({ error: "Sesi admin tidak aktif." }, { status: 401 });
  }
  return NextResponse.json(readSiteContent());
}

export async function PUT(request: Request) {
  const cookieStore = await cookies();
  if (!authorized(cookieStore.get(ADMIN_COOKIE_NAME)?.value)) {
    return NextResponse.json({ error: "Sesi admin tidak aktif." }, { status: 401 });
  }

  const body: unknown = await request.json().catch(() => null);
  if (!validateContent(body)) {
    return NextResponse.json({ error: "Periksa kembali kolom; tahun harus empat digit." }, { status: 400 });
  }

  writeSiteContent(body);
  revalidateTag("abumma-site-content", { expire: 0 });
  revalidatePath("/", "page");
  return NextResponse.json({ ok: true });
}
