import { resolveReportRange, startOfWeekYmd, previousEqualRange } from "./report-range";
import { dayRangeInTimeZone, ymdInTimeZone } from "../common/org-day";

describe("report-range (org timezone)", () => {
  const tz = "Asia/Riyadh";

  it("resolves today using organization timezone not server local", () => {
    // 2026-08-20 22:30 UTC = 2026-08-21 01:30 Asia/Riyadh
    const now = new Date("2026-08-20T22:30:00.000Z");
    const range = resolveReportRange({ timezone: tz, preset: "today", now });
    expect(range.fromYmd).toBe("2026-08-21");
    expect(range.toYmd).toBe("2026-08-21");
    expect(ymdInTimeZone(range.from, tz)).toBe("2026-08-21");
    // exclusive end is start of next org-local day
    expect(ymdInTimeZone(range.to, tz)).toBe("2026-08-22");
  });

  it("resolves yesterday across UTC midnight boundary", () => {
    const now = new Date("2026-08-20T22:30:00.000Z"); // Riyadh Aug 21
    const range = resolveReportRange({ timezone: tz, preset: "yesterday", now });
    expect(range.fromYmd).toBe("2026-08-20");
    expect(range.toYmd).toBe("2026-08-20");
  });

  it("resolves custom inclusive range", () => {
    const range = resolveReportRange({
      timezone: tz,
      preset: "custom",
      from: "2026-01-01",
      to: "2026-01-31",
    });
    expect(range.fromYmd).toBe("2026-01-01");
    expect(range.toYmd).toBe("2026-01-31");
    const jan1 = dayRangeInTimeZone("2026-01-01", tz);
    const feb1 = dayRangeInTimeZone("2026-02-01", tz);
    expect(range.from.getTime()).toBe(jan1.start.getTime());
    expect(range.to.getTime()).toBe(feb1.start.getTime());
  });

  it("computes Monday-based this_week", () => {
    // Thursday 2026-08-20 in Riyadh
    const now = new Date("2026-08-20T10:00:00.000Z");
    const today = ymdInTimeZone(now, tz);
    expect(startOfWeekYmd(today, tz)).toBe("2026-08-17");
    const range = resolveReportRange({ timezone: tz, preset: "this_week", now });
    expect(range.fromYmd).toBe("2026-08-17");
  });

  it("builds previous equal period for growth", () => {
    const range = resolveReportRange({
      timezone: tz,
      preset: "custom",
      from: "2026-08-01",
      to: "2026-08-07",
    });
    const prev = previousEqualRange(range);
    expect(prev.fromYmd).toBe("2026-07-25");
    expect(prev.toYmd).toBe("2026-07-31");
  });
});
