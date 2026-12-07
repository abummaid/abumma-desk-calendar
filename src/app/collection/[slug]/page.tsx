import Link from "next/link";
import type { Metadata } from "next";
import { connection } from "next/server";
import { cache, Suspense, type CSSProperties } from "react";
import { notFound } from "next/navigation";
import { DesignImageGallery, type DesignGalleryItem } from "@/components/design-image-gallery";
import { PublicSignedImage } from "@/components/public-signed-image";
import { getHomepageContent } from "@/lib/homepage-content";
import { getPublishedDesignImageUrls } from "@/lib/supabase/published-design-image-urls";
import {
  getPublishedDesignBySlug,
  getPublishedMonthImagesBySlug,
  listPublishedPromotionalMaterialsBySlug,
  type CalendarDesignRow,
  type DesignMonthImagesRow,
  type DesignPromotionalMaterialRow,
} from "@/lib/supabase/repository";
import styles from "./page.module.css";

type PageProps = { params: Promise<{ slug: string }> };
const MONTHS = [
  { key: "january", label: "January", number: "01" },
  { key: "february", label: "February", number: "02" },
  { key: "march", label: "March", number: "03" },
  { key: "april", label: "April", number: "04" },
  { key: "may", label: "May", number: "05" },
  { key: "june", label: "June", number: "06" },
  { key: "july", label: "July", number: "07" },
  { key: "august", label: "August", number: "08" },
  { key: "september", label: "September", number: "09" },
  { key: "october", label: "October", number: "10" },
  { key: "november", label: "November", number: "11" },
  { key: "december", label: "December", number: "12" },
] as const;

const readPublishedDesign = cache((slug: string) => getPublishedDesignBySlug(slug));

function metadataDescription(value: string, fallback: string): string {
  const description = value.trim() || fallback;
  return description.length > 160 ? `${description.slice(0, 157).trimEnd()}…` : description;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  await connection();
  const [{ slug }, content] = await Promise.all([params, getHomepageContent()]);
  try {
    const design = await readPublishedDesign(slug);
    if (!design) {
      return { title: `Design not found | ${content.brandName}`, description: content.brandName, robots: { index: false, follow: false } };
    }
    return {
      title: `${design.name} | ${content.brandName}`,
      description: metadataDescription(design.description, `${design.name} — ${content.brandName}`),
      // No canonical is emitted because the project has no configured public site URL.
    };
  } catch {
    return { title: content.brandName, description: content.brandName };
  }
}

function unavailableCopy() {
  return (
    <main className={styles.messagePage}>
      <Link className={styles.backLink} href="/#collection">← Back to collection</Link>
      <div className={styles.messageBox} role="alert">
        <p className={styles.eyebrow}>TEMPORARILY UNAVAILABLE</p>
        <h1>This design could not be loaded right now.</h1>
        <p>Please try again in a little while.</p>
      </div>
    </main>
  );
}

function DetailLoading() {
  return (
    <main className={styles.messagePage}>
      <div className={styles.messageBox} role="status" aria-live="polite">
        <p className={styles.eyebrow}>ABUMMA DESK CALENDAR</p>
        <h1>Preparing the design details</h1>
        <p>The published design is loading.</p>
      </div>
    </main>
  );
}

function safeHex(value: string, fallback: string): string {
  return /^#[\da-f]{6}$/i.test(value) ? value : fallback;
}

function buildMonthItems(
  monthly: DesignMonthImagesRow | null,
  urls: Record<(typeof MONTHS)[number]["key"], string | null>,
  designName: string,
): DesignGalleryItem[] {
  return MONTHS.map((month) => {
    const path = monthly?.[`${month.key}_image_path`];
    return {
      key: month.key,
      label: `${month.number} / ${month.label}`,
      alt: urls[month.key] ? `${designName} — ${month.label}` : path ? "Preview not available" : "No preview uploaded",
      src: urls[month.key],
    };
  });
}

function buildPromotionalItems(
  materials: DesignPromotionalMaterialRow[],
  urls: Record<string, string | null>,
): DesignGalleryItem[] {
  return materials.flatMap((material, index) => {
    const src = urls[material.id] ?? null;
    if (!src) return [];
    return [{
      key: material.id,
      label: `Image ${String(index + 1).padStart(2, "0")}`,
      alt: material.alt_text.trim() || `Promotional material ${index + 1}`,
      src,
    }];
  });
}

function DesignDetail({
  design,
  monthly,
  materials,
  content,
  urls,
}: {
  design: CalendarDesignRow;
  monthly: DesignMonthImagesRow | null;
  materials: DesignPromotionalMaterialRow[];
  content: Awaited<ReturnType<typeof getHomepageContent>>;
  urls: Awaited<ReturnType<typeof getPublishedDesignImageUrls>>;
}) {
  const monthItems = buildMonthItems(monthly, urls.months, design.name);
  const promotionalItems = buildPromotionalItems(materials, urls.promotional);
  const accent = safeHex(design.accent_color, "#a77c54");
  const paper = safeHex(design.paper_color, "#f6efe3");
  const themeStyle = { "--design-accent": accent, "--design-paper": paper } as CSSProperties;

  return (
    <>
      <header className={styles.header}>
        <Link className={styles.wordmark} href="/" aria-label={`${content.brandName} home`}>
          <span>{content.brandName}</span>
          <small>DESK CALENDAR · {content.collectionYear}</small>
        </Link>
        <nav aria-label="Main navigation" className={styles.headerNav}>
          <Link href="/">Home</Link>
          <Link href="/#collection">Collection</Link>
          <Link href="/#about">About</Link>
        </nav>
        <Link className={styles.headerCta} href="/#collection">Explore collection <span aria-hidden="true">↗</span></Link>
      </header>

      <main className={styles.page} style={themeStyle}>
        <nav className={styles.breadcrumb} aria-label="Breadcrumb">
          <Link href="/">Home</Link><span aria-hidden="true">/</span><Link href="/#collection">Collection</Link><span aria-hidden="true">/</span><span aria-current="page">{design.design_code}</span>
        </nav>

        <section className={styles.product} aria-labelledby="design-title">
          <div className={styles.coverFrame}>
            <PublicSignedImage
              src={urls.cover}
              alt={`${design.name} cover`}
              priority
              sizes="(max-width: 760px) 92vw, 50vw"
              fallback={(
                <div className={styles.coverPlaceholder} role="img" aria-label="Cover preview not available">
                  <span>{design.design_code}</span><i aria-hidden="true" />
                </div>
              )}
            />
            <span className={styles.coverCaption}>DESIGN STUDY · {content.collectionYear}</span>
          </div>

          <div className={styles.productCopy}>
            <p className={styles.eyebrow}>DESIGN {design.design_code}</p>
            <h1 id="design-title">{design.name}</h1>
            {design.description.trim() && <p className={styles.description}>{design.description}</p>}
            {(design.theme_name || accent || paper) && (
              <dl className={styles.details}>
                {design.theme_name && <div><dt>Theme</dt><dd>{design.theme_name}</dd></div>}
                <div><dt>Accent color</dt><dd><span className={styles.swatch} style={{ backgroundColor: accent }} aria-hidden="true" />{design.accent_color}</dd></div>
                <div><dt>Paper color</dt><dd><span className={`${styles.swatch} ${styles.paperSwatch}`} style={{ backgroundColor: paper }} aria-hidden="true" />{design.paper_color}</dd></div>
              </dl>
            )}
            <Link className={styles.darkLink} href="/#collection">Explore the collection <span aria-hidden="true">↗</span></Link>
          </div>
        </section>

        <section className={styles.monthSection} aria-labelledby="month-heading">
          <div className={styles.sectionHeading}>
            <div><p className={styles.eyebrow}>A YEAR IN VIEW</p><h2 id="month-heading">Twelve months, <em>one by one.</em></h2></div>
            <p>Monthly artwork for {design.name}.</p>
          </div>
          <DesignImageGallery items={monthItems} kind="months" />
        </section>

        {promotionalItems.length > 0 && (
          <section className={styles.promoSection} aria-labelledby="promo-heading">
            <div className={styles.sectionHeading}>
              <div><p className={styles.eyebrow}>A CLOSER LOOK</p><h2 id="promo-heading">More of the <em>design.</em></h2></div>
              <p>Promotional imagery for {design.name}.</p>
            </div>
            <DesignImageGallery items={promotionalItems} kind="promotional" />
          </section>
        )}
      </main>

      <footer className={styles.footer}>
        <Link href="/#collection">← Back to the collection</Link>
        <span>© {content.collectionYear} {content.brandName}</span>
        <Link href="/#home">Back to top ↑</Link>
      </footer>
    </>
  );
}

async function DesignDetailContent({ params }: PageProps) {
  await connection();
  const { slug } = await params;
  let design: CalendarDesignRow | null;
  try {
    design = await readPublishedDesign(slug);
  } catch {
    return unavailableCopy();
  }

  if (!design) notFound();

  let monthly: DesignMonthImagesRow | null;
  let materials: DesignPromotionalMaterialRow[];
  let content: Awaited<ReturnType<typeof getHomepageContent>>;
  let urls: Awaited<ReturnType<typeof getPublishedDesignImageUrls>>;
  try {
    [monthly, materials, content] = await Promise.all([
      getPublishedMonthImagesBySlug(slug),
      listPublishedPromotionalMaterialsBySlug(slug),
      getHomepageContent(),
    ]);
    urls = await getPublishedDesignImageUrls(design, monthly, materials);
  } catch {
    return unavailableCopy();
  }

  return <DesignDetail design={design} monthly={monthly} materials={materials} content={content} urls={urls} />;
}

export default function DesignDetailPage({ params }: PageProps) {
  return <Suspense fallback={<DetailLoading />}><DesignDetailContent params={params} /></Suspense>;
}
