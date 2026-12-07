import "server-only";

import { createClient as createSupabaseServerClient } from "@/lib/supabase/server";

export type SiteContentRow = {
  id: number;
  brand_name: string;
  collection_year: number;
  hero_image_path: string | null;
  home_headline: string;
  home_subtitle: string;
  hero_description: string;
  hero_cta_label: string;
  hero_tagline: string;
  hero_visual_index: string;
  hero_visual_caption: string;
  collection_eyebrow: string;
  collection_title: string;
  collection_description: string;
  collection_note: string;
  about_title: string;
  about_description: string;
  about_cta_label: string;
  about_eyebrow: string;
  calendar_artwork_caption: string;
  calendar_material_caption: string;
  nav_home_label: string;
  nav_collection_label: string;
  nav_about_label: string;
  design_cta_label: string;
  footer_tagline: string;
  created_at: string;
  updated_at: string;
};

export type CalendarDesignRow = {
  id: string;
  design_code: string;
  slug: string;
  name: string;
  description: string;
  cover_image_path: string | null;
  cover_preview_path: string | null;
  status: "draft" | "published" | "hidden";
  sort_order: number;
  theme_name: string;
  accent_color: string;
  paper_color: string;
  created_at: string;
  updated_at: string;
};

export type DesignMonthImagesRow = {
  design_id: string;
  january_image_path: string | null;
  february_image_path: string | null;
  march_image_path: string | null;
  april_image_path: string | null;
  may_image_path: string | null;
  june_image_path: string | null;
  july_image_path: string | null;
  august_image_path: string | null;
  september_image_path: string | null;
  october_image_path: string | null;
  november_image_path: string | null;
  december_image_path: string | null;
  january_preview_image_path: string | null;
  february_preview_image_path: string | null;
  march_preview_image_path: string | null;
  april_preview_image_path: string | null;
  may_preview_image_path: string | null;
  june_preview_image_path: string | null;
  july_preview_image_path: string | null;
  august_preview_image_path: string | null;
  september_preview_image_path: string | null;
  october_preview_image_path: string | null;
  november_preview_image_path: string | null;
  december_preview_image_path: string | null;
  updated_at: string;
};

export type DesignPromotionalMaterialRow = {
  id: string;
  design_id: string;
  image_path: string;
  preview_image_path: string | null;
  alt_text: string;
  sort_order: number;
  created_at: string;
};

export class SupabaseRepositoryError extends Error {
  readonly operation: string;
  readonly code?: string;

  constructor(operation: string, message: string, code?: string) {
    super(`Supabase ${operation} failed: ${message}`);
    this.name = "SupabaseRepositoryError";
    this.operation = operation;
    this.code = code;
  }
}

function throwIfError(
  operation: string,
  error: { message: string; code?: string } | null,
): void {
  if (error) throw new SupabaseRepositoryError(operation, error.message, error.code);
}

const SITE_CONTENT_COLUMNS =
  "id, brand_name, collection_year, hero_image_path, home_headline, home_subtitle, hero_description, hero_cta_label, hero_tagline, hero_visual_index, hero_visual_caption, collection_eyebrow, collection_title, collection_description, collection_note, about_title, about_description, about_cta_label, about_eyebrow, calendar_artwork_caption, calendar_material_caption, nav_home_label, nav_collection_label, nav_about_label, design_cta_label, footer_tagline, created_at, updated_at";

const DESIGN_COLUMNS =
  "id, design_code, slug, name, description, cover_image_path, cover_preview_path, status, sort_order, theme_name, accent_color, paper_color, created_at, updated_at";

const MONTH_IMAGE_COLUMNS =
  "design_id, january_image_path, february_image_path, march_image_path, april_image_path, may_image_path, june_image_path, july_image_path, august_image_path, september_image_path, october_image_path, november_image_path, december_image_path, january_preview_image_path, february_preview_image_path, march_preview_image_path, april_preview_image_path, may_preview_image_path, june_preview_image_path, july_preview_image_path, august_preview_image_path, september_preview_image_path, october_preview_image_path, november_preview_image_path, december_preview_image_path, updated_at";

const PROMOTIONAL_MATERIAL_COLUMNS =
  "id, design_id, image_path, preview_image_path, alt_text, sort_order, created_at";

/** Read the editable public site copy. RLS allows public reads on this table. */
export async function getSiteContent(): Promise<SiteContentRow | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("site_content")
    .select(SITE_CONTENT_COLUMNS)
    .eq("id", 1)
    .maybeSingle()
    .overrideTypes<SiteContentRow | null, { merge: false }>();

  throwIfError("read site content", error);
  return data;
}

export type PublishedDesignPage = {
  /** Starting record; offsets are not capped, so pagination can reach any design. */
  offset?: number;
  /** Requested records per page. The maximum page size is 100. */
  pageSize?: number;
  /** @deprecated Use offset/pageSize instead. Kept for compatibility. */
  from?: number;
  /** @deprecated Use offset/pageSize instead. Inclusive end position. */
  to?: number;
};

export const MAX_PUBLISHED_DESIGN_PAGE_SIZE = 100;
const DEFAULT_PUBLISHED_DESIGN_PAGE_SIZE = 50;

/** Read one page of published designs; RLS remains active for this query. */
export async function listPublishedDesigns(
  page: PublishedDesignPage = {},
): Promise<CalendarDesignRow[]> {
  const hasOffsetPageSize = page.offset !== undefined || page.pageSize !== undefined;
  const hasLegacyRange = page.from !== undefined || page.to !== undefined;

  if (hasOffsetPageSize && hasLegacyRange) {
    throw new RangeError("Use offset/pageSize or from/to, not both pagination formats.");
  }

  const offset = page.offset ?? page.from ?? 0;
  const legacyEnd = page.to;
  const pageSize = page.pageSize ??
    (legacyEnd === undefined
      ? DEFAULT_PUBLISHED_DESIGN_PAGE_SIZE
      : legacyEnd - offset + 1);

  if (!Number.isSafeInteger(offset) || offset < 0) {
    throw new RangeError("Published design offset must be a non-negative safe integer.");
  }
  if (!Number.isSafeInteger(pageSize) || pageSize < 1) {
    throw new RangeError("Published design page size must be a positive safe integer.");
  }
  if (pageSize > MAX_PUBLISHED_DESIGN_PAGE_SIZE) {
    throw new RangeError(`Published design page size cannot exceed ${MAX_PUBLISHED_DESIGN_PAGE_SIZE}.`);
  }

  const end = offset + pageSize - 1;
  if (!Number.isSafeInteger(end)) {
    throw new RangeError("Published design page end must be a safe integer.");
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("calendar_designs")
    .select(DESIGN_COLUMNS)
    .eq("status", "published")
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true })
    .order("design_code", { ascending: true })
    .range(offset, end)
    .overrideTypes<CalendarDesignRow[], { merge: false }>();

  throwIfError("list published designs", error);
  return data ?? [];
}

async function findPublishedDesignBySlug(
  slug: string,
): Promise<CalendarDesignRow | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("calendar_designs")
    .select(DESIGN_COLUMNS)
    .eq("slug", slug)
    .eq("status", "published")
    .maybeSingle()
    .overrideTypes<CalendarDesignRow | null, { merge: false }>();

  throwIfError("read published design", error);
  return data;
}

/** Read a design by slug only when it is published and visible under RLS. */
export async function getPublishedDesignBySlug(
  slug: string,
): Promise<CalendarDesignRow | null> {
  return findPublishedDesignBySlug(slug);
}

/** Read the twelve monthly image slots for a published design slug. */
export async function getPublishedMonthImagesBySlug(
  slug: string,
): Promise<DesignMonthImagesRow | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("design_month_images")
    .select(`${MONTH_IMAGE_COLUMNS}, calendar_designs!inner(slug, status)`)
    .eq("calendar_designs.slug", slug)
    .eq("calendar_designs.status", "published")
    .maybeSingle()
    .overrideTypes<
      (DesignMonthImagesRow & {
        calendar_designs: { slug: string; status: CalendarDesignRow["status"] };
      }) | null,
      { merge: false }
    >();

  throwIfError("read monthly design images", error);
  if (!data) return null;

  return {
    design_id: data.design_id,
    january_image_path: data.january_image_path,
    february_image_path: data.february_image_path,
    march_image_path: data.march_image_path,
    april_image_path: data.april_image_path,
    may_image_path: data.may_image_path,
    june_image_path: data.june_image_path,
    july_image_path: data.july_image_path,
    august_image_path: data.august_image_path,
    september_image_path: data.september_image_path,
    october_image_path: data.october_image_path,
    november_image_path: data.november_image_path,
    december_image_path: data.december_image_path,
    january_preview_image_path: data.january_preview_image_path,
    february_preview_image_path: data.february_preview_image_path,
    march_preview_image_path: data.march_preview_image_path,
    april_preview_image_path: data.april_preview_image_path,
    may_preview_image_path: data.may_preview_image_path,
    june_preview_image_path: data.june_preview_image_path,
    july_preview_image_path: data.july_preview_image_path,
    august_preview_image_path: data.august_preview_image_path,
    september_preview_image_path: data.september_preview_image_path,
    october_preview_image_path: data.october_preview_image_path,
    november_preview_image_path: data.november_preview_image_path,
    december_preview_image_path: data.december_preview_image_path,
    updated_at: data.updated_at,
  };
}

/** Read promotional materials only when their parent design is published. */
export async function listPublishedPromotionalMaterialsBySlug(
  slug: string,
): Promise<DesignPromotionalMaterialRow[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("design_promotional_materials")
    .select(`${PROMOTIONAL_MATERIAL_COLUMNS}, calendar_designs!inner(slug, status)`)
    .eq("calendar_designs.slug", slug)
    .eq("calendar_designs.status", "published")
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true })
    .overrideTypes<
      Array<DesignPromotionalMaterialRow & {
        calendar_designs: { slug: string; status: CalendarDesignRow["status"] };
      }>,
      { merge: false }
    >();

  throwIfError("list published promotional materials", error);
  return (data ?? []).map((material) => ({
    id: material.id,
    design_id: material.design_id,
    image_path: material.image_path,
    preview_image_path: material.preview_image_path,
    alt_text: material.alt_text,
    sort_order: material.sort_order,
    created_at: material.created_at,
  }));
}
