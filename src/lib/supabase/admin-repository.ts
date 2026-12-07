import "server-only";

import type { AdminDesign, AdminDesignInput, AdminSiteContent } from "@/types/admin";
import type { AdditionalCalendarMonth } from "@/lib/calendar-months";
import type { AdminSupabaseClient } from "@/lib/supabase/admin";
import { designHasAssets } from "@/lib/supabase/admin-validation";
import {
  isValidPromotionalUploadPath,
  isRecentPromotionalUploadCandidate,
  mayRemoveUnreferencedStorageObject,
} from "@/lib/promotional-upload-validation";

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

export type AdminPromotionalMaterialRecord = {
  id: string;
  design_id: string;
  image_path: string;
  preview_image_path: string | null;
  alt_text: string;
  sort_order: number;
  created_at: string;
};

const ADDITIONAL_MONTH_IMAGE_COLUMNS: Record<AdditionalCalendarMonth, string> = {
  february: "february_image_path",
  march: "march_image_path",
  april: "april_image_path",
  may: "may_image_path",
  june: "june_image_path",
  july: "july_image_path",
  august: "august_image_path",
  september: "september_image_path",
  october: "october_image_path",
  november: "november_image_path",
  december: "december_image_path",
};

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
    .select("id, design_code, slug, name, description, cover_image_path, cover_preview_path, status, sort_order, theme_name, accent_color, paper_color, created_at, updated_at", { count: "exact" })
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
    .select("id, design_code, slug, name, description, cover_image_path, cover_preview_path, status, sort_order, theme_name, accent_color, paper_color, created_at, updated_at")
    .eq("id", id)
    .maybeSingle();

  if (error) throwDatabaseError(error);
  if (!data) throw new AdminRepositoryError("Desain tidak ditemukan.", 404);
  return data as AdminDesign;
}

export async function listAdminPromotionalMaterials(
  client: AdminSupabaseClient,
  designId: string,
): Promise<AdminPromotionalMaterialRecord[]> {
  const { data, error } = await client
    .from("design_promotional_materials")
    .select("id, design_id, image_path, preview_image_path, alt_text, sort_order, created_at")
    .eq("design_id", designId)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });

  if (error) throwDatabaseError(error);
  return (data ?? []) as AdminPromotionalMaterialRecord[];
}

export async function readAdminPromotionalMaterial(
  client: AdminSupabaseClient,
  designId: string,
  materialId: string,
  signal?: AbortSignal,
): Promise<AdminPromotionalMaterialRecord> {
  const query = client
    .from("design_promotional_materials")
    .select("id, design_id, image_path, preview_image_path, alt_text, sort_order, created_at")
    .eq("design_id", designId)
    .eq("id", materialId);
  const { data, error } = await (signal ? query.abortSignal(signal) : query).maybeSingle();

  if (error) throwDatabaseError(error);
  if (!data) throw new AdminRepositoryError("Materi promosi tidak ditemukan pada desain ini.", 404);
  return data as AdminPromotionalMaterialRecord;
}

export async function updateAdminPromotionalMaterialImagePath(
  client: AdminSupabaseClient,
  designId: string,
  materialId: string,
  expectedImagePath: string,
  imagePath: string,
): Promise<AdminPromotionalMaterialRecord> {
  const { data, error } = await client
    .from("design_promotional_materials")
    .update({ image_path: imagePath })
    .eq("design_id", designId)
    .eq("id", materialId)
    .eq("image_path", expectedImagePath)
    .select("id, design_id, image_path, preview_image_path, alt_text, sort_order, created_at")
    .maybeSingle();

  if (error) throwDatabaseError(error);
  if (!data) throw new AdminRepositoryError("Materi berubah saat penggantian dimulai. Muat ulang lalu coba lagi.", 409);
  return data as AdminPromotionalMaterialRecord;
}

export async function deleteAdminPromotionalMaterial(
  client: AdminSupabaseClient,
  designId: string,
  materialId: string,
  expectedImagePath: string,
  signal?: AbortSignal,
): Promise<AdminPromotionalMaterialRecord> {
  const query = client
    .from("design_promotional_materials")
    .delete()
    .eq("design_id", designId)
    .eq("id", materialId)
    .eq("image_path", expectedImagePath)
    .select("id, design_id, image_path, preview_image_path, alt_text, sort_order, created_at");
  const { data, error } = await (signal ? query.abortSignal(signal) : query).maybeSingle();

  if (error) throwDatabaseError(error);
  if (!data) throw new AdminRepositoryError("Materi berubah saat penghapusan dimulai. Muat ulang lalu coba lagi.", 409);
  return data as AdminPromotionalMaterialRecord;
}

export async function updateAdminPromotionalMaterialAltText(
  client: AdminSupabaseClient,
  designId: string,
  materialId: string,
  altText: string,
): Promise<AdminPromotionalMaterialRecord> {
  const { data, error } = await client
    .from("design_promotional_materials")
    .update({ alt_text: altText })
    .eq("design_id", designId)
    .eq("id", materialId)
    .select("id, design_id, image_path, preview_image_path, alt_text, sort_order, created_at")
    .maybeSingle();

  if (error) throwDatabaseError(error);
  if (!data) throw new AdminRepositoryError("Materi promosi tidak ditemukan pada desain ini.", 404);
  return data as AdminPromotionalMaterialRecord;
}

export async function updateAdminPromotionalMaterialSortOrder(
  client: AdminSupabaseClient,
  designId: string,
  materialId: string,
  sortOrder: number,
): Promise<boolean> {
  if (!Number.isSafeInteger(sortOrder) || sortOrder < 0 || sortOrder > 2_147_483_647) {
    throw new AdminRepositoryError("Urutan materi promosi tidak valid.", 400);
  }

  const { data, error } = await client
    .from("design_promotional_materials")
    .update({ sort_order: sortOrder })
    .eq("design_id", designId)
    .eq("id", materialId)
    .select("id")
    .maybeSingle();

  if (error) throwDatabaseError(error);
  if (!data) throw new AdminRepositoryError("Materi promosi tidak ditemukan pada desain ini.", 404);
  return true;
}

export async function createAdminPromotionalMaterial(
  client: AdminSupabaseClient,
  input: { designId: string; imagePath: string; altText: string },
): Promise<AdminPromotionalMaterialRecord> {
  const materials = await listAdminPromotionalMaterials(client, input.designId);
  const nextSortOrder = materials.reduce((highest, material) => Math.max(highest, material.sort_order), -1) + 1;
  if (!Number.isSafeInteger(nextSortOrder) || nextSortOrder > 2_147_483_647) {
    throw new AdminRepositoryError("Urutan materi promosi sudah mencapai batas yang didukung.", 409);
  }

  const { data, error } = await client
    .from("design_promotional_materials")
    .insert({
      design_id: input.designId,
      image_path: input.imagePath,
      alt_text: input.altText,
      sort_order: nextSortOrder,
    })
    .select("id, design_id, image_path, preview_image_path, alt_text, sort_order, created_at")
    .single();

  if (error) throwDatabaseError(error);
  return data as AdminPromotionalMaterialRecord;
}

export async function createAdminDesign(
  client: AdminSupabaseClient,
  design: AdminDesignInput,
): Promise<AdminDesign> {
  const { data, error } = await client
    .from("calendar_designs")
    .insert(design)
    .select("id, design_code, slug, name, description, cover_image_path, cover_preview_path, status, sort_order, theme_name, accent_color, paper_color, created_at, updated_at")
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
    .select("id, design_code, slug, name, description, cover_image_path, cover_preview_path, status, sort_order, theme_name, accent_color, paper_color, created_at, updated_at")
    .maybeSingle();

  if (error) throwDatabaseError(error);
  if (!data) throw new AdminRepositoryError("Desain tidak ditemukan.", 404);
  return data as AdminDesign;
}

export async function updateAdminDesignCoverPath(
  client: AdminSupabaseClient,
  id: string,
  path: string,
): Promise<AdminDesign> {
  const { data, error } = await client
    .from("calendar_designs")
    .update({ cover_image_path: path })
    .eq("id", id)
    .select("id, design_code, slug, name, description, cover_image_path, cover_preview_path, status, sort_order, theme_name, accent_color, paper_color, created_at, updated_at")
    .maybeSingle();

  if (error) throwDatabaseError(error);
  if (!data) throw new AdminRepositoryError("Desain tidak ditemukan.", 404);
  return data as AdminDesign;
}

export async function readAdminJanuaryImagePath(
  client: AdminSupabaseClient,
  designId: string,
): Promise<string | null> {
  const { data, error } = await client
    .from("design_month_images")
    .select("january_image_path")
    .eq("design_id", designId)
    .maybeSingle();

  if (error) throwDatabaseError(error);
  if (!data) throw new AdminRepositoryError("Slot gambar bulanan belum tersedia untuk desain ini.", 404);
  return data.january_image_path;
}

export async function updateAdminJanuaryImagePath(
  client: AdminSupabaseClient,
  designId: string,
  path: string,
): Promise<void> {
  const { data, error } = await client
    .from("design_month_images")
    .update({ january_image_path: path })
    .eq("design_id", designId)
    .select("design_id")
    .maybeSingle();

  if (error) throwDatabaseError(error);
  if (!data) throw new AdminRepositoryError("Slot gambar Januari belum tersedia untuk desain ini.", 404);
}

export async function readAdminMonthImagePath(
  client: AdminSupabaseClient,
  designId: string,
  month: AdditionalCalendarMonth,
): Promise<string | null> {
  const column = ADDITIONAL_MONTH_IMAGE_COLUMNS[month];
  const { data, error } = await client
    .from("design_month_images")
    .select(column)
    .eq("design_id", designId)
    .maybeSingle();

  if (error) throwDatabaseError(error);
  if (!data) throw new AdminRepositoryError("Slot gambar bulan ini belum tersedia untuk desain.", 404);
  // The requested column comes only from ADDITIONAL_MONTH_IMAGE_COLUMNS above.
  return (data as unknown as Record<string, string | null>)[column];
}

export async function updateAdminMonthImagePath(
  client: AdminSupabaseClient,
  designId: string,
  month: AdditionalCalendarMonth,
  path: string,
): Promise<void> {
  const column = ADDITIONAL_MONTH_IMAGE_COLUMNS[month];
  const { data, error } = await client
    .from("design_month_images")
    .update({ [column]: path })
    .eq("design_id", designId)
    .select("design_id")
    .maybeSingle();

  if (error) throwDatabaseError(error);
  if (!data) throw new AdminRepositoryError("Slot gambar bulan ini belum tersedia untuk desain.", 404);
}

// ============================================================
// Preview path helpers â€” Migration 002 columns
// ============================================================

const ADDITIONAL_MONTH_PREVIEW_COLUMNS: Record<AdditionalCalendarMonth, string> = {
  february: "february_preview_image_path",
  march:    "march_preview_image_path",
  april:    "april_preview_image_path",
  may:      "may_preview_image_path",
  june:     "june_preview_image_path",
  july:     "july_preview_image_path",
  august:   "august_preview_image_path",
  september:"september_preview_image_path",
  october:  "october_preview_image_path",
  november: "november_preview_image_path",
  december: "december_preview_image_path",
};

/** Read the cover preview path for a design. Returns null when no preview has been generated yet. */
export async function readAdminCoverPreviewPath(
  client: AdminSupabaseClient,
  designId: string,
): Promise<string | null> {
  const { data, error } = await client
    .from("calendar_designs")
    .select("cover_preview_path")
    .eq("id", designId)
    .maybeSingle();

  if (error) throwDatabaseError(error);
  if (!data) throw new AdminRepositoryError("Desain tidak ditemukan.", 404);
  return data.cover_preview_path;
}

/** Write the cover preview path after a watermarked copy has been generated and validated. */
export async function updateAdminCoverPreviewPath(
  client: AdminSupabaseClient,
  designId: string,
  previewPath: string,
): Promise<void> {
  const { data, error } = await client
    .from("calendar_designs")
    .update({ cover_preview_path: previewPath })
    .eq("id", designId)
    .select("id")
    .maybeSingle();

  if (error) throwDatabaseError(error);
  if (!data) throw new AdminRepositoryError("Desain tidak ditemukan.", 404);
}

/** Clear the cover preview path when the original cover is replaced, so a stale preview is never served. */
export async function clearAdminCoverPreviewPath(
  client: AdminSupabaseClient,
  designId: string,
): Promise<void> {
  const { data, error } = await client
    .from("calendar_designs")
    .update({ cover_preview_path: null })
    .eq("id", designId)
    .select("id")
    .maybeSingle();

  if (error) throwDatabaseError(error);
  if (!data) throw new AdminRepositoryError("Desain tidak ditemukan.", 404);
}

/** Read the January preview image path. Returns null when no preview has been generated yet. */
export async function readAdminJanuaryPreviewPath(
  client: AdminSupabaseClient,
  designId: string,
): Promise<string | null> {
  const { data, error } = await client
    .from("design_month_images")
    .select("january_preview_image_path")
    .eq("design_id", designId)
    .maybeSingle();

  if (error) throwDatabaseError(error);
  if (!data) throw new AdminRepositoryError("Slot gambar bulanan belum tersedia untuk desain ini.", 404);
  return data.january_preview_image_path;
}

/** Write the January preview image path after generation and validation. */
export async function updateAdminJanuaryPreviewPath(
  client: AdminSupabaseClient,
  designId: string,
  previewPath: string,
): Promise<void> {
  const { data, error } = await client
    .from("design_month_images")
    .update({ january_preview_image_path: previewPath })
    .eq("design_id", designId)
    .select("design_id")
    .maybeSingle();

  if (error) throwDatabaseError(error);
  if (!data) throw new AdminRepositoryError("Slot gambar Januari belum tersedia untuk desain ini.", 404);
}

/** Clear the January preview path when the original January image is replaced. */
export async function clearAdminJanuaryPreviewPath(
  client: AdminSupabaseClient,
  designId: string,
): Promise<void> {
  const { data, error } = await client
    .from("design_month_images")
    .update({ january_preview_image_path: null })
    .eq("design_id", designId)
    .select("design_id")
    .maybeSingle();

  if (error) throwDatabaseError(error);
  if (!data) throw new AdminRepositoryError("Slot gambar Januari belum tersedia untuk desain ini.", 404);
}

/** Read the preview path for a Februaryâ€“December month slot. Returns null when no preview exists. */
export async function readAdminMonthPreviewPath(
  client: AdminSupabaseClient,
  designId: string,
  month: AdditionalCalendarMonth,
): Promise<string | null> {
  const column = ADDITIONAL_MONTH_PREVIEW_COLUMNS[month];
  const { data, error } = await client
    .from("design_month_images")
    .select(column)
    .eq("design_id", designId)
    .maybeSingle();

  if (error) throwDatabaseError(error);
  if (!data) throw new AdminRepositoryError("Slot gambar bulan ini belum tersedia untuk desain.", 404);
  return (data as unknown as Record<string, string | null>)[column];
}

/** Write the preview path for a Februaryâ€“December month slot after generation and validation. */
export async function updateAdminMonthPreviewPath(
  client: AdminSupabaseClient,
  designId: string,
  month: AdditionalCalendarMonth,
  previewPath: string,
): Promise<void> {
  const column = ADDITIONAL_MONTH_PREVIEW_COLUMNS[month];
  const { data, error } = await client
    .from("design_month_images")
    .update({ [column]: previewPath })
    .eq("design_id", designId)
    .select("design_id")
    .maybeSingle();

  if (error) throwDatabaseError(error);
  if (!data) throw new AdminRepositoryError("Slot gambar bulan ini belum tersedia untuk desain.", 404);
}

/** Clear the preview path for a Februaryâ€“December month slot when the original is replaced. */
export async function clearAdminMonthPreviewPath(
  client: AdminSupabaseClient,
  designId: string,
  month: AdditionalCalendarMonth,
): Promise<void> {
  const column = ADDITIONAL_MONTH_PREVIEW_COLUMNS[month];
  const { data, error } = await client
    .from("design_month_images")
    .update({ [column]: null })
    .eq("design_id", designId)
    .select("design_id")
    .maybeSingle();

  if (error) throwDatabaseError(error);
  if (!data) throw new AdminRepositoryError("Slot gambar bulan ini belum tersedia untuk desain.", 404);
}

/** Read the preview path for a promotional material. Returns null when no preview exists. */
export async function readAdminPromotionalMaterialPreviewPath(
  client: AdminSupabaseClient,
  designId: string,
  materialId: string,
): Promise<string | null> {
  const { data, error } = await client
    .from("design_promotional_materials")
    .select("preview_image_path")
    .eq("design_id", designId)
    .eq("id", materialId)
    .maybeSingle();

  if (error) throwDatabaseError(error);
  if (!data) throw new AdminRepositoryError("Materi promosi tidak ditemukan pada desain ini.", 404);
  return data.preview_image_path;
}

/** Write the preview path for a promotional material after generation and validation. */
export async function updateAdminPromotionalMaterialPreviewPath(
  client: AdminSupabaseClient,
  designId: string,
  materialId: string,
  previewPath: string,
): Promise<void> {
  const { data, error } = await client
    .from("design_promotional_materials")
    .update({ preview_image_path: previewPath })
    .eq("design_id", designId)
    .eq("id", materialId)
    .select("id")
    .maybeSingle();

  if (error) throwDatabaseError(error);
  if (!data) throw new AdminRepositoryError("Materi promosi tidak ditemukan pada desain ini.", 404);
}

/** Clear the promotional material preview path when the original image is replaced. */
export async function clearAdminPromotionalMaterialPreviewPath(
  client: AdminSupabaseClient,
  designId: string,
  materialId: string,
): Promise<void> {
  const { data, error } = await client
    .from("design_promotional_materials")
    .update({ preview_image_path: null })
    .eq("design_id", designId)
    .eq("id", materialId)
    .select("id")
    .maybeSingle();

  if (error) throwDatabaseError(error);
  if (!data) throw new AdminRepositoryError("Materi promosi tidak ditemukan pada desain ini.", 404);
}

// ============================================================
// Atomic original + preview path update helpers (Stage 3)
// Each function writes both the original path and the preview
// path in a single UPDATE, preventing any window where the two
// columns are out of sync.
// ============================================================

/**
 * Atomically update cover_image_path and cover_preview_path.
 * Uses an optimistic lock on the expected current cover_image_path so that
 * a concurrent replacement request receives a 409 instead of silently
 * overwriting the other request's work.
 * Pass null for expectedOriginalPath to skip the optimistic lock (first upload).
 */
export async function updateAdminDesignCoverPathAndPreview(
  client: AdminSupabaseClient,
  id: string,
  newOriginalPath: string,
  newPreviewPath: string,
  expectedOriginalPath: string | null,
): Promise<AdminDesign> {
  let query = client
    .from("calendar_designs")
    .update({ cover_image_path: newOriginalPath, cover_preview_path: newPreviewPath })
    .eq("id", id);

  if (expectedOriginalPath !== null) {
    query = query.eq("cover_image_path", expectedOriginalPath);
  }

  const { data, error } = await query
    .select("id, design_code, slug, name, description, cover_image_path, cover_preview_path, status, sort_order, theme_name, accent_color, paper_color, created_at, updated_at")
    .maybeSingle();

  if (error) throwDatabaseError(error);
  if (!data) {
    throw new AdminRepositoryError(
      expectedOriginalPath !== null
        ? "Cover berubah saat penggantian dimulai. Muat ulang lalu coba lagi."
        : "Desain tidak ditemukan.",
      expectedOriginalPath !== null ? 409 : 404,
    );
  }
  return data as AdminDesign;
}

/**
 * Atomically update january_image_path and january_preview_image_path.
 * Uses an optimistic lock on the expected current january_image_path.
 * Pass null for expectedOriginalPath to skip the optimistic lock (first upload).
 */
export async function updateAdminJanuaryImagePathAndPreview(
  client: AdminSupabaseClient,
  designId: string,
  newOriginalPath: string,
  newPreviewPath: string,
  expectedOriginalPath: string | null,
): Promise<void> {
  let query = client
    .from("design_month_images")
    .update({ january_image_path: newOriginalPath, january_preview_image_path: newPreviewPath })
    .eq("design_id", designId);

  if (expectedOriginalPath !== null) {
    query = query.eq("january_image_path", expectedOriginalPath);
  }

  const { data, error } = await query.select("design_id").maybeSingle();

  if (error) throwDatabaseError(error);
  if (!data) {
    throw new AdminRepositoryError(
      expectedOriginalPath !== null
        ? "Gambar Januari berubah saat penggantian dimulai. Muat ulang lalu coba lagi."
        : "Slot gambar Januari belum tersedia untuk desain ini.",
      expectedOriginalPath !== null ? 409 : 404,
    );
  }
}

/**
 * Atomically update {month}_image_path and {month}_preview_image_path for
 * Februaryâ€“December. Uses an optimistic lock on the expected current value.
 * Pass null for expectedOriginalPath to skip the optimistic lock (first upload).
 */
export async function updateAdminMonthImagePathAndPreview(
  client: AdminSupabaseClient,
  designId: string,
  month: AdditionalCalendarMonth,
  newOriginalPath: string,
  newPreviewPath: string,
  expectedOriginalPath: string | null,
): Promise<void> {
  const originalColumn = ADDITIONAL_MONTH_IMAGE_COLUMNS[month];
  const previewColumn = ADDITIONAL_MONTH_PREVIEW_COLUMNS[month];

  let query = client
    .from("design_month_images")
    .update({ [originalColumn]: newOriginalPath, [previewColumn]: newPreviewPath })
    .eq("design_id", designId);

  if (expectedOriginalPath !== null) {
    query = query.eq(originalColumn, expectedOriginalPath);
  }

  const { data, error } = await query.select("design_id").maybeSingle();

  if (error) throwDatabaseError(error);
  if (!data) {
    throw new AdminRepositoryError(
      expectedOriginalPath !== null
        ? "Gambar bulan ini berubah saat penggantian dimulai. Muat ulang lalu coba lagi."
        : "Slot gambar bulan ini belum tersedia untuk desain.",
      expectedOriginalPath !== null ? 409 : 404,
    );
  }
}

/**
 * Atomically update image_path and preview_image_path for a promotional material.
 * Uses the existing optimistic lock on expectedImagePath (the old image_path).
 */
export async function updateAdminPromotionalMaterialImagePathAndPreview(
  client: AdminSupabaseClient,
  designId: string,
  materialId: string,
  expectedImagePath: string,
  newImagePath: string,
  newPreviewPath: string,
): Promise<AdminPromotionalMaterialRecord> {
  const { data, error } = await client
    .from("design_promotional_materials")
    .update({ image_path: newImagePath, preview_image_path: newPreviewPath })
    .eq("design_id", designId)
    .eq("id", materialId)
    .eq("image_path", expectedImagePath)
    .select("id, design_id, image_path, preview_image_path, alt_text, sort_order, created_at")
    .maybeSingle();

  if (error) throwDatabaseError(error);
  if (!data) throw new AdminRepositoryError("Materi berubah saat penggantian dimulai. Muat ulang lalu coba lagi.", 409);
  return data as AdminPromotionalMaterialRecord;
}

/**
 * Create a promotional material row with both image_path and preview_image_path
 * set in the same INSERT statement.
 */
export async function createAdminPromotionalMaterialWithPreview(
  client: AdminSupabaseClient,
  input: { designId: string; imagePath: string; previewImagePath: string; altText: string },
): Promise<AdminPromotionalMaterialRecord> {
  const materials = await listAdminPromotionalMaterials(client, input.designId);
  const nextSortOrder = materials.reduce((highest, material) => Math.max(highest, material.sort_order), -1) + 1;
  if (!Number.isSafeInteger(nextSortOrder) || nextSortOrder > 2_147_483_647) {
    throw new AdminRepositoryError("Urutan materi promosi sudah mencapai batas yang didukung.", 409);
  }

  const { data, error } = await client
    .from("design_promotional_materials")
    .insert({
      design_id: input.designId,
      image_path: input.imagePath,
      preview_image_path: input.previewImagePath,
      alt_text: input.altText,
      sort_order: nextSortOrder,
    })
    .select("id, design_id, image_path, preview_image_path, alt_text, sort_order, created_at")
    .single();

  if (error) throwDatabaseError(error);
  return data as AdminPromotionalMaterialRecord;
}

// ============================================================
// Preview Storage orphan cleanup helper (Stage 3)
// ============================================================

/**
 * Remove a preview Storage object only after proving it has no DB references.
 * Preview paths follow the pattern: designs/{id}/{area}/previews/{uuid}.{ext}
 * This function accepts any path under the bucket and relies entirely on
 * isStoragePathReferenced() to guard against accidental deletion.
 */
export async function removeUnreferencedPreviewUpload(
  client: AdminSupabaseClient,
  previewPath: string,
): Promise<boolean> {
  // Must be a path in our bucket structure
  if (!previewPath.startsWith("designs/") || !previewPath.includes("/previews/")) return false;

  const referenced = await isStoragePathReferenced(client, previewPath);
  if (referenced !== false) return false;

  const { error } = await client.storage.from("abumma-calendar-assets").remove([previewPath]);
  return !error;
}

/**
 * Returns true/false when every reference query succeeds, or null when usage
 * cannot be proven. Callers must only remove objects when the result is false.
 * Checks both original image columns and preview image columns from Migration 002.
 */
export async function isStoragePathReferenced(
  client: AdminSupabaseClient,
  path: string,
  signal?: AbortSignal,
): Promise<boolean | null> {
  const querySignal = signal ?? new AbortController().signal;
  const monthOriginalColumns = [
    "january_image_path", "february_image_path", "march_image_path", "april_image_path",
    "may_image_path", "june_image_path", "july_image_path", "august_image_path",
    "september_image_path", "october_image_path", "november_image_path", "december_image_path",
  ];
  const monthPreviewColumns = [
    "january_preview_image_path", "february_preview_image_path", "march_preview_image_path",
    "april_preview_image_path", "may_preview_image_path", "june_preview_image_path",
    "july_preview_image_path", "august_preview_image_path", "september_preview_image_path",
    "october_preview_image_path", "november_preview_image_path", "december_preview_image_path",
  ];
  const checks = await Promise.all([
    // Original reference checks (unchanged)
    client.from("site_content").select("id").eq("hero_image_path", path).limit(1).abortSignal(querySignal),
    client.from("calendar_designs").select("id").eq("cover_image_path", path).limit(1).abortSignal(querySignal),
    client.from("design_promotional_materials").select("id").eq("image_path", path).limit(1).abortSignal(querySignal),
    ...monthOriginalColumns.map((column) => client.from("design_month_images").select("design_id").eq(column, path).limit(1).abortSignal(querySignal)),
    // Preview reference checks (added by Migration 002)
    client.from("calendar_designs").select("id").eq("cover_preview_path", path).limit(1).abortSignal(querySignal),
    client.from("design_promotional_materials").select("id").eq("preview_image_path", path).limit(1).abortSignal(querySignal),
    ...monthPreviewColumns.map((column) => client.from("design_month_images").select("design_id").eq(column, path).limit(1).abortSignal(querySignal)),
  ]);

  if (checks.some((check) => check.error)) return null;
  return checks.some((check) => (check.data?.length ?? 0) > 0);
}

/** Remove only a newly-uploaded cover object after proving it has no DB refs. */
export async function removeUnreferencedCoverUpload(
  client: AdminSupabaseClient,
  designId: string,
  path: string,
): Promise<boolean> {
  if (!path.startsWith(`designs/${designId}/cover/`)) return false;

  const referenced = await isStoragePathReferenced(client, path);
  if (referenced !== false) return false;

  const { error } = await client.storage.from("abumma-calendar-assets").remove([path]);
  return !error;
}

/** Remove only a candidate January object after proving no table references it. */
export async function removeUnreferencedJanuaryUpload(
  client: AdminSupabaseClient,
  designId: string,
  path: string,
): Promise<boolean> {
  if (!path.startsWith(`designs/${designId}/months/january/`)) return false;

  const referenced = await isStoragePathReferenced(client, path);
  if (referenced !== false) return false;

  const { error } = await client.storage.from("abumma-calendar-assets").remove([path]);
  return !error;
}

/** Remove a candidate asset only after all database references have been checked. */
export async function removeUnreferencedMonthUpload(
  client: AdminSupabaseClient,
  designId: string,
  month: AdditionalCalendarMonth,
  path: string,
): Promise<boolean> {
  if (!path.startsWith(`designs/${designId}/months/${month}/`)) return false;

  const referenced = await isStoragePathReferenced(client, path);
  if (referenced !== false) return false;

  const { error } = await client.storage.from("abumma-calendar-assets").remove([path]);
  return !error;
}

/** Remove only a newly-uploaded promotional object after checking every DB reference. */
export async function removeUnreferencedPromotionalUpload(
  client: AdminSupabaseClient,
  designId: string,
  path: string,
): Promise<boolean> {
  if (!path.startsWith(`designs/${designId}/promotional/`)) return false;

  const storage = client.storage.from("abumma-calendar-assets");
  const { data: objectInfo, error: infoError } = await storage.info(path);
  if (infoError || !objectInfo || !isRecentPromotionalUploadCandidate(objectInfo.createdAt)) return false;

  const referenced = await isStoragePathReferenced(client, path);
  if (!mayRemoveUnreferencedStorageObject(referenced)) return false;

  const { error } = await storage.remove([path]);
  return !error;
}

/** Remove an existing promotional object only when every DB reference query succeeds and finds no use. */
export async function removeUnreferencedPromotionalObject(
  client: AdminSupabaseClient,
  designId: string,
  path: string,
): Promise<boolean> {
  if (!isValidPromotionalUploadPath(path, designId)) return false;

  const referenced = await isStoragePathReferenced(client, path);
  if (!mayRemoveUnreferencedStorageObject(referenced)) return false;

  const { error } = await client.storage.from("abumma-calendar-assets").remove([path]);
  return !error;
}

/** Delete only after the caller's single global reference check returned false. */
export async function removePromotionalObjectAfterReferenceCheck(
  client: AdminSupabaseClient,
  designId: string,
  path: string,
  referenceCheck: false,
): Promise<boolean> {
  if (referenceCheck !== false || !isValidPromotionalUploadPath(path, designId)) return false;
  const { error } = await client.storage.from("abumma-calendar-assets").remove([path]);
  return !error;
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
