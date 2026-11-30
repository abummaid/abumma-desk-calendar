import type { CSSProperties } from "react";
import type { CalendarDesign } from "@/data/collection";
import { brandMark } from "@/data/site-content";

type CalendarArtworkProps = {
  design: CalendarDesign;
  brandName: string;
  year: string;
};

const weekdays = ["M", "T", "W", "T", "F", "S", "S"];

export function CalendarArtwork({ design, brandName, year }: CalendarArtworkProps) {
  const numericYear = Number(year) || 2027;
  const dayOffset = (new Date(numericYear, 0, 1).getDay() + 6) % 7;
  const dates = Array.from({ length: 42 }, (_, index) => index - dayOffset + 1);

  return (
    <div
      className={`artwork artwork--${design.tone}`}
      style={{ "--art-accent": design.accent, "--art-paper": design.paper } as CSSProperties}
      role="img"
      aria-label={`${brandName} ${year}, ${design.code} paper-stack calendar on a paper stand`}
    >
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
            <div className="calendar-cover__foot"><span>ART CARTON · 260 GSM</span><span>01 / 12</span></div>
          </div>
        </div>
      </div>
      <span className="artwork__caption">PAPER STACK · PAPER STAND</span>
    </div>
  );
}
