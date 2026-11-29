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
  "to",
  "through",
  "and",
  "(?:but|and|nor|or)\\s+(?:(?:no|not)\\s+)?(?:more|less|later|earlier|fewer)\\s+than",
  "(?:but|and)\\s+(?:at\\s+most|at\\s+least|up\\s+to)",
].join("|");
const RANGE = new RegExp(`^${PAREN}\\s*(${JOIN})\\s*(${NUM})[\\s-]*${UNIT}`, "i");
const REF_WORD = "clauses?|sections?|schedules?|exhibits?|annex(?:es)?|appendix|appendices|articles?|paragraphs?|items?|parts?";
const REFERENCE = new RegExp(`\\b(?:${REF_WORD})\\s*$`, "i");
const IN_REFERENCE = new RegExp(
  `\\b(?:${REF_WORD})\\s+[\\w.()]+(?:(?:\\s*,\\s*|\\s+(?:and|or|to|&)\\s+)[\\w.()]+){0,8}[\\s,(]*(?:(?:and|or|to|&)\\s*)?$`,
  "i",
);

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

/** Only explicit range forms let the low end share the unit, so a label number ("Phase 2") never does. */
function opensRange(join: string, before: string): boolean {
  const word = join.toLowerCase();
  const start = before.replace(/(?:\d[\d,]*|\b[a-z-]+)\s*\(\s*$/i, "");
  if (word === "and") return /\bbetween\s+$/i.test(start);
  if (word === "to" || word === "through") return /\bfrom\s+$/i.test(start);
  return /\b(?:least|most|than)\s+$/i.test(start);
}

/**
 * Periods with their unit. Weeks count as 7 days and years as 12 months. A number shares a later
 * unit only as the low end of an explicit range ("between 30 and 60 days", "from 30 to 60 days",
 * "at least 30 but no more than 60 days"), never as a clause reference or a label.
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
    const high = findNumbers(range?.[2] ?? "")[0];
    if (!range?.[1] || !range[3] || !high || high.value < value) return [];
    if (!opensRange(range[1], before)) return [];
    return toPeriod(value, range[3]);
  });
}

const CODES = new Set(Intl.supportedValuesOf("currency"));
const PREFIXES: Record<string, string> = { US: "USD", C: "CAD", CA: "CAD", A: "AUD", AU: "AUD" };
const SYMBOLS: Record<string, string> = { "€": "EUR" };
const NAME = "dollars?|pounds?(?:\\s+sterling)?|euros?";
const QUALIFIERS: Record<string, string> = { "": "", us: "USD", "u.s.": "USD", "united states": "USD", canadian: "CAD", australian: "AUD" };
const NUMBER_WORDS = new Set([...ONES, ...TENS, "hundred", "thousand", "million"]);
const CURRENCY_NAMES = new Intl.DisplayNames(["en"], { type: "currency" });
const ENGLISH_WORDS = new Set(["dollar", "gold", "rights", "won", "real", "mark"]);
const ENGLISH_CODES = new Set(["all", "bam", "bob", "cup", "gel", "mad", "mop", "nad", "pen", "sos", "top", "try"]);
const FOREIGN_WORDS = new Set(
  [...CODES]
    .map((c) => CURRENCY_NAMES.of(c)?.split(/\s+/).pop()?.toLowerCase() ?? "")
    .filter((w) => /^\p{L}+$/u.test(w) && !ENGLISH_WORDS.has(w)),
);
const DOLLAR_OK = new Set(["", "us", "u.s.", "states", "in", "of", "the", "and", "or", "a", "per", "any", "$", ...NUMBER_WORDS]);
/** A bare symbol or a currency word with no country: never enough on its own. */
const WEAK = "weak";
const GAP = "[\\s)\\]\\[(,:]*";

/** A currency code. Lowercase words that are also codes ("all", "top") are read as words. */
function code(word: string | undefined): string | null {
  const text = word ?? "";
  if (ENGLISH_CODES.has(text.toLowerCase()) && text !== text.toUpperCase()) return null;
  const upper = text.toUpperCase();
  return CODES.has(upper) ? upper : null;
}

function fromName(qualifier: string, name: string): string {
  const words = qualifier.split(/\s+/).filter((w) => w && !NUMBER_WORDS.has(w.toLowerCase()));
  const known = QUALIFIERS[words.join(" ").toLowerCase()];
  if (known === undefined) return "?";
  if (known) return known;
  return /^euro/i.test(name) ? "EUR" : WEAK;
}

/**
 * True when anything in the text names a currency other than US dollars. Currency names come from
 * the runtime's currency list; "won", "real" and "mark" count only after a capitalized word.
 */
export function namesOtherCurrency(text: string): boolean {
  if ([...text.matchAll(/\b[A-Z]{3}\b/g)].some((m) => m[0] !== "USD" && CODES.has(m[0]))) return true;
  if ([...text.matchAll(/\b[a-z]{3}\b/g)].some((m) => m[0] !== "usd" && !ENGLISH_CODES.has(m[0]) && code(m[0]))) return true;
  if (/[^\P{Sc}$]/u.test(text)) return true;
  if ([...text.matchAll(/([A-Za-z.]+)(\s?)\$/g)].some((m) => !["US", "USD"].includes(m[1]?.toUpperCase() ?? "") && (!m[2] || /^[A-Z]{2,3}$/.test(m[1] ?? "")))) {
    return true;
  }
  if (/\bcurrenc(?:y|ies)\b|-dollars?\b|\bdollars?\s*(?:of\b|,)/i.test(text)) return true;
  if (/\b[A-Z][a-z]+\s+(?:won|real|reais|marks?)\b/.test(text)) return true;
  const words = [...text.matchAll(/\p{L}+/gu)].map((m) => m[0].toLowerCase());
  if (words.some((w) => [w, w.replace(/s$/, ""), w.replace(/es$/, "")].some((x) => FOREIGN_WORDS.has(x)))) return true;
  return [...text.matchAll(/(\S*)\s+dollars?\b/gi)].some((m) => {
    const word = (m[1] ?? "").toLowerCase().replace(/[^a-z.$]/g, "");
    return !DOLLAR_OK.has(word);
  });
}

/**
 * Currency written next to a number: a code, "?" for a marker it cannot read or two that
 * disagree, or null for none. A bare $ or £, or "dollars" or "pounds" with no country, never decides: only a
 * written country (US$, USD, US dollars) proves USD, and then only if nothing else names another currency.
 */
export function currencyAt(text: string, at: NumberAt): string | null {
  const before = text.slice(0, at.start);
  const after = text.slice(at.end);
  const marks: string[] = [];

  const symbol = /(?:(?<![A-Za-z])([A-Za-z]{1,3})|\b([A-Za-z]{2,3})\s)?(\p{Sc})\s*$/u.exec(before);
  if (symbol?.[3]) {
    const touching = symbol[1];
    const spaced = symbol[2];
    const letters = touching ?? (spaced && (code(spaced) || PREFIXES[spaced.toUpperCase()] || /^[A-Z]{2,3}$/.test(spaced)) ? spaced : undefined);
    if (letters === undefined) marks.push(SYMBOLS[symbol[3]] ?? WEAK);
    else if (symbol[3] === "$") marks.push(PREFIXES[letters.toUpperCase()] ?? code(letters) ?? "?");
    else marks.push("?");
  } else {
    const before3 = new RegExp(`\\b([A-Za-z]{3})${GAP}$`).exec(before);
    const found = code(before3?.[1]);
    if (found) marks.push(found);
  }
  const after3 = new RegExp(`^${GAP}(?:in\\s+)?([A-Za-z]{3})\\b`).exec(after);
  const foundAfter = code(after3?.[1]);
  if (foundAfter) marks.push(foundAfter);
  const tag = new RegExp(`^${GAP}([A-Z]{1,3})\\b`).exec(after);
  if (tag?.[1] && !foundAfter && tag[1] !== "US") marks.push("?");
  const nameAfter = new RegExp(`^${GAP}(?:in\\s+)?((?:[A-Za-z.]+\\s+){0,2}?)(${NAME})\\b`, "i").exec(after);
  if (nameAfter?.[2]) marks.push(fromName(nameAfter[1] ?? "", nameAfter[2]));
  const nameBefore = new RegExp(`((?:[A-Za-z.]+\\s+){0,2}?)(${NAME})${GAP}(?:[A-Za-z]{0,3}\\s?\\p{Sc})?\\s*$`, "iu").exec(before);
  if (nameBefore?.[2]) marks.push(fromName(nameBefore[1] ?? "", nameBefore[2]));

  const strong = marks.filter((m) => m !== WEAK);
  const distinct = new Set(strong);
  if (distinct.size === 0 && marks.length > 0) return "?";
  if (distinct.size === 0) return null;
  const [only] = distinct;
  if (distinct.size > 1 || !only) return "?";
  return only === "USD" && namesOtherCurrency(text) ? "?" : only;
}

function insideDate(text: string, at: NumberAt): boolean {
  return /\d[-/.]$/.test(text.slice(0, at.start)) || /^[-/.]\d/.test(text.slice(at.end));
}

/**
 * True when the text states this number in this currency, or as a plain quantity for other units.
 * Only sees the text it is given: a currency declared in another clause is not known here.
 */
export function statesAmount(text: string, value: number, currency: string): boolean {
  const wanted = currency.trim().toUpperCase();
  if (!/^[A-Z][A-Z ]*$/.test(wanted)) return false;
  const isCode = /^[A-Z]{3}$/.test(wanted);
  return findNumbers(text).some((at) => {
    if (Math.abs(at.value - value) > 1e-9 || insideDate(text, at)) return false;
    const actual = currencyAt(text, at);
    return isCode ? actual === wanted : actual === null && !/\p{Sc}/u.test(text.slice(Math.max(0, at.start - 3), at.start));
  });
}
