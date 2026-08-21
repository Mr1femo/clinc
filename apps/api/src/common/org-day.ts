/**
 * Convert a calendar date in an IANA timezone to a UTC instant range [start, end).
 * Used so "today" and `date=YYYY-MM-DD` follow Organization.timezone (default Asia/Riyadh).
 */
export function startOfDayInTimeZone(ymd: string, timeZone: string): Date {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  let utc = Date.parse(`${ymd}T00:00:00.000Z`);
  for (let i = 0; i < 12; i++) {
    const parts = formatter.formatToParts(new Date(utc));
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
    const local = `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}:${get("second")}`;
    const diff = Date.parse(`${ymd}T00:00:00Z`) - Date.parse(`${local}Z`);
    utc += diff;
    if (diff === 0) break;
  }
  return new Date(utc);
}

export function addDaysYmd(ymd: string, days: number) {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function dayRangeInTimeZone(ymd: string, timeZone: string) {
  const start = startOfDayInTimeZone(ymd, timeZone);
  const end = startOfDayInTimeZone(addDaysYmd(ymd, 1), timeZone);
  return { start, end };
}

export function ymdInTimeZone(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")}`;
}
