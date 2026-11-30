import { CalendarArtwork } from "@/components/calendar-artwork";
import type { CalendarDesign } from "@/data/collection";

type DesignCardProps = {
  design: CalendarDesign;
  title: string;
  description: string;
  index: number;
  brandName: string;
  year: string;
  ctaLabel: string;
};

export function DesignCard({ design, title, description, index, brandName, year, ctaLabel }: DesignCardProps) {
  return (
    <article className="design-card" id={design.id}>
      <CalendarArtwork design={design} brandName={brandName} year={year} />
      <div className="design-card__meta">
        <div>
          <p className="eyebrow design-card__code">{design.code} <span>· CONCEPT {String(index + 1).padStart(2, "0")}</span></p>
          <h3>{title || design.code}</h3>
          <p className="design-card__description">{description || "Details coming soon."}</p>
        </div>
        <a className="text-link" href={`#${design.id}-art`} aria-label={`View ${design.code} preview`}>
          {ctaLabel} <span aria-hidden="true">↗</span>
        </a>
      </div>
      <span className="design-card__anchor" id={`${design.id}-art`} aria-hidden="true" />
    </article>
  );
}
