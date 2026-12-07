export type AdminSiteContent = {
  brandName: string;
  collectionYear: string;
  homeHeadline: string;
  homeSubtitle: string;
  heroDescription: string;
  heroCtaLabel: string;
  heroTagline: string;
  heroVisualIndex: string;
  heroVisualCaption: string;
  collectionEyebrow: string;
  collectionTitle: string;
  collectionDescription: string;
  collectionNote: string;
  aboutTitle: string;
  aboutDescription: string;
  aboutCtaLabel: string;
  aboutEyebrow: string;
  calendarArtworkCaption: string;
  calendarMaterialCaption: string;
  navHomeLabel: string;
  navCollectionLabel: string;
  navAboutLabel: string;
  designCtaLabel: string;
  footerTagline: string;
};

export type AdminDesignStatus = "draft" | "published" | "hidden";

export type AdminDesign = {
  id: string;
  design_code: string;
  slug: string;
  name: string;
  description: string;
  cover_image_path: string | null;
  cover_preview_path: string | null;
  status: AdminDesignStatus;
  sort_order: number;
  theme_name: string;
  accent_color: string;
  paper_color: string;
  created_at: string;
  updated_at: string;
};

export type AdminDesignInput = Omit<AdminDesign, "id" | "cover_image_path" | "cover_preview_path" | "created_at" | "updated_at">;
