import type { CSSProperties } from "react";
import type { CalendarDesign } from "@/data/collection";
import { brandMark } from "@/data/site-content";
import { PublicSignedImage } from "@/components/public-signed-image";

type CalendarArtworkProps = {
  design: CalendarDesign;
  brandName: string;
  year: string;
  calendarMaterialCaption?: string;
  coverImageUrl?: string | null;
  designName?: string;
};

const weekdays = ["M", "T", "W", "T", "F", "S", "S"];

function CalendarPlaceholder({ brandName, year, calendarMaterialCaption }: Pick<CalendarArtworkProps, "brandName" | "year" | "calendarMaterialCaption">) {
  const numericYear = Number(year) || 2027;
  const dayOffset = (new Date(numericYear, 0, 1).getDay() + 6) % 7;
  const dates = Array.from({ length: 42 }, (_, index) => index - dayOffset + 1);

  return (
    <>
      <div className="artwork__shadow" />
      <div className="product-object">
        <div className="paper-stand" aria-hidden="true">
          <span className="paper-stand__rear" />
          <span className="paper-stand__fold" />
          <span className="paper-stand__foot" />
          <span className="paper-stand__ledge" />
        </div>
        <div className="calendar-stack">
          <span className="calendar-stack__pages" />
          <span className="calendar-stack__pages calendar-stack__pages--back" />
          <div className="calendar-cover">
            <div className="calendar-cover__topline"><span>{brandMark(brandName)}</span><span>{year}</span></div>
            <div className="calendar-cover__month">January</div>
            <div className="calendar-cover__edition">JANUARY · {year}</div>
            <div className="calendar-grid" aria-hidden="true">
              {weekdays.map((day, index) => <span className="calendar-grid__day" key={`weekday-${index}`}>{day}</span>)}
              {dates.map((date, index) => (
                <span className={date === 15 ? "calendar-grid__date is-marked" : "calendar-grid__date"} key={`date-${index}`}>
                  {date > 0 && date <= 31 ? date : ""}
                </span>
              ))}
            </div>
            <div className="calendar-cover__foot"><span>{calendarMaterialCaption || "ART CARTON · 260 GSM"}</span><span>01 / 12</span></div>
          </div>
        </div>
      </div>
      <span className="artwork__caption">PAPER STACK · PAPER STAND</span>
    </>
  );
}

export function CalendarArtwork({ design, brandName, year, calendarMaterialCaption, coverImageUrl, designName }: CalendarArtworkProps) {
  return (
    <div
      className={`artwork artwork--${design.tone}`}
      style={{ "--art-accent": design.accent, "--art-paper": design.paper } as CSSProperties}
      role="img"
      aria-label={`${brandName} ${year}, ${designName || design.code} calendar preview`}
    >
      {coverImageUrl ? (
        <PublicSignedImage
          src={coverImageUrl}
          alt=""
          sizes="(max-width: 720px) 90vw, (max-width: 1050px) 44vw, 30vw"
          imageStyle={{ objectFit: "contain", padding: "16px" }}
          fallback={<CalendarPlaceholder brandName={brandName} year={year} calendarMaterialCaption={calendarMaterialCaption} />}
        />
      ) : (
        <CalendarPlaceholder brandName={brandName} year={year} calendarMaterialCaption={calendarMaterialCaption} />
      )}
    </div>
  );
}
