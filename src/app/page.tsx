import Image from "next/image";
import { DesignCard } from "@/components/design-card";
import { SiteHeader } from "@/components/site-header";
import { calendarDesigns } from "@/data/collection";
import { brandMark, brandWithYear, fillYear } from "@/data/site-content";
import { readCachedSiteContent } from "@/lib/content-database";

function EditorialText({ value, emphasizedWords = 1 }: { value: string; emphasizedWords?: number }) {
  const words = value.trim().split(/\s+/).filter(Boolean);
  const splitAt = Math.max(0, words.length - emphasizedWords);
  const plainText = words.slice(0, splitAt).join(" ");
  const emphasizedText = words.slice(splitAt).join(" ");
  return <>{plainText}{plainText && emphasizedText ? " " : null}{emphasizedText && <em>{emphasizedText}</em>}</>;
}

async function HomepageContent() {
  const content = await readCachedSiteContent();
  const brand = brandWithYear(content);
  const collectionTitle = fillYear(content.collectionTitle || "Abumma Desk Calendar {year}", content.collectionYear);
  const titleWords = collectionTitle.trim().split(/\s+/);
  const designs = calendarDesigns.map((design, index) => {
    const product = content.products.find((item) => item.id === design.id);
    return {
      ...design,
      title: product?.title || design.code,
      description: product?.description || "Product details coming soon.",
      index,
    };
  });
  return (
    <>
      <SiteHeader brandName={brand} brandMark={brandMark(content.brandName)} ctaLabel={content.heroCtaLabel || "Explore Collection"} />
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
              alt={`${brand} calendar cards in a thick paper stack, supported by a folded cardstock stand.`}
              fill
              priority
              sizes="(max-width: 720px) calc(100vw - 44px), 48vw"
            />
            <span className="hero__visual-index">NO. 01 <span>—</span> PRODUCT STUDY</span>
            <figcaption className="hero__visual-foot">ART CARTON · 260 GSM · PAPER STAND</figcaption>
          </figure>
        </section>

        <section className="collection section-wrap" id="collection" aria-labelledby="collection-title">
          <div className="section-heading">
            <div>
              <p className="eyebrow section-heading__label"><span className="label-rule" /> THE COLLECTION</p>
              <h2 id="collection-title">{titleWords.slice(0, -1).join(" ")}{titleWords.length > 1 ? " " : null}<em>{titleWords.at(-1)}</em></h2>
            </div>
            <div className="section-heading__aside">
              <p>{content.collectionDescription || "A year of possibilities, thoughtfully designed."}</p>
              <span className="collection-count">01 <i>—</i> 10</span>
            </div>
          </div>
          <p className="collection-note">Visual concepts and working names — final designs to come.</p>
          <div className="design-grid">
            {designs.map((design) => (
              <DesignCard
                design={design}
                title={design.title}
                description={design.description}
                index={design.index}
                brandName={content.brandName}
                year={content.collectionYear}
                ctaLabel="View Design"
                key={design.id}
              />
            ))}
          </div>
        </section>

        <section className="about" id="about" aria-labelledby="about-title">
          <div className="about__ornament" aria-hidden="true"><span>{content.collectionYear}</span><i>✳</i></div>
          <div className="about__content">
            <p className="eyebrow"><span className="label-rule" /> A NOTE FROM {brandMark(content.brandName)}</p>
            <h2 id="about-title"><EditorialText value={content.aboutTitle || "Designed for Your Everyday."} /></h2>
            <p className="about__description">{content.aboutDescription || "Thoughtfully made desk calendars for a calmer, more considered everyday."}</p>
            <a className="text-link text-link--dark" href="#collection">{content.heroCtaLabel || "Discover the collection"} <span aria-hidden="true">↗</span></a>
          </div>
          <div className="about__art" aria-hidden="true"><div className="about__ring" /><div className="about__paper"><span>ART CARTON</span><strong>260 GSM</strong><i>{brandMark(content.brandName)} · {content.collectionYear}</i></div></div>
        </section>
      </main>
      <footer className="site-footer">
        <a className="wordmark wordmark--footer" href="#home" aria-label={`${brand} home`}>
          <span className="wordmark__name">{brandMark(content.brandName)}</span>
          <span className="wordmark__edition">{brand}</span>
        </a>
        <p className="footer-note">{content.footerTagline || "A little more meaning, in every day."}</p>
        <nav className="footer-nav" aria-label="Footer navigation">
          <a href="#home">Home</a><a href="#collection">Collection</a><a href="#about">About</a>
        </nav>
        <p className="copyright">© {content.collectionYear} {brandMark(content.brandName)}. ALL RIGHTS RESERVED.</p>
      </footer>
    </>
  );
}

export default async function Home() {
  return HomepageContent();
}
