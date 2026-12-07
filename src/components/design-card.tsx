import { CalendarArtwork } from "@/components/calendar-artwork";
import type { CalendarDesign } from "@/data/collection";

type DesignCardProps = {
  design: CalendarDesign;
  title: string;
  description: string;
  brandName: string;
  year: string;
  ctaLabel: string;
  calendarMaterialCaption?: string;
  coverImageUrl?: string | null;
  detailHref?: string;
};

export function DesignCard({ design, title, description, brandName, year, ctaLabel, calendarMaterialCaption, coverImageUrl, detailHref }: DesignCardProps) {
  return (
    <article className="design-card" id={design.id}>
      <CalendarArtwork design={design} brandName={brandName} year={year} calendarMaterialCaption={calendarMaterialCaption} coverImageUrl={coverImageUrl} designName={title} />
      <div className="design-card__meta">
        <div>
          <p className="eyebrow design-card__code">{design.code}</p>
          <h3>{title || design.code}</h3>
          {description && <p className="design-card__description">{description}</p>}
        </div>
        {detailHref ? (
          <a className="text-link" href={detailHref} aria-label={`${ctaLabel}: ${title}`}>
            {ctaLabel} <span aria-hidden="true">↗</span>
          </a>
        ) : (
          <span className="text-link" aria-disabled="true">{ctaLabel}</span>
        )}
      </div>
      <span className="design-card__anchor" id={`${design.id}-art`} aria-hidden="true" />
    </article>
  );
}
