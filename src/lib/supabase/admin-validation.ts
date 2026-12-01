import type { AdminDesignInput, AdminDesignStatus, AdminSiteContent } from "@/types/admin";

const SITE_TEXT_LIMITS: Record<keyof Omit<AdminSiteContent, "collectionYear">, number> = {
  brandName: 200,
  homeHeadline: 500,
  homeSubtitle: 300,
  heroDescription: 3000,
  heroCtaLabel: 100,
  heroTagline: 300,
  heroVisualIndex: 160,
  heroVisualCaption: 300,
  collectionEyebrow: 160,
  collectionTitle: 300,
  collectionDescription: 2000,
  collectionNote: 1000,
  aboutTitle: 300,
  aboutDescription: 3000,
  aboutCtaLabel: 100,
  aboutEyebrow: 200,
  calendarArtworkCaption: 300,
  calendarMaterialCaption: 300,
  navHomeLabel: 100,
  navCollectionLabel: 100,
  navAboutLabel: 100,
  designCtaLabel: 100,
  footerTagline: 300,
};

const DESIGN_FIELDS = [
  "design_code",
  "slug",
  "name",
  "description",
  "status",
  "sort_order",
  "theme_name",
  "accent_color",
  "paper_color",
] as const satisfies readonly (keyof AdminDesignInput)[];

type DesignField = (typeof DESIGN_FIELDS)[number];
type DesignDraft = Partial<AdminDesignInput>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseAdminSiteContent(value: unknown): AdminSiteContent | null {
  if (!isRecord(value)) return null;

  const expectedKeys = [...Object.keys(SITE_TEXT_LIMITS), "collectionYear"];
  if (expectedKeys.some((key) => typeof value[key] !== "string")) return null;

  const content = value as unknown as AdminSiteContent;
  if (!content.brandName.trim() || content.brandName.length > SITE_TEXT_LIMITS.brandName) return null;
  if (!/^\d{4}$/.test(content.collectionYear)) return null;

  const year = Number(content.collectionYear);
  if (year < 1900 || year > 9999) return null;

  for (const [field, maximumLength] of Object.entries(SITE_TEXT_LIMITS) as [keyof typeof SITE_TEXT_LIMITS, number][]) {
    if (content[field].length > maximumLength) return null;
  }

  return content;
}

function parseDesignField(field: DesignField, value: unknown): AdminDesignInput[DesignField] | undefined {
  switch (field) {
    case "design_code":
      if (typeof value !== "string") return undefined;
      {
        const normalized = value.trim().toUpperCase();
        return normalized.length <= 80 && /^[A-Z0-9][A-Z0-9 _-]*$/.test(normalized) ? normalized : undefined;
      }
    case "slug":
      if (typeof value !== "string") return undefined;
      {
        const normalized = value.trim().toLowerCase();
        return normalized.length <= 160 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(normalized) ? normalized : undefined;
      }
    case "name":
      return typeof value === "string" && value.trim().length > 0 && value.trim().length <= 200
        ? value.trim()
        : undefined;
    case "description":
      return typeof value === "string" && value.length <= 5000 ? value : undefined;
    case "status":
      return value === "draft" || value === "published" || value === "hidden" ? value satisfies AdminDesignStatus : undefined;
    case "sort_order":
      return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= 2_147_483_647
        ? value
        : undefined;
    case "theme_name":
      return typeof value === "string" && value.trim().length > 0 && value.trim().length <= 80
        ? value.trim()
        : undefined;
    case "accent_color":
    case "paper_color":
      return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value) ? value.toLowerCase() : undefined;
  }
}

export function parseAdminDesignInput(value: unknown): AdminDesignInput | null {
  if (!isRecord(value) || Object.keys(value).some((key) => !DESIGN_FIELDS.includes(key as DesignField))) return null;
  const parsed: DesignDraft = {};

  for (const field of DESIGN_FIELDS) {
    const result = parseDesignField(field, value[field]);
    if (result === undefined) return null;
    parsed[field] = result as never;
  }

  return parsed as AdminDesignInput;
}

export function parseAdminDesignPatch(value: unknown): Partial<AdminDesignInput> | null {
  if (!isRecord(value) || Object.keys(value).length === 0) return null;
  if (Object.keys(value).some((key) => !DESIGN_FIELDS.includes(key as DesignField))) return null;

  const parsed: DesignDraft = {};
  for (const field of DESIGN_FIELDS) {
    if (!(field in value)) continue;
    const result = parseDesignField(field, value[field]);
    if (result === undefined) return null;
    parsed[field] = result as never;
  }
  return parsed;
}

export function isDesignUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export function designHasAssets(input: {
  coverImagePath: string | null;
  monthlyImagePaths: readonly (string | null)[];
  promotionalMaterialCount: number;
}): boolean {
  return (input.coverImagePath?.trim() ?? "") !== "" ||
    input.monthlyImagePaths.some((path) => (path?.trim() ?? "") !== "") ||
    input.promotionalMaterialCount > 0;
}
