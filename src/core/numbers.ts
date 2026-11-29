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
const UNIT = "(?:(?:calendar|full|consecutive|clear)\\s+)*(business day|working day|banking day|day|week|month|year)s?\\b";
const DIRECT = new RegExp(`^${PAREN}(?:\\s+(?:or|and)\\s+(?:more|less|fewer))?[\\s-]*${UNIT}`, "i");
const JOIN = [
  "-",
  "to",
  "through",
  "or",
  "and",
  "(?:(?:but|and|nor|or)\\s+)?(?:(?:no|not)\\s+)?(?:more|less|later|earlier|fewer)\\s+than",
  "(?:but|and)\\s+(?:at\\s+most|at\\s+least|up\\s+to)",
].join("|");
const RANGE = new RegExp(`^${PAREN}\\s*(?:${JOIN})\\s*(${NUM})[\\s-]*${UNIT}`, "i");
const REF_WORD = "clauses?|sections?|schedules?|exhibits?|annex(?:es)?|appendix|appendices|articles?|paragraphs?|items?|parts?";
const REFERENCE = new RegExp(`\\b(?:${REF_WORD})\\s*$`, "i");
const IN_REFERENCE = new RegExp(`\\b(?:${REF_WORD})\\s+[\\w.()]+(?:\\s*(?:,|and|or|to|&)\\s*[\\w.()]+)*\\s*(?:,|and|or|to|&|\\()?\\s*$`, "i");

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
 * unit only as the low end of a rising range ("30 to 60 days"), never as a clause reference.
 */
export function findPeriods(text: string): Period[] {
  return findNumbers(text).flatMap(({ value, start, end }): Period[] => {
    const before = text.slice(0, start);
    if (REFERENCE.test(before.replace(/\($/, ""))) return [];
    const after = text.slice(end).replace(/^\)/, "");
    const direct = DIRECT.exec(after);
    if (direct?.[1]) return toPeriod(value, direct[1]);
    if (IN_REFERENCE.test(before)) return [];
    const range = RANGE.exec(after);
    const high = findNumbers(range?.[1] ?? "")[0];
    if (!range?.[2] || !high || high.value < value) return [];
    return toPeriod(value, range[2]);
  });
}

const PREFIXES: Record<string, string> = { US: "USD", USD: "USD", C: "CAD", CA: "CAD", CAD: "CAD", A: "AUD", AU: "AUD", AUD: "AUD" };
const SYMBOLS: Record<string, string> = { $: "USD", "£": "GBP", "€": "EUR" };
const NAME = "dollars?|pounds?(?:\\s+sterling)?|euros?";
const QUALIFIERS: Record<string, string> = { "": "", us: "USD", "u.s.": "USD", canadian: "CAD", australian: "AUD" };
const NUMBER_WORDS = new Set([...ONES, ...TENS, "hundred", "thousand", "million"]);

function fromName(qualifier: string, name: string): string {
  const words = qualifier.split(/\s+/).filter((w) => w && !NUMBER_WORDS.has(w.toLowerCase()));
  const known = QUALIFIERS[words.join(" ").toLowerCase()];
  if (known === undefined) return "?";
  if (known) return known;
  if (/^pound/i.test(name)) return "GBP";
  return /^euro/i.test(name) ? "EUR" : "USD";
}

/**
 * Currency written next to a number. A bare $ counts as USD only when nothing else beside the
 * number names a currency. Any marker it cannot read, or two that disagree, give null.
 */
export function currencyAt(text: string, at: NumberAt): string | null {
  const before = text.slice(0, at.start);
  const after = text.slice(at.end);
  const marks: string[] = [];
  let bare: string | undefined;

  const symbol = /(?:(?<![A-Za-z])([A-Za-z]{1,3})|\b([A-Z]{2,3})\s)?([$£€])\s*$/.exec(before);
  if (symbol?.[3]) {
    const letters = symbol[1] ?? symbol[2];
    if (letters === undefined) bare = SYMBOLS[symbol[3]];
    else marks.push(symbol[3] === "$" ? (PREFIXES[letters] ?? "?") : "?");
  } else {
    const code = /\b([A-Z]{3})\s*$/.exec(before);
    if (code?.[1]) marks.push(code[1]);
  }
  const codeAfter = /^\)?\s*([A-Z]{3})\b/.exec(after);
  if (codeAfter?.[1]) marks.push(codeAfter[1]);
  const nameAfter = new RegExp(`^\\)?\\s*((?:[A-Za-z.]+\\s+){0,2}?)(${NAME})\\b`).exec(after);
  if (nameAfter?.[2]) marks.push(fromName(nameAfter[1] ?? "", nameAfter[2]));
  const nameBefore = new RegExp(`((?:[A-Za-z.]+\\s+){0,2}?)(${NAME})\\s*\\(\\s*(?:[A-Za-z]{0,3}\\s?[$£€])?\\s*$`, "i").exec(before);
  if (nameBefore?.[2]) marks.push(fromName(nameBefore[1] ?? "", nameBefore[2]));

  const distinct = new Set(marks);
  if (distinct.size === 0) return bare ?? null;
  const [only] = distinct;
  return distinct.size === 1 && only !== "?" ? (only ?? null) : null;
}

function insideDate(text: string, at: NumberAt): boolean {
  return /\d[-/.]$/.test(text.slice(0, at.start)) || /^[-/.]\d/.test(text.slice(at.end));
}

/** True when the text states this number in this currency, or as a plain quantity for other units. */
export function statesAmount(text: string, value: number, currency: string): boolean {
  const wanted = currency.trim().toUpperCase();
  if (!/^[A-Z][A-Z ]*$/.test(wanted)) return false;
  return findNumbers(text).some((at) => {
    if (Math.abs(at.value - value) > 1e-9 || insideDate(text, at)) return false;
    const actual = currencyAt(text, at);
    return /^[A-Z]{3}$/.test(wanted) ? actual === wanted : actual === null;
  });
}
