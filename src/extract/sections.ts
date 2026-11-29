import type { Block } from "../core/types.ts";

/**
 * One printed line (PDF) or paragraph line (DOCX). `canHead` is false when layout shows the line
 * continues the one before it, or when it sits in a table, so a number there never opens a clause.
 */
export type TextLine = { text: string; page: number | null; canHead: boolean };

const SPACE = "[ \\t\\u00a0\\u2000-\\u200b\\u202f\\u205f\\u3000]";
const NUMBERED = new RegExp(`^(\\d{1,3}(?:\\.\\d{1,3}){0,3})\\.?(?:${SPACE}+|$)([\\s\\S]*)$`);
const MONTHS = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
/** A number followed by one of these is a date, a quantity or a page count, not a clause. */
const NOT_A_CLAUSE = new RegExp(
  `^(?:(?:${MONTHS})\\b|(?:st|nd|rd|th)\\b|(?:days?|weeks?|months?|years?|hours?|minutes?|business|working|calendar|percent|per|times)\\b|(?:of|and|or|to|x)\\s*\\d|%|[-/–—]\\s*\\d)`,
  "i",
);

function parts(section: string): number[] {
  return section.split(".").map(Number);
}

/**
 * Whether a number at the start of a line can be the next clause: the next number at some level,
 * at most 2 ahead, or a first subsection. A wrapped line that starts with "30 days" fails this.
 */
export function follows(previous: string | null, next: string): boolean {
  const n = parts(next);
  if (n.some((x) => !Number.isInteger(x))) return false;
  if (previous === null) return n.every((x, i) => (i === 0 ? x >= 1 && x <= 2 : x <= 1));
  const p = parts(previous);
  if (n.length === p.length + 1 && n.slice(0, -1).join(".") === previous) return (n.at(-1) ?? 0) >= 1 && (n.at(-1) ?? 0) <= 2;
  for (let level = 0; level < Math.min(p.length, n.length); level += 1) {
    if (p.slice(0, level).join(".") !== n.slice(0, level).join(".")) return false;
    const step = (n[level] ?? 0) - (p[level] ?? 0);
    if (step === 0) continue;
    if (step < 1 || step > 2) return false;
    return n.slice(level + 1).every((x) => x === 1) && n.length <= level + 2;
  }
  return false;
}

/** The clause number a line opens, if any. */
export function headingOf(text: string): { number: string; body: string } | null {
  const match = NUMBERED.exec(text.trim());
  if (!match?.[1]) return null;
  const body = (match[2] ?? "").trim();
  if (NOT_A_CLAUSE.test(body)) return null;
  return { number: match[1], body };
}

export class ExtractError extends Error {}

/** Splits lines into blocks under their printed clause numbers. Text before the first is section 0. */
export function toBlocks(docId: string, lines: TextLine[]): Block[] {
  const blocks: Block[] = [];
  let section: string | null = null;
  for (const line of lines) {
    const text = line.text.trim();
    if (!text) continue;
    const heading = line.canHead ? headingOf(text) : null;
    let body = text;
    const opens = heading !== null && follows(section, heading.number);
    if (heading && opens) {
      section = heading.number;
      body = heading.body;
      if (!body) continue;
    }
    const name = section ?? "0";
    const last = blocks.at(-1);
    if (last && !opens && last.section === name && last.page === line.page) {
      last.text = `${last.text}\n${body}`;
    } else {
      blocks.push({ docId, blockId: `${docId}-${blocks.length + 1}`, section: name, page: line.page, text: body });
    }
  }
  if (blocks.length === 0) throw new ExtractError(`${docId}: no usable text`);
  if (section === null) throw new ExtractError(`${docId}: no section numbers found`);
  return blocks;
}
