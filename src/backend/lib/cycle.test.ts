import { describe, it, expect } from "vitest";
import {
  addDays,
  daysLeft,
  diffDays,
  getCycle,
  getCycleOffset,
  paydayFor,
  todayISO,
  type CycleSettings,
} from "./cycle";

const SALARY: CycleSettings = { paydayDay: 25, paydayAdjust: "prev_business_day" };
const SALARY_NO_ADJUST: CycleSettings = { paydayDay: 25, paydayAdjust: "none" };

describe("date helpers", () => {
  it("adds days across month and year boundaries", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2027-03-01", -1)).toBe("2027-02-28");
    expect(addDays("2028-03-01", -1)).toBe("2028-02-29");
  });

  it("diffs dates in whole days", () => {
    expect(diffDays("2026-12-08", "2026-12-25")).toBe(17);
    expect(diffDays("2026-12-25", "2026-12-08")).toBe(-17);
    expect(diffDays("2026-12-31", "2027-01-01")).toBe(1);
  });

  it("rejects malformed dates", () => {
    expect(() => addDays("2026-13-01", 1)).toThrow(RangeError);
    expect(() => addDays("2026-02-30", 1)).toThrow(RangeError);
    expect(() => addDays("8 Dec 2026", 1)).toThrow(RangeError);
  });
});

describe("todayISO", () => {
  it("uses Johannesburg time, not UTC (bug #3)", () => {
    // 22:30 UTC on 7 Dec is 00:30 on 8 Dec in SAST (UTC+2).
    expect(todayISO(new Date("2026-12-07T22:30:00Z"))).toBe("2026-12-08");
    // 21:59 UTC is still 23:59 on the 7th in SAST.
    expect(todayISO(new Date("2026-12-07T21:59:00Z"))).toBe("2026-12-07");
  });
});

describe("paydayFor", () => {
  it("keeps a weekday payday as is", () => {
    expect(paydayFor(2026, 11, SALARY)).toBe("2026-11-25"); // Wednesday
  });

  it("moves a public-holiday payday back to the previous business day", () => {
    // 25 Dec 2026 is a Friday but Christmas Day → Thu 24 Dec
    expect(paydayFor(2026, 12, SALARY)).toBe("2026-12-24");
    // Good Friday 3 Apr 2026 → Thu 2 Apr
    expect(paydayFor(2026, 4, { paydayDay: 3, paydayAdjust: "prev_business_day" })).toBe("2026-04-02");
    // Family Day Mon 6 Apr 2026 → back over the weekend and Good Friday → Thu 2 Apr
    expect(paydayFor(2026, 4, { paydayDay: 6, paydayAdjust: "prev_business_day" })).toBe("2026-04-02");
  });

  it("leaves holidays alone when paydayAdjust is none", () => {
    expect(paydayFor(2026, 12, SALARY_NO_ADJUST)).toBe("2026-12-25");
  });

  it("moves a Saturday payday back to Friday", () => {
    expect(paydayFor(2026, 4, SALARY)).toBe("2026-04-24"); // 25 Apr 2026 = Sat
    expect(paydayFor(2027, 12, SALARY)).toBe("2027-12-24"); // 25 Dec 2027 = Sat
  });

  it("moves a Sunday payday back to Friday", () => {
    expect(paydayFor(2026, 10, SALARY)).toBe("2026-10-23"); // 25 Oct 2026 = Sun
  });

  it("does not adjust when paydayAdjust is none", () => {
    expect(paydayFor(2026, 4, SALARY_NO_ADJUST)).toBe("2026-04-25");
  });

  it("clamps payday 31 to the end of February", () => {
    const none: CycleSettings = { paydayDay: 31, paydayAdjust: "none" };
    expect(paydayFor(2027, 2, none)).toBe("2027-02-28");
    expect(paydayFor(2028, 2, none)).toBe("2028-02-29"); // leap year
    expect(paydayFor(2027, 4, none)).toBe("2027-04-30");
  });

  it("clamps then adjusts: 28 Feb 2027 is a Sunday", () => {
    expect(paydayFor(2027, 2, { paydayDay: 31, paydayAdjust: "prev_business_day" })).toBe(
      "2027-02-26"
    );
  });

  it("can move payday 1 into the previous month", () => {
    // 1 May 2027 = Sat → Fri 30 Apr
    expect(paydayFor(2027, 5, { paydayDay: 1, paydayAdjust: "prev_business_day" })).toBe(
      "2027-04-30"
    );
  });
});

describe("getCycle", () => {
  it("starts on payday (inclusive) and ends on the next payday (exclusive)", () => {
    const c = getCycle("2026-12-08", SALARY);
    expect(c.start).toBe("2026-11-25");
    expect(c.end).toBe("2026-12-24"); // Christmas → Thu 24 Dec
  });

  it("payday itself belongs to the new cycle", () => {
    expect(getCycle("2026-11-25", SALARY).start).toBe("2026-11-25");
    expect(getCycle("2026-11-24", SALARY).end).toBe("2026-11-25");
  });

  it("handles the 25th on a Saturday", () => {
    // Cycle starts Fri 24 Apr 2026
    const c = getCycle("2026-04-24", SALARY);
    expect(c).toMatchObject({ start: "2026-04-24", end: "2026-05-25" });
    expect(getCycle("2026-04-23", SALARY)).toMatchObject({
      start: "2026-03-25",
      end: "2026-04-24",
    });
  });

  it("handles the 25th on a Sunday", () => {
    expect(getCycle("2026-10-23", SALARY).start).toBe("2026-10-23");
    expect(getCycle("2026-10-22", SALARY).end).toBe("2026-10-23");
  });

  it("handles payday 31 in February", () => {
    const none: CycleSettings = { paydayDay: 31, paydayAdjust: "none" };
    expect(getCycle("2027-02-15", none)).toMatchObject({
      start: "2027-01-31",
      end: "2027-02-28",
    });
    expect(getCycle("2027-03-01", none)).toMatchObject({
      start: "2027-02-28",
      end: "2027-03-31",
    });
    expect(getCycle("2028-02-29", none).start).toBe("2028-02-29");
  });

  it("rolls over from December into January", () => {
    expect(getCycle("2027-01-10", SALARY)).toMatchObject({
      start: "2026-12-24",
      end: "2027-01-25",
    });
    // 25 Dec 2027 is a Saturday → starts Fri 24 Dec
    expect(getCycle("2027-12-31", SALARY)).toMatchObject({
      start: "2027-12-24",
      end: "2028-01-25",
    });
  });

  it("handles a payday that was moved into the previous month", () => {
    const first: CycleSettings = { paydayDay: 1, paydayAdjust: "prev_business_day" };
    // 30 Apr 2027 is May's (adjusted) payday, so it starts a new cycle.
    expect(getCycle("2027-04-30", first)).toMatchObject({
      start: "2027-04-30",
      end: "2027-06-01",
    });
    expect(getCycle("2027-04-29", first).end).toBe("2027-04-30");
  });

  it("matches the old allowance reset-day behaviour", () => {
    expect(getCycle("2026-12-08", { paydayDay: 1, paydayAdjust: "none" })).toMatchObject({
      start: "2026-12-01",
      end: "2027-01-01",
    });
    expect(getCycle("2026-12-08", { paydayDay: 15, paydayAdjust: "none" })).toMatchObject({
      start: "2026-11-15",
      end: "2026-12-15",
    });
  });

  it("labels the cycle with its inclusive date range", () => {
    expect(getCycle("2026-12-08", SALARY).label).toBe("25 Nov – 23 Dec 2026");
    expect(getCycle("2027-01-10", SALARY).label).toBe("24 Dec 2026 – 24 Jan 2027");
  });

  it("rejects an out-of-range payday", () => {
    expect(() => getCycle("2026-12-08", { paydayDay: 0, paydayAdjust: "none" })).toThrow(
      RangeError
    );
    expect(() => getCycle("2026-12-08", { paydayDay: 32, paydayAdjust: "none" })).toThrow(
      RangeError
    );
  });
});

describe("getCycleOffset", () => {
  it("returns the current cycle for 0", () => {
    expect(getCycleOffset("2026-12-08", SALARY, 0).start).toBe("2026-11-25");
  });

  it("steps forwards and backwards", () => {
    expect(getCycleOffset("2026-12-08", SALARY, 1)).toMatchObject({
      start: "2026-12-24",
      end: "2027-01-25",
    });
    expect(getCycleOffset("2026-12-08", SALARY, -1)).toMatchObject({
      start: "2026-10-23",
      end: "2026-11-25",
    });
  });

  it("chains adjacent cycles with no gaps or overlaps", () => {
    for (let n = -24; n < 24; n++) {
      const a = getCycleOffset("2026-12-08", SALARY, n);
      const b = getCycleOffset("2026-12-08", SALARY, n + 1);
      expect(b.start).toBe(a.end);
    }
  });
});

describe("daysLeft", () => {
  it("counts today up to (not including) next payday", () => {
    expect(daysLeft("2026-12-08", SALARY)).toBe(16);
    expect(daysLeft("2026-12-23", SALARY)).toBe(1);
    expect(daysLeft("2026-12-24", SALARY)).toBe(32);
  });
});
