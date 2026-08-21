import { BadRequestException } from "@nestjs/common";
import { addDaysYmd, dayRangeInTimeZone, ymdInTimeZone } from "../common/org-day";

export const REPORT_PRESETS = [
  "today",
  "yesterday",
  "this_week",
  "this_month",
  "last_month",
  "this_year",
  "custom",
] as const;

export type ReportPreset = (typeof REPORT_PRESETS)[number];

export type ResolvedReportRange = {
  preset: ReportPreset;
  timezone: string;
  fromYmd: string;
  toYmd: string;
  /** Inclusive calendar start (org-local) as UTC instant */
  from: Date;
  /** Exclusive calendar end (org-local) as UTC instant */
  to: Date;
};

function pad2(n: number) {
  return String(n).padStart(2, "0");
}

function ymdParts(ymd: string) {
  const [y, m, d] = ymd.split("-").map(Number);
  return { y, m, d };
}

/** Monday-based week start (YYYY-MM-DD) in the given timezone. */
export function startOfWeekYmd(ymd: string, timeZone: string): string {
  const { start } = dayRangeInTimeZone(ymd, timeZone);
  const dayName = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" }).format(start);
  const map: Record<string, number> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };
  const offset = map[dayName] ?? 0;
  return addDaysYmd(ymd, -offset);
}

function startOfMonthYmd(ymd: string) {
  const { y, m } = ymdParts(ymd);
  return `${y}-${pad2(m)}-01`;
}

function startOfYearYmd(ymd: string) {
  const { y } = ymdParts(ymd);
  return `${y}-01-01`;
}

function prevMonthStartYmd(ymd: string) {
  const { y, m } = ymdParts(ymd);
  if (m === 1) return `${y - 1}-12-01`;
  return `${y}-${pad2(m - 1)}-01`;
}

export function resolveReportRange(input: {
  timezone: string;
  preset?: string | null;
  from?: string | null;
  to?: string | null;
  now?: Date;
}): ResolvedReportRange {
  const timezone = input.timezone || "Asia/Riyadh";
  const now = input.now ?? new Date();
  const today = ymdInTimeZone(now, timezone);
  let preset = (input.preset || "today") as ReportPreset;
  if (!REPORT_PRESETS.includes(preset)) {
    throw new BadRequestException(`Invalid preset. Use one of: ${REPORT_PRESETS.join(", ")}`);
  }

  let fromYmd: string;
  let toYmdInclusive: string;

  switch (preset) {
    case "today":
      fromYmd = today;
      toYmdInclusive = today;
      break;
    case "yesterday":
      fromYmd = addDaysYmd(today, -1);
      toYmdInclusive = fromYmd;
      break;
    case "this_week":
      fromYmd = startOfWeekYmd(today, timezone);
      toYmdInclusive = today;
      break;
    case "this_month":
      fromYmd = startOfMonthYmd(today);
      toYmdInclusive = today;
      break;
    case "last_month": {
      const thisMonth = startOfMonthYmd(today);
      fromYmd = prevMonthStartYmd(today);
      toYmdInclusive = addDaysYmd(thisMonth, -1);
      break;
    }
    case "this_year":
      fromYmd = startOfYearYmd(today);
      toYmdInclusive = today;
      break;
    case "custom": {
      if (!input.from || !input.to) {
        throw new BadRequestException("custom range requires from and to (YYYY-MM-DD)");
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(input.from) || !/^\d{4}-\d{2}-\d{2}$/.test(input.to)) {
        throw new BadRequestException("from/to must be YYYY-MM-DD");
      }
      if (input.from > input.to) {
        throw new BadRequestException("from must be <= to");
      }
      fromYmd = input.from;
      toYmdInclusive = input.to;
      break;
    }
    default:
      throw new BadRequestException("Invalid preset");
  }

  const { start: from } = dayRangeInTimeZone(fromYmd, timezone);
  const { end: to } = dayRangeInTimeZone(toYmdInclusive, timezone);

  return { preset, timezone, fromYmd, toYmd: toYmdInclusive, from, to };
}

/** Previous period of equal calendar length (for growth %). */
export function previousEqualRange(range: ResolvedReportRange): { from: Date; to: Date; fromYmd: string; toYmd: string } {
  const days =
    Math.round(
      (dayRangeInTimeZone(range.toYmd, range.timezone).start.getTime() -
        dayRangeInTimeZone(range.fromYmd, range.timezone).start.getTime()) /
        86400000,
    ) + 1;
  const prevToYmd = addDaysYmd(range.fromYmd, -1);
  const prevFromYmd = addDaysYmd(prevToYmd, -(days - 1));
  const { start: from } = dayRangeInTimeZone(prevFromYmd, range.timezone);
  const { end: to } = dayRangeInTimeZone(prevToYmd, range.timezone);
  return { from, to, fromYmd: prevFromYmd, toYmd: prevToYmd };
}

export function rangePayload(range: ResolvedReportRange) {
  return {
    preset: range.preset,
    from: range.fromYmd,
    to: range.toYmd,
    fromInstant: range.from.toISOString(),
    toInstantExclusive: range.to.toISOString(),
    timezone: range.timezone,
  };
}
