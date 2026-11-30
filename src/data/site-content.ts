export type ProductContent = {
  id: string;
  title: string;
  description: string;
};

export type SiteContent = {
  brandName: string;
  collectionYear: string;
  homeHeadline: string;
  homeSubtitle: string;
  heroDescription: string;
  heroCtaLabel: string;
  heroTagline: string;
  collectionTitle: string;
  collectionDescription: string;
  aboutTitle: string;
  aboutDescription: string;
  footerTagline: string;
  products: ProductContent[];
};

// Seed values are inserted into SQLite the first time the site is opened.
export const DEFAULT_SITE_CONTENT: SiteContent = {
  brandName: "Abumma Desk Calendar",
  collectionYear: "2027",
  homeHeadline: "Make Every Day a Little More Meaningful.",
  homeSubtitle: "Abumma Desk Calendar",
  heroDescription:
    "Thoughtfully designed mini calendars to bring beauty, clarity, and inspiration to your everyday moments.",
  heroCtaLabel: "Explore Collection",
  heroTagline: "A fresh page, every single day.",
  collectionTitle: "Abumma Desk Calendar {year}",
  collectionDescription: "Ten designs. Twelve months. A year of possibilities.",
  aboutTitle: "Designed for Your Everyday.",
  aboutDescription:
    "A calendar can be more than a way to keep track. Abumma creates thoughtful little objects for the desk — bringing a sense of calm, a moment of beauty, and a gentle reminder to be here, in the day you are living.",
  footerTagline: "A little more meaning, in every day.",
  products: "abcdefghij".split("").map((letter) => ({
    id: `design-${letter}`,
    title: `Design ${letter.toUpperCase()}`,
    description: "A paper-stack calendar with a paper stand. The sheets and stand are Art Carton 260 GSM.",
  })),
};

export function brandWithYear(content: Pick<SiteContent, "brandName" | "collectionYear">) {
  return `${content.brandName.trim() || "Abumma Desk Calendar"} ${content.collectionYear || "2027"}`;
}

export function fillYear(value: string, year: string) {
  return value.replaceAll("{year}", year);
}

export function brandMark(brandName: string) {
  return brandName.trim().split(/\s+/)[0]?.toUpperCase() || "ABUMMA";
}
