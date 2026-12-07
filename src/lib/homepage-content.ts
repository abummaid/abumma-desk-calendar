import "server-only";

import { cache } from "react";
import type { SiteContent } from "@/data/site-content";
import { getSiteContent, type SiteContentRow } from "@/lib/supabase/repository";
import { getSupabaseEnvironmentIfConfigured } from "@/lib/supabase/env";

export type HomepageContent = Omit<SiteContent, "products"> & {
  heroVisualIndex: string;
  heroVisualCaption: string;
  collectionEyebrow: string;
  collectionNote: string;
  aboutCtaLabel: string;
  aboutEyebrow: string;
  calendarArtworkCaption: string;
  calendarMaterialCaption: string;
  navHomeLabel: string;
  navCollectionLabel: string;
  navAboutLabel: string;
  designCtaLabel: string;
};

export const DEFAULT_HOMEPAGE_CONTENT: HomepageContent = {
  brandName: "Abumma Desk Calendar",
  collectionYear: "2027",
  homeHeadline: "Make Every Day a Little More Meaningful.",
  homeSubtitle: "Abumma Desk Calendar",
  heroDescription: "Thoughtfully designed mini calendars to bring beauty, clarity, and inspiration to your everyday moments.",
  heroCtaLabel: "Explore Collection",
  heroTagline: "A fresh page, every single day.",
  collectionTitle: "Abumma Desk Calendar {year}",
  collectionDescription: "Twelve months. A year of possibilities.",
  aboutTitle: "Designed for Your Everyday.",
  aboutDescription: "A calendar can be more than a way to keep track. Abumma creates thoughtful little objects for the desk — bringing a sense of calm, a moment of beauty, and a gentle reminder to be here, in the day you are living.",
  footerTagline: "A little more meaning, in every day.",
  heroVisualIndex: "NO. 01 — PRODUCT STUDY",
  heroVisualCaption: "ART CARTON · 260 GSM · PAPER STAND",
  collectionEyebrow: "THE COLLECTION",
  collectionNote: "Visual concepts and working names — final designs to come.",
  aboutCtaLabel: "Discover the collection",
  aboutEyebrow: "A NOTE FROM {brand}",
  calendarArtworkCaption: "PAPER STACK · PAPER STAND",
  calendarMaterialCaption: "ART CARTON · 260 GSM",
  navHomeLabel: "Home",
  navCollectionLabel: "Collection",
  navAboutLabel: "About",
  designCtaLabel: "View Design",
};

function fromSupabase(row: SiteContentRow): HomepageContent {
  return {
    brandName: row.brand_name,
    collectionYear: String(row.collection_year),
    homeHeadline: row.home_headline,
    homeSubtitle: row.home_subtitle,
    heroDescription: row.hero_description,
    heroCtaLabel: row.hero_cta_label,
    heroTagline: row.hero_tagline,
    collectionTitle: row.collection_title,
    collectionDescription: row.collection_description,
    aboutTitle: row.about_title,
    aboutDescription: row.about_description,
    footerTagline: row.footer_tagline,
    heroVisualIndex: row.hero_visual_index,
    heroVisualCaption: row.hero_visual_caption,
    collectionEyebrow: row.collection_eyebrow,
    collectionNote: row.collection_note,
    aboutCtaLabel: row.about_cta_label,
    aboutEyebrow: row.about_eyebrow,
    calendarArtworkCaption: row.calendar_artwork_caption,
    calendarMaterialCaption: row.calendar_material_caption,
    navHomeLabel: row.nav_home_label,
    navCollectionLabel: row.nav_collection_label,
    navAboutLabel: row.nav_about_label,
    designCtaLabel: row.design_cta_label,
  };
}

/**
 * Read homepage copy from the public Supabase repository. The React cache
 * deduplicates the request when both page content and metadata ask for it.
 */
export const getHomepageContent = cache(async (): Promise<HomepageContent> => {
  try {
    if (!getSupabaseEnvironmentIfConfigured()) return DEFAULT_HOMEPAGE_CONTENT;

    const row = await getSiteContent();
    return row ? fromSupabase(row) : DEFAULT_HOMEPAGE_CONTENT;
  } catch {
    // Keep the public homepage usable without exposing upstream error details.
    console.error("Homepage copy could not be loaded from Supabase; using static defaults.");
    return DEFAULT_HOMEPAGE_CONTENT;
  }
});
