import Image from "next/image";
import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { DesignCard } from "@/components/design-card";
import { SiteHeader } from "@/components/site-header";
import { brandMark, brandWithYear, fillYear } from "@/data/site-content";
import {
  listPublishedDesigns,
  MAX_PUBLISHED_DESIGN_PAGE_SIZE,
  type CalendarDesignRow,
} from "@/lib/supabase/repository";
import {
  DEFAULT_HOMEPAGE_CONTENT,
  getHomepageContent,
  type HomepageContent,
} from "@/lib/homepage-content";
import { getPublishedCoverImageUrls } from "@/lib/supabase/public-cover-images";

type PublishedCatalogItem = {
  row: CalendarDesignRow;
  visual: {
    id: string;
    code: string;
    tone: string;
    accent: string;
    paper: string;
  };
  coverImageUrl: string | null;
};

type CatalogState = "loading" | "ready" | "empty" | "error";
const KNOWN_ARTWORK_TONES = new Set([
  "sand", "sage", "rose", "blue", "butter", "clay", "lilac", "olive", "coral", "stone",
]);

async function readPublishedCatalog(): Promise<PublishedCatalogItem[]> {
  const rows: CalendarDesignRow[] = [];
  let offset = 0;

  while (true) {
    const page = await listPublishedDesigns({ offset, pageSize: MAX_PUBLISHED_DESIGN_PAGE_SIZE });
    rows.push(...page);
    offset += page.length;
    if (page.length < MAX_PUBLISHED_DESIGN_PAGE_SIZE) break;
  }

  const coverUrls = await getPublishedCoverImageUrls(rows);
  return rows.map((row) => {
    const safeAccent = /^#[0-9a-f]{6}$/i.test(row.accent_color) ? row.accent_color : "#a77c54";
    const safePaper = /^#[0-9a-f]{6}$/i.test(row.paper_color) ? row.paper_color : "#f6efe3";

    return {
      row,
      visual: {
        id: row.id,
        code: row.design_code,
        tone: KNOWN_ARTWORK_TONES.has(row.theme_name) ? row.theme_name : "sand",
        accent: safeAccent,
        paper: safePaper,
      },
      coverImageUrl: coverUrls[row.id] ?? null,
    };
  });
}

function EditorialText({ value, emphasizedWords = 1 }: { value: string; emphasizedWords?: number }) {
  const words = value.trim().split(/\s+/).filter(Boolean);
  const splitAt = Math.max(0, words.length - emphasizedWords);
  const plainText = words.slice(0, splitAt).join(" ");
  const emphasizedText = words.slice(splitAt).join(" ");
  return <>{plainText}{plainText && emphasizedText ? " " : null}{emphasizedText && <em>{emphasizedText}</em>}</>;
}

function CatalogMessage({ state }: { state: Exclude<CatalogState, "ready"> }) {
  const message = {
    loading: {
      title: "Preparing the collection",
      description: "The published designs are loading.",
    },
    empty: {
      title: "No designs are published yet",
      description: "Please visit again soon to discover the collection.",
    },
    error: {
      title: "The collection is temporarily unavailable",
      description: "Refresh the page to try again later.",
    },
  }[state];

  return (
    <div
      role={state === "error" ? "alert" : "status"}
      aria-live="polite"
      style={{
        borderTop: "1px solid #ded7cc",
        borderBottom: "1px solid #ded7cc",
        padding: "34px 18px",
        textAlign: "center",
        color: "#625c53",
      }}
    >
      <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: 15 }}>{message.title}</p>
      <p style={{ margin: "8px 0 0", color: "#8b847b", fontSize: 12, lineHeight: 1.6 }}>{message.description}</p>
    </div>
  );
}

function HomepageSections({
  content,
  publishedDesigns,
  catalogState,
}: {
  content: HomepageContent;
  publishedDesigns: PublishedCatalogItem[];
  catalogState: CatalogState;
}) {
  const brand = brandWithYear(content);
  const collectionTitle = fillYear(content.collectionTitle.trim() || "Abumma Desk Calendar {year}", content.collectionYear);
  const titleWords = collectionTitle.trim().split(/\s+/).filter(Boolean);
  const aboutEyebrow = (content.aboutEyebrow || "A NOTE FROM {brand}")
    .replaceAll("{brand}", brandMark(content.brandName));

  return (
    <>
      <SiteHeader
        brandName={brand}
        brandMark={brandMark(content.brandName)}
        ctaLabel={content.heroCtaLabel || "Explore Collection"}
        navHomeLabel={content.navHomeLabel || "Home"}
        navCollectionLabel={content.navCollectionLabel || "Collection"}
        navAboutLabel={content.navAboutLabel || "About"}
      />
      <main id="home">
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero__copy">
            <p className="eyebrow hero__label"><span className="label-rule" /> {content.homeSubtitle || "Abumma Desk Calendar"} {content.collectionYear}</p>
            <h1 id="hero-title"><EditorialText value={content.homeHeadline || "Make Every Day a Little More Meaningful."} emphasizedWords={2} /></h1>
            <p className="hero__description">{content.heroDescription || "Thoughtfully designed for the everyday moments that matter."}</p>
            <a className="button button--dark" href="#collection">{content.heroCtaLabel || "Explore Collection"} <span aria-hidden="true">↗</span></a>
            <p className="hero__footnote">{content.heroTagline || "A little more meaning, in every day."}</p>
          </div>
          <figure className="hero__visual">
            <Image
              className="hero__photo"
              src="/abumma-desk-calendar-hero.png"
              alt={`${brand}: ${content.calendarArtworkCaption}; ${content.calendarMaterialCaption}.`}
              fill
              priority
              sizes="(max-width: 720px) calc(100vw - 44px), 48vw"
            />
            <span className="hero__visual-index">{content.heroVisualIndex || "NO. 01 — PRODUCT STUDY"}</span>
            <figcaption className="hero__visual-foot">{content.heroVisualCaption || "ART CARTON · 260 GSM · PAPER STAND"}</figcaption>
          </figure>
        </section>

        <section className="collection section-wrap" id="collection" aria-labelledby="collection-title">
          <div className="section-heading">
            <div>
              <p className="eyebrow section-heading__label"><span className="label-rule" /> {content.collectionEyebrow || "THE COLLECTION"}</p>
              <h2 id="collection-title">{titleWords.slice(0, -1).join(" ")}{titleWords.length > 1 ? " " : null}<em>{titleWords.at(-1)}</em></h2>
            </div>
            <div className="section-heading__aside">
              <p>{content.collectionDescription || "A year of possibilities, thoughtfully designed."}</p>
              <span className="collection-count">
                {catalogState === "ready" && publishedDesigns.length > 0
                  ? `01 — ${String(publishedDesigns.length).padStart(2, "0")}`
                  : catalogState === "empty" ? "00 — 00" : "— — —"}
              </span>
            </div>
          </div>
          <p className="collection-note">{content.collectionNote || "Visual concepts and working names — final designs to come."}</p>
          <div className="design-grid">
            {catalogState === "ready" && publishedDesigns.map(({ row, visual, coverImageUrl }) => (
              <DesignCard
                design={visual}
                title={row.name}
                description={row.description}
                brandName={content.brandName}
                year={content.collectionYear}
                ctaLabel={content.designCtaLabel || "View Design"}
                calendarMaterialCaption={content.calendarMaterialCaption}
                coverImageUrl={coverImageUrl}
                detailHref={row.slug.trim() ? `/collection/${encodeURIComponent(row.slug)}` : undefined}
                key={row.id}
              />
            ))}
          </div>
          {catalogState !== "ready" && <CatalogMessage state={catalogState} />}
        </section>

        <section className="about" id="about" aria-labelledby="about-title">
          <div className="about__ornament" aria-hidden="true"><span>{content.collectionYear}</span><i>✳</i></div>
          <div className="about__content">
            <p className="eyebrow"><span className="label-rule" /> {aboutEyebrow}</p>
            <h2 id="about-title"><EditorialText value={content.aboutTitle || "Designed for Your Everyday."} /></h2>
            <p className="about__description">{content.aboutDescription || "Thoughtfully made desk calendars for a calmer, more considered everyday."}</p>
            <a className="text-link text-link--dark" href="#collection">{content.aboutCtaLabel || "Discover the collection"} <span aria-hidden="true">↗</span></a>
          </div>
          <div className="about__art" aria-hidden="true"><div className="about__ring" /><div className="about__paper"><span>{(content.calendarMaterialCaption || "ART CARTON · 260 GSM").split(" · ")[0]}</span><strong>{(content.calendarMaterialCaption || "ART CARTON · 260 GSM").split(" · ").slice(1).join(" · ")}</strong><i>{brandMark(content.brandName)} · {content.collectionYear}</i></div></div>
        </section>
      </main>
      <footer className="site-footer">
        <a className="wordmark wordmark--footer" href="#home" aria-label={`${brand} home`}>
          <span className="wordmark__name">{brandMark(content.brandName)}</span>
          <span className="wordmark__edition">{brand}</span>
        </a>
        <p className="footer-note">{content.footerTagline || "A little more meaning, in every day."}</p>
        <nav className="footer-nav" aria-label="Footer navigation">
          <a href="#home">{content.navHomeLabel || "Home"}</a>
          <a href="#collection">{content.navCollectionLabel || "Collection"}</a>
          <a href="#about">{content.navAboutLabel || "About"}</a>
        </nav>
        <p className="copyright">© {content.collectionYear} {brandMark(content.brandName)}. ALL RIGHTS RESERVED.</p>
      </footer>
    </>
  );
}

async function loadHomepageView(): Promise<{
  content: HomepageContent;
  publishedDesigns: PublishedCatalogItem[];
  catalogState: CatalogState;
}> {
  const contentPromise = getHomepageContent();
  try {
    const [homepageContent, publishedDesigns] = await Promise.all([
      contentPromise,
      readPublishedCatalog(),
    ]);
    return {
      content: homepageContent,
      publishedDesigns,
      catalogState: publishedDesigns.length ? "ready" : "empty",
    };
  } catch {
    console.error("Published catalog could not be loaded from Supabase.");
    return {
      content: await contentPromise,
      publishedDesigns: [],
      catalogState: "error",
    };
  }
}

async function HomepageContent() {
  await connection();
  const view = await loadHomepageView();
  return <HomepageSections {...view} />;
}

export async function generateMetadata(): Promise<Metadata> {
  await connection();
  const content = await getHomepageContent();
  return {
    title: brandWithYear(content),
    description: content.heroDescription || "Thoughtfully designed for the everyday moments that matter.",
  };
}

export default function Home() {
  return (
    <Suspense fallback={<HomepageSections content={DEFAULT_HOMEPAGE_CONTENT} publishedDesigns={[]} catalogState="loading" />}>
      <HomepageContent />
    </Suspense>
  );
}
