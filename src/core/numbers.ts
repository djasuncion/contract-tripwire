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
  const pattern = /(?<![\d.,])(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(?![\d]|[.,]\d)(?:(k|m)\b|\s+(thousand|million)\b)?/gi;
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

const WORD = `\\b(?:${[...ONES, ...TENS, "hundred"].join("|")})\\b`;
const PAREN = "(?:\\s*\\([^)]{1,20}\\))?";
const NUM = `(?:\\d[\\d,]*(?:\\.\\d+)?|${WORD}(?:[\\s-]+${WORD})*)${PAREN}`;
const UNIT = "(?:(?:calendar|full|consecutive|clear)\\s+)?(business day|working day|banking day|day|week|month|year)s?\\b";
const DIRECT = new RegExp(`^${PAREN}[\\s-]*${UNIT}`, "i");
const JOIN = "-|to|through|or|and|but\\s+(?:no|not)\\s+(?:more|less|later|earlier)\\s+than|but\\s+(?:at\\s+most|at\\s+least|up\\s+to)";
const RANGE = new RegExp(`^${PAREN}\\s*(?:${JOIN})\\s*(${NUM})[\\s-]*${UNIT}`, "i");
const REFERENCE = /\b(?:clauses?|sections?|schedules?|exhibits?|annex(?:es)?|appendix|appendices|articles?|paragraphs?|items?|parts?)\s*$/i;

function toPeriod(value: number, unit: string): Period[] {
  switch (unit.toLowerCase()) {
    case "day":
      return [{ amount: value, unit: "days" }];
    case "week":
      return [{ amount: value * 7, unit: "days" }];
    case "month":
      return [{ amount: value, unit: "months" }];
    case "year":
      return value >= 100 ? [] : [{ amount: value * 12, unit: "months" }];
    default:
      return [{ amount: value, unit: "business_days" }];
  }
}

/**
 * Periods with their unit. Weeks count as 7 days and years as 12 months. A number shares a later
 * unit only as the low end of a range ("30 to 60 days"), never as a clause reference or an amount.
 */
export function findPeriods(text: string): Period[] {
  return findNumbers(text).flatMap(({ value, start, end }): Period[] => {
    if (REFERENCE.test(text.slice(0, start).replace(/\($/, ""))) return [];
    const after = text.slice(end).replace(/^\)/, "");
    const direct = DIRECT.exec(after);
    if (direct?.[1]) return toPeriod(value, direct[1]);
    const range = RANGE.exec(after);
    const high = findNumbers(range?.[1] ?? "")[0];
    if (!range?.[2] || !high || high.value < value) return [];
    return toPeriod(value, range[2]);
  });
}

const NAMES: [string, string][] = [
  ["USD|US dollars|U\\.S\\. dollars", "USD"],
  ["CAD|Canadian dollars", "CAD"],
  ["AUD|Australian dollars", "AUD"],
  ["GBP|pounds(?: sterling)?", "GBP"],
  ["EUR|euros?", "EUR"],
];
const PREFIXES: Record<string, string> = { US: "USD", USD: "USD", C: "CAD", CA: "CAD", CAD: "CAD", A: "AUD", AU: "AUD", AUD: "AUD" };
const SYMBOLS: Record<string, string> = { $: "USD", "£": "GBP", "€": "EUR" };
const CODES = /\b(USD|CAD|AUD|GBP|EUR|NZD|SGD|HKD|CHF|JPY|INR|MXN)\s*$/;

/** Currency written next to a number. A bare $ is read as USD; a $ with any other letters is unknown. */
export function currencyAt(text: string, at: NumberAt): string | null {
  const before = text.slice(0, at.start).trimEnd();
  const after = text.slice(at.end);
  const symbol = /(?:\b([A-Z]{1,3})|\b(USD|CAD|AUD)\s+)?([$£€])$/.exec(before);
  const letters = symbol?.[1] ?? symbol?.[2];
  if (symbol && letters) return symbol[3] === "$" ? (PREFIXES[letters] ?? `${letters}$`) : `${letters}${symbol[3]}`;
  if (!symbol) {
    const code = CODES.exec(before);
    if (code?.[1]) return code[1];
  }
  for (const [names, currency] of NAMES) if (new RegExp(`^\\)?\\s*(?:${names})\\b`, "i").test(after)) return currency;
  for (const [names, currency] of NAMES) {
    if (new RegExp(`\\b(?:${names})\\s*\\(\\s*[$£€]?$`, "i").test(before)) return currency;
  }
  if (symbol?.[3]) return SYMBOLS[symbol[3]] ?? null;
  return /^\)?\s*dollars\b/i.test(after) ? "USD" : null;
}

export const CURRENCIES = new Set(["USD", "CAD", "AUD", "GBP", "EUR"]);

function insideDate(text: string, at: NumberAt): boolean {
  return /\d[-/.]$/.test(text.slice(0, at.start)) || /^[-/.]\d/.test(text.slice(at.end));
}

/** True when the text states this number in this currency, or as a plain quantity for other units. */
export function statesAmount(text: string, value: number, currency: string): boolean {
  const wanted = currency.trim().toUpperCase();
  return findNumbers(text).some((at) => {
    if (Math.abs(at.value - value) > 1e-9 || insideDate(text, at)) return false;
    const actual = currencyAt(text, at);
    return /^[A-Z]{3}$/.test(wanted) ? actual === wanted : actual === null;
  });
}
