import type { Unit } from "./types.ts";

const ONES = [
  "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve",
  "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen",
];
const TENS = ["twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const SCALES: Record<string, number> = { hundred: 100, thousand: 1000, million: 1_000_000 };

export type NumberAt = { value: number; start: number; end: number };

function small(word: string): number | null {
  const one = ONES.indexOf(word);
  if (one !== -1) return one;
  const ten = TENS.indexOf(word);
  return ten === -1 ? null : (ten + 2) * 10;
}

function findWords(text: string): NumberAt[] {
  const found: NumberAt[] = [];
  let total = 0;
  let current = 0;
  let last = 0;
  let start = -1;
  let end = -1;
  let sawAnd = false;
  const flush = () => {
    if (start !== -1) found.push({ value: total + current, start, end });
    total = 0;
    current = 0;
    last = 0;
    start = -1;
    sawAnd = false;
  };
  for (const match of text.matchAll(/[a-z]+/gi)) {
    const word = match[0].toLowerCase();
    const gap = start === -1 ? "" : text.slice(end, match.index);
    const value = small(word);
    const scale = SCALES[word];
    if (start !== -1 && !sawAnd && !/^[\s-]+$/.test(gap)) flush();
    if (value !== null) {
      const afterTens = last >= 20 && last < 100 && value > 0 && value < 10 && !sawAnd;
      const afterScale = last >= 100 && value < last;
      if (start !== -1 && !afterTens && !afterScale) flush();
      if (start === -1) start = match.index;
      current += value;
      last = value;
      end = match.index + word.length;
      sawAnd = false;
    } else if (scale !== undefined && start !== -1 && !sawAnd) {
      if (scale === 100) current *= 100;
      else {
        total += current * scale;
        current = 0;
      }
      last = scale;
      end = match.index + word.length;
    } else if (word === "and" && start !== -1 && last >= 100 && !sawAnd) {
      sawAnd = true;
    } else {
      flush();
    }
  }
  flush();
  return found;
}

function findDigits(text: string): NumberAt[] {
  const found: NumberAt[] = [];
  const pattern = /(?<![\d.,])(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(?![\d]|[.,]\d)(?:\s?(k|m)\b|\s+(thousand|million)\b)?/gi;
  for (const m of text.matchAll(pattern)) {
    const suffix = (m[3] ?? m[4] ?? "").toLowerCase();
    const scale = suffix.startsWith("m") ? 1_000_000 : suffix ? 1000 : 1;
    const value = Number(`${(m[1] ?? "").replaceAll(",", "")}${m[2] ?? ""}`) * scale;
    found.push({ value: Number(value.toFixed(6)), start: m.index, end: m.index + m[0].length });
  }
  return found;
}

export function findNumbers(text: string): NumberAt[] {
  return [...findDigits(text), ...findWords(text)].sort((a, b) => a.start - b.start);
}

export type Period = { amount: number; unit: Unit };

const JOINERS =
  "and|or|to|but|nor|not|no|more|less|later|earlier|fewer|than|at|least|most|up|full|consecutive|calendar|clear";
const UNIT_AFTER = new RegExp(
  `^(?:[\\s-]|\\([^)]{1,30}\\)|\\b(?:${JOINERS})\\b|\\d[\\d,]*|\\b(?:${[...ONES, ...TENS, "hundred"].join("|")})\\b)*?` +
    "\\b(business day|working day|banking day|day|week|month|year)s?\\b",
  "i",
);

/** Periods with their unit. Weeks count as 7 days and years as 12 months. */
export function findPeriods(text: string): Period[] {
  return findNumbers(text).flatMap(({ value, end }): Period[] => {
    const match = UNIT_AFTER.exec(text.slice(end).replace(/^\)/, ""));
    switch (match?.[1]?.toLowerCase()) {
      case undefined:
        return [];
      case "day":
        return [{ amount: value, unit: "days" }];
      case "week":
        return [{ amount: value * 7, unit: "days" }];
      case "month":
        return [{ amount: value, unit: "months" }];
      case "year":
        return [{ amount: value * 12, unit: "months" }];
      default:
        return [{ amount: value, unit: "business_days" }];
    }
  });
}

const MARKS: [RegExp, string][] = [
  [/(?:US\$|USD)$/i, "USD"],
  [/(?:CA\$|C\$|CAD)$/i, "CAD"],
  [/(?:AU\$|A\$|AUD)$/i, "AUD"],
  [/(?:£|GBP)$/i, "GBP"],
  [/(?:€|EUR)$/i, "EUR"],
  [/\$$/, "USD"],
];
const AFTER: [RegExp, string][] = [
  [/^\)?\s*(?:USD|US dollars|U\.S\. dollars)\b/i, "USD"],
  [/^\)?\s*(?:CAD|Canadian dollars)\b/i, "CAD"],
  [/^\)?\s*(?:AUD|Australian dollars)\b/i, "AUD"],
  [/^\)?\s*(?:GBP|pounds(?: sterling)?)\b/i, "GBP"],
  [/^\)?\s*(?:EUR|euros?)\b/i, "EUR"],
  [/^\)?\s*dollars\b/i, "USD"],
];

/** Currency written next to a number. A bare $ is read as USD. */
export function currencyAt(text: string, at: NumberAt): string | null {
  const before = text.slice(0, at.start).trimEnd().replace(/\($/, "");
  const after = text.slice(at.end);
  const code = /(USD|CAD|AUD)\s*\$$/i.exec(before);
  if (code?.[1]) return code[1].toUpperCase();
  for (const [pattern, currency] of AFTER.slice(0, 5)) if (pattern.test(after)) return currency;
  for (const [pattern, currency] of MARKS) if (pattern.test(before)) return currency;
  return AFTER.slice(5).find(([pattern]) => pattern.test(after))?.[1] ?? null;
}

export const CURRENCIES = new Set(["USD", "CAD", "AUD", "GBP", "EUR"]);

/** True when the text states this number in this currency, or as a plain quantity for other units. */
export function statesAmount(text: string, value: number, currency: string): boolean {
  const wanted = currency.trim().toUpperCase();
  return findNumbers(text).some((at) => {
    if (Math.abs(at.value - value) > 1e-9) return false;
    const actual = currencyAt(text, at);
    return CURRENCIES.has(wanted) || /^[A-Z]{3}$/.test(wanted) ? actual === wanted : actual === null;
  });
}
