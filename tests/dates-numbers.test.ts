import { describe, expect, test } from "vitest";
import { deadlineDate, findDates, parseIso, shift } from "../src/core/dates.ts";
import { findNumbers, findPeriods, statesAmount } from "../src/core/numbers.ts";

describe("shift", () => {
  test.each([
    ["2026-01-31", 1, "months", "after", "2026-02-28"],
    ["2028-01-31", 1, "months", "after", "2028-02-29"],
    ["2026-03-31", 1, "months", "before", "2026-02-28"],
    ["2028-02-29", 12, "months", "after", "2029-02-28"],
    ["2026-01-15", 2, "months", "before", "2025-11-15"],
    ["2028-03-01", 1, "days", "before", "2028-02-29"],
    ["2027-03-01", 1, "days", "before", "2027-02-28"],
    ["2026-12-31", 60, "days", "before", "2026-11-01"],
    ["2026-12-31", 0, "days", "before", "2026-12-31"],
  ] as const)("%s %d %s %s is %s", (anchor, amount, unit, direction, expected) => {
    expect(shift(anchor, amount, unit, direction)).toBe(expected);
  });
  test("refuses bad input", () => {
    expect(shift("2026-02-30", 1, "days", "after")).toBeNull();
    expect(shift("2026-02-01", 1.5, "days", "after")).toBeNull();
    expect(parseIso("1 March 2026")).toBeNull();
  });
});

test("business days are not calculated", () => {
  const base = { anchor: "2026-01-01", anchorSource: "decision", amount: 5, direction: "after" } as const;
  expect(deadlineDate({ ...base, unit: "business_days" })).toBeNull();
  expect(deadlineDate({ ...base, unit: "days" })).toBe("2026-01-06");
});

describe("findDates", () => {
  test.each([
    "2026-03-05", "March 5, 2026", "March 5 2026", "Mar. 5, 2026", "5 March 2026", "5th of March 2026",
    "the 5th day of March, 2026", "5-Mar-2026", "March 5th, 2026",
  ])("reads %s", (text) => {
    expect([...findDates(`on ${text}.`)]).toEqual(["2026-03-05"]);
  });
  test("reads numeric dates only when they are clear", () => {
    expect([...findDates("03/25/2026 and 25.03.2026")]).toEqual(["2026-03-25"]);
    expect([...findDates("03/04/2026")]).toEqual([]);
    expect([...findDates("05/05/2026")]).toEqual(["2026-05-05"]);
  });
  test("ignores dates that do not exist", () => {
    expect([...findDates("February 30, 2026 and 2026-13-01")]).toEqual([]);
  });
  test("every month name is read", () => {
    const names = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    expect([...findDates(names.map((n) => `${n} 9, 2026`).join("; "))]).toHaveLength(12);
  });
});

describe("findNumbers", () => {
  test.each([
    ["5,000", 5000], ["12.5", 12.5], ["40k", 40000], ["1.5 million", 1500000], ["twenty-five", 25], ["sixty", 60],
    ["one hundred and twenty", 120], ["two thousand five hundred", 2500], ["five hundred thousand", 500000],
    ["nineteen", 19], ["three million", 3000000],
  ])("%s", (text, value) => {
    expect(findNumbers(`about ${text} in all`).map((n) => n.value)).toEqual([value]);
  });
  test("separate numbers stay separate", () => {
    expect(findNumbers("between sixty and ninety").map((n) => n.value)).toEqual([60, 90]);
    expect(findNumbers("thirty (30)").map((n) => n.value)).toEqual([30, 30]);
    expect(findNumbers("one two").map((n) => n.value)).toEqual([1, 2]);
    expect(findNumbers("one hundred and the rest").map((n) => n.value)).toEqual([100]);
  });
});

describe("findPeriods", () => {
  test.each([
    ["thirty (30) days' notice", { amount: 30, unit: "days" }],
    ["a 45-day period", { amount: 45, unit: "days" }],
    ["two weeks", { amount: 14, unit: "days" }],
    ["one year", { amount: 12, unit: "months" }],
    ["six months", { amount: 6, unit: "months" }],
    ["10 business days", { amount: 10, unit: "business_days" }],
    ["five (5) working days", { amount: 5, unit: "business_days" }],
    ["ninety calendar days", { amount: 90, unit: "days" }],
  ])("%s", (text, period) => {
    expect(new Set(findPeriods(text).map((p) => JSON.stringify(p)))).toEqual(new Set([JSON.stringify(period)]));
  });
  test("both ends of a range share the unit", () => {
    expect(findPeriods("at least 30 but no more than 60 days")).toEqual([
      { amount: 30, unit: "days" },
      { amount: 60, unit: "days" },
    ]);
  });
  test("numbers without a unit are not periods", () => {
    expect(findPeriods("$5,000 payable within a reasonable time, and days later")).toEqual([]);
  });
});

describe("statesAmount", () => {
  test.each([
    ["not exceed $5,000 in total", 5000, "USD", false],
    ["not exceed US$5,000", 5000, "USD", true],
    ["not exceed USD 5,000", 5000, "USD", true],
    ["five thousand dollars", 5000, "USD", false],
    ["not exceed £5,000", 5000, "USD", false],
    ["not exceed €5,000", 5000, "EUR", true],
    ["5,000 euros", 5000, "EUR", true],
    ["CAD $5,000", 5000, "CAD", true],
    ["$5,000 CAD", 5000, "USD", false],
    ["$5,000", 6000, "USD", false],
    ["5,000 items", 5000, "USD", false],
    ["at most 40 hours", 40, "hours", true],
    ["at most $40", 40, "hours", false],
    ["CHF 40", 40, "CHF", true],
    ["CHF 40", 40, "USD", false],
    ["not exceed NZ$5,000", 5000, "USD", false],
    ["not exceed S$5,000", 5000, "USD", false],
    ["not exceed HK$5,000", 5000, "USD", false],
    ["NZ$5,000", 5000, "NZ$", false],
    ["five thousand Canadian dollars ($5,000)", 5000, "USD", false],
    ["five thousand Canadian dollars ($5,000)", 5000, "CAD", true],
    ["five thousand US dollars ($5,000)", 5000, "USD", true],
    ["a fee of $5,000", 5000, "USD", false],
    ["USD $5,000", 5000, "USD", true],
    ["€5,000 or £5,000", 5000, "GBP", false],
    ["NZD $5,000", 5000, "USD", false],
    ["HKD $5,000", 5000, "USD", false],
    ["SGD $5,000", 5000, "USD", false],
    ["NZ $5,000", 5000, "USD", false],
    ["nz$5,000", 5000, "USD", false],
    ["$5,000 NZD", 5000, "USD", false],
    ["$5,000 SGD", 5000, "USD", false],
    ["$5,000 NZD", 5000, "NZD", true],
    ["five thousand New Zealand dollars ($5,000)", 5000, "USD", false],
    ["Singapore dollars ($5,000)", 5000, "USD", false],
    ["five thousand dollars ($5,000)", 5000, "USD", false],
    ["five thousand pounds (£5,000)", 5000, "GBP", false],
    ["$5,000 USD", 5000, "USD", true],
    ["$5,000 CAD", 5000, "CAD", true],
    ["CAD 5,000 ($5,000 USD)", 5000, "USD", false],
    ["$5,000 Canadian Dollars", 5000, "USD", false],
    ["$5,000 Singapore Dollars", 5000, "USD", false],
    ["nzd $5,000", 5000, "USD", false],
    ["Nzd $5,000", 5000, "USD", false],
    ["$5,000 nzd", 5000, "USD", false],
    ["$5,000 (NZD)", 5000, "USD", false],
    ["$5,000, NZD", 5000, "USD", false],
    ["$5,000 [NZD]", 5000, "USD", false],
    ["NZD: $5,000", 5000, "USD", false],
    ["NZD ($5,000)", 5000, "USD", false],
    ["$5,000 (New Zealand dollars)", 5000, "USD", false],
    ["$5,000 (Canadian dollars)", 5000, "USD", false],
    ["$ 5,000 NZ", 5000, "USD", false],
    ["$5,000 in New Zealand dollars", 5000, "USD", false],
    ["$5,000 (in SGD)", 5000, "USD", false],
    ["Singapore dollars (the sum of $5,000)", 5000, "USD", false],
    ["New Zealand dollar amount of $5,000", 5000, "USD", false],
    ["All amounts are in New Zealand dollars. The cap is $5,000.", 5000, "USD", false],
    ["a cap of $5,000, payable in Mexican pesos", 5000, "USD", false],
    ["NZD 100 deposit and a cap of $5,000", 5000, "USD", false],
    ["between NZ$1,000 and $5,000", 5000, "USD", false],
    ["NZ$1,000-$5,000", 5000, "USD", false],
    ["$5,000 (Canadian dollars)", 5000, "CAD", true],
    ["$5,000 in US dollars", 5000, "USD", true],
    ["US$5,000", 5000, "USD", true],
    ["USD 20,000 in all", 20000, "USD", true],
    ["USD 20,000 ALL", 20000, "USD", false],
    ["a cap of US$5,000 and a fee of $200", 5000, "USD", true],
    ["€5,000", 5000, "EUR", true],
    ["a cap of $5,000 and a fee of $200", 5000, "USD", false],
    ["$5,000 (Canadian-dollar equivalent)", 5000, "USD", false],
    ["Canadian-dollar fees capped at $5,000", 5000, "USD", false],
    ["$5,000 in dollars of Singapore", 5000, "USD", false],
    ["$5,000 (dollars, Singapore)", 5000, "USD", false],
    ["$5,000 payable in Singapore currency", 5000, "USD", false],
    ["$5,000 in Swiss currency", 5000, "USD", false],
    ["$5,000 in the Canadian currency", 5000, "USD", false],
    ["all sums are in nzd. The cap is $5,000.", 5000, "USD", false],
    ["$5,000 naira", 5000, "USD", false],
    ["$5,000 in Korean won", 5000, "USD", false],
    ["$5,000 or 20 rupees", 5000, "USD", false],
    ["The $5,000 cap applies.", 5000, "USD", false],
    ["Over $5,000 needs consent.", 5000, "USD", false],
    ["A $5,000 fee applies.", 5000, "USD", false],
    ["all fees above $5,000 we won", 5000, "USD", false],
    ["CAP $5,000", 5000, "USD", false],
    ["¥5,000", 5000, "hours", false],
    ["₹5,000", 5000, "hours", false],
    ["₱5,000", 5000, "hours", false],
    ["effective 2026-03-30", 30, "hours", false],
    ["on 3/30/2026", 30, "hours", false],
  ])("%s has %d %s: %s", (text, value, currency, expected) => {
    expect(statesAmount(text, value, currency)).toBe(expected);
  });
  test("a unit letter needs no space to scale", () => {
    expect(findNumbers("10 m of cable").map((n) => n.value)).toEqual([10]);
  });
});

describe("periods are not borrowed", () => {
  test.each([
    ["Subject to clause 7 and 30 days notice", [30]],
    ["fees of 5,000 or 30 days", [30]],
    ["Schedule 2 to 5 years", [60]],
    ["the 2026 calendar year", []],
    ["2100 is not a leap year, so 36,600 days", [36600]],
    ["30 to 60 days", [60]],
    ["thirty (30) to sixty (60) days", [60, 60]],
    ["between sixty and ninety days", [60, 90]],
    ["30-60 days", [60]],
    ["at least 30 but at most 60 days", [30, 60]],
    ["Phase 2 no later than 30 days after signature", [30]],
    ["Milestone 1 not later than 30 days", [30]],
    ["Invoice 3 more than 30 days overdue", [30]],
    ["Tier 1 fewer than 10 days", [10]],
    ["Option 2 and 30 days", [30]],
    ["Phase 2 - 30 days", [30]],
    ["Phase 2 to 30 days", [30]],
    ["Phase 2-30 days", [30]],
    ["notice of 30 to 60 days", [60]],
    ["30 to 60 days", [60]],
    ["from 30 through 60 days", [30, 60]],
    ["Option 2 or 30 days", [30]],
    ["sections 6 and 7 or 30 days", [30]],
    ["paragraph 4(2) and 30 days", [30]],
    ["Section 5 and 30 days notice", [30]],
    ["thirty (30) consecutive calendar days", [30, 30]],
    ["30 or more days", [30]],
    ["not less than thirty (30) nor more than sixty (60) days", [30, 30, 60, 60]],
    ["at least 30 and not more than 60 days", [30, 60]],
  ])("%s", (text, amounts) => {
    expect(findPeriods(text).map((p) => p.amount)).toEqual(amounts);
  });
});

test("shift refuses absurd or out-of-range input", () => {
  expect(shift("2026-01-01", 1e9, "days", "after")).toBeNull();
  expect(shift("2026-01-01", 1e6, "months", "after")).toBeNull();
  expect(shift("0050-03-01", 1, "days", "after")).toBeNull();
  expect(shift("2999-12-31", 1, "days", "after")).toBeNull();
  expect(shift("2026-01-01", 36_600, "days", "after")).toBe("2126-03-18");
});

test("reference lists do not backtrack for long", () => {
  const started = performance.now();
  expect(findPeriods(`section ${"or".repeat(38)} ! 5 widgets`)).toEqual([]);
  expect(findPeriods(`section or ! 5 widgets ${"and 1 ".repeat(100)}`)).toEqual([]);
  expect(performance.now() - started).toBeLessThan(2000);
});
