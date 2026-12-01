import "server-only";

import type { AdminDesign, AdminDesignInput, AdminSiteContent } from "@/types/admin";
import type { AdminSupabaseClient } from "@/lib/supabase/admin";
import { designHasAssets } from "@/lib/supabase/admin-validation";

export class AdminRepositoryError extends Error {
  readonly status: number;

  constructor(
    message: string,
    status: number,
  ) {
    super(message);
    this.name = "AdminRepositoryError";
    this.status = status;
  }
}

function throwDatabaseError(error: { code?: string; message: string; details?: string | null; constraint?: string }): never {
  if (error.code === "23505") {
    const conflictDetails = `${error.constraint ?? ""} ${error.details ?? ""} ${error.message}`.toLowerCase();
    if (conflictDetails.includes("design_code")) {
      throw new AdminRepositoryError("Kode desain sudah digunakan. Gunakan kode lain.", 409);
    }
    if (conflictDetails.includes("slug")) {
      throw new AdminRepositoryError("Slug URL sudah digunakan. Gunakan slug lain.", 409);
    }
    throw new AdminRepositoryError("Kode desain atau slug URL sudah digunakan.", 409);
  }

  throw new AdminRepositoryError("Data belum dapat diproses. Coba lagi sebentar.", 503);
}

export async function readAdminSiteContent(
  client: AdminSupabaseClient,
): Promise<AdminSiteContent> {
  const { data, error } = await client
    .from("site_content")
    .select("brand_name, collection_year, home_headline, home_subtitle, hero_description, hero_cta_label, hero_tagline, hero_visual_index, hero_visual_caption, collection_eyebrow, collection_title, collection_description, collection_note, about_title, about_description, about_cta_label, about_eyebrow, calendar_artwork_caption, calendar_material_caption, nav_home_label, nav_collection_label, nav_about_label, design_cta_label, footer_tagline")
    .eq("id", 1)
    .maybeSingle();

  if (error) throwDatabaseError(error);
  if (!data) throw new AdminRepositoryError("Konten website belum tersedia di Supabase.", 404);

  return {
    brandName: data.brand_name,
    collectionYear: String(data.collection_year),
    homeHeadline: data.home_headline,
    homeSubtitle: data.home_subtitle,
    heroDescription: data.hero_description,
    heroCtaLabel: data.hero_cta_label,
    heroTagline: data.hero_tagline,
    heroVisualIndex: data.hero_visual_index,
    heroVisualCaption: data.hero_visual_caption,
    collectionEyebrow: data.collection_eyebrow,
    collectionTitle: data.collection_title,
    collectionDescription: data.collection_description,
    collectionNote: data.collection_note,
    aboutTitle: data.about_title,
    aboutDescription: data.about_description,
    aboutCtaLabel: data.about_cta_label,
    aboutEyebrow: data.about_eyebrow,
    calendarArtworkCaption: data.calendar_artwork_caption,
    calendarMaterialCaption: data.calendar_material_caption,
    navHomeLabel: data.nav_home_label,
    navCollectionLabel: data.nav_collection_label,
    navAboutLabel: data.nav_about_label,
    designCtaLabel: data.design_cta_label,
    footerTagline: data.footer_tagline,
  };
}

export async function updateAdminSiteContent(
  client: AdminSupabaseClient,
  content: AdminSiteContent,
): Promise<void> {
  const { data, error } = await client
    .from("site_content")
    .update({
      brand_name: content.brandName,
      collection_year: Number(content.collectionYear),
      home_headline: content.homeHeadline,
      home_subtitle: content.homeSubtitle,
      hero_description: content.heroDescription,
      hero_cta_label: content.heroCtaLabel,
      hero_tagline: content.heroTagline,
      hero_visual_index: content.heroVisualIndex,
      hero_visual_caption: content.heroVisualCaption,
      collection_eyebrow: content.collectionEyebrow,
      collection_title: content.collectionTitle,
      collection_description: content.collectionDescription,
      collection_note: content.collectionNote,
      about_title: content.aboutTitle,
      about_description: content.aboutDescription,
      about_cta_label: content.aboutCtaLabel,
      about_eyebrow: content.aboutEyebrow,
      calendar_artwork_caption: content.calendarArtworkCaption,
      calendar_material_caption: content.calendarMaterialCaption,
      nav_home_label: content.navHomeLabel,
      nav_collection_label: content.navCollectionLabel,
      nav_about_label: content.navAboutLabel,
      design_cta_label: content.designCtaLabel,
      footer_tagline: content.footerTagline,
    })
    .eq("id", 1)
    .select("id")
    .maybeSingle();

  if (error) throwDatabaseError(error);
  if (!data) throw new AdminRepositoryError("Konten website tidak ditemukan.", 404);
}

export const ADMIN_DESIGN_PAGE_SIZE_MAX = 100;

export async function listAdminDesigns(
  client: AdminSupabaseClient,
  offset: number,
  pageSize: number,
): Promise<{ designs: AdminDesign[]; total: number }> {
  if (!Number.isSafeInteger(offset) || offset < 0) {
    throw new AdminRepositoryError("Offset halaman tidak valid.", 400);
  }
  if (!Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > ADMIN_DESIGN_PAGE_SIZE_MAX) {
    throw new AdminRepositoryError(`Ukuran halaman harus antara 1 dan ${ADMIN_DESIGN_PAGE_SIZE_MAX}.`, 400);
  }
  if (!Number.isSafeInteger(offset + pageSize - 1)) {
    throw new AdminRepositoryError("Rentang halaman desain tidak valid.", 400);
  }

  const { data, count, error } = await client
    .from("calendar_designs")
    .select("id, design_code, slug, name, description, cover_image_path, status, sort_order, theme_name, accent_color, paper_color, created_at, updated_at", { count: "exact" })
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true })
    .range(offset, offset + pageSize - 1);

  if (error) throwDatabaseError(error);
  return { designs: (data ?? []) as AdminDesign[], total: count ?? 0 };
}

export async function readAdminDesign(
  client: AdminSupabaseClient,
  id: string,
): Promise<AdminDesign> {
  const { data, error } = await client
    .from("calendar_designs")
    .select("id, design_code, slug, name, description, cover_image_path, status, sort_order, theme_name, accent_color, paper_color, created_at, updated_at")
    .eq("id", id)
    .maybeSingle();

  if (error) throwDatabaseError(error);
  if (!data) throw new AdminRepositoryError("Desain tidak ditemukan.", 404);
  return data as AdminDesign;
}

export async function createAdminDesign(
  client: AdminSupabaseClient,
  design: AdminDesignInput,
): Promise<AdminDesign> {
  const { data, error } = await client
    .from("calendar_designs")
    .insert(design)
    .select("id, design_code, slug, name, description, cover_image_path, status, sort_order, theme_name, accent_color, paper_color, created_at, updated_at")
    .single();

  if (error) throwDatabaseError(error);
  return data as AdminDesign;
}

export async function updateAdminDesign(
  client: AdminSupabaseClient,
  id: string,
  changes: Partial<AdminDesignInput>,
): Promise<AdminDesign> {
  const { data, error } = await client
    .from("calendar_designs")
    .update(changes)
    .eq("id", id)
    .select("id, design_code, slug, name, description, cover_image_path, status, sort_order, theme_name, accent_color, paper_color, created_at, updated_at")
    .maybeSingle();

  if (error) throwDatabaseError(error);
  if (!data) throw new AdminRepositoryError("Desain tidak ditemukan.", 404);
  return data as AdminDesign;
}

export async function deleteAdminDesign(
  client: AdminSupabaseClient,
  id: string,
): Promise<void> {
  const design = await readAdminDesign(client, id);
  const [monthlyResult, promotionalResult] = await Promise.all([
    client
      .from("design_month_images")
      .select("january_image_path, february_image_path, march_image_path, april_image_path, may_image_path, june_image_path, july_image_path, august_image_path, september_image_path, october_image_path, november_image_path, december_image_path")
      .eq("design_id", id)
      .maybeSingle(),
    client
      .from("design_promotional_materials")
      .select("id", { count: "exact", head: true })
      .eq("design_id", id),
  ]);

  if (monthlyResult.error) throwDatabaseError(monthlyResult.error);
  if (promotionalResult.error) throwDatabaseError(promotionalResult.error);

  const monthlyImages = monthlyResult.data ? Object.values(monthlyResult.data) as (string | null)[] : [];
  if (designHasAssets({
    coverImagePath: design.cover_image_path,
    monthlyImagePaths: monthlyImages,
    promotionalMaterialCount: promotionalResult.count ?? 0,
  })) {
    throw new AdminRepositoryError(
      "Desain memiliki gambar. Penghapusan dibatalkan; ubah statusnya menjadi hidden agar aset tetap aman.",
      409,
    );
  }

  const { data, error } = await client
    .from("calendar_designs")
    .delete()
    .eq("id", id)
    .select("id")
    .maybeSingle();

  if (error) throwDatabaseError(error);
  if (!data) throw new AdminRepositoryError("Desain tidak ditemukan atau sudah dihapus.", 404);
}
