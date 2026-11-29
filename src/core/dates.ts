import type { Deadline } from "./types.ts";

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function pad(n: number, width: number): string {
  return String(n).padStart(width, "0");
}

export function iso(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
}

export function parseIso(text: string): { y: number; m: number; d: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return null;
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  return iso(y, m, d) ? { y, m, d } : null;
}

function monthNumber(name: string): number {
  return MONTHS.findIndex((m) => m.startsWith(name.toLowerCase().slice(0, 3))) + 1;
}

/** Dates written in full. A numeric date that could be day-first or month-first is skipped. */
export function findDates(text: string): Set<string> {
  const found = new Set<string>();
  const add = (y: string | undefined, m: number, d: string | undefined) => {
    const date = iso(Number(y), m, Number(d));
    if (date) found.add(date);
  };
  for (const m of text.matchAll(/(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/g)) add(m[1], Number(m[2]), m[3]);
  const dayFirst = new RegExp(
    `(?<!\\d)(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+day)?(?:\\s+of)?[\\s-]+${MONTH}[,\\s-]+(\\d{4})(?!\\d)`,
    "gi",
  );
  for (const m of text.matchAll(dayFirst)) add(m[3], monthNumber(m[2] ?? ""), m[1]);
  const monthFirst = new RegExp(`\\b${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})(?!\\d)`, "gi");
  for (const m of text.matchAll(monthFirst)) add(m[3], monthNumber(m[1] ?? ""), m[2]);
  for (const m of text.matchAll(/(?<![\d./])(\d{1,2})([/.])(\d{1,2})\2(\d{4})(?!\d)/g)) {
    const [a, b] = [Number(m[1]), Number(m[3])];
    if (a === b || b > 12) add(m[4], a, m[3]);
    else if (a > 12) add(m[4], b, m[1]);
  }
  return found;
}

const MAX_SHIFT = { days: 36_600, months: 1_200 };

/** Calendar days or months; a month-end day is clamped. Null for anything outside years 1000 to 2999. */
export function shift(anchor: string, amount: number, unit: "days" | "months", direction: "before" | "after"): string | null {
  const date = parseIso(anchor);
  if (!date || date.y < 1000 || !Number.isInteger(amount) || amount < 0 || amount > MAX_SHIFT[unit]) return null;
  const by = direction === "before" ? -amount : amount;
  let result: string | null;
  if (unit === "days") result = new Date(Date.UTC(date.y, date.m - 1, date.d + by)).toISOString().slice(0, 10);
  else {
    const index = date.y * 12 + (date.m - 1) + by;
    const year = Math.floor(index / 12);
    const month = index - year * 12 + 1;
    result = iso(year, month, Math.min(date.d, daysInMonth(year, month)));
  }
  return result && /^[12]\d{3}-/.test(result) ? result : null;
}

export function deadlineDate(deadline: Deadline): string | null {
  return deadline.unit === "business_days"
    ? null
    : shift(deadline.anchor, deadline.amount, deadline.unit, deadline.direction);
}
