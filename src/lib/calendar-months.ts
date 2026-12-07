export const ADDITIONAL_CALENDAR_MONTHS = [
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

export type AdditionalCalendarMonth = (typeof ADDITIONAL_CALENDAR_MONTHS)[number]["key"];

const ADDITIONAL_MONTH_KEYS = new Set<string>(ADDITIONAL_CALENDAR_MONTHS.map(({ key }) => key));

export function isAdditionalCalendarMonth(month: string): month is AdditionalCalendarMonth {
  return ADDITIONAL_MONTH_KEYS.has(month);
}
