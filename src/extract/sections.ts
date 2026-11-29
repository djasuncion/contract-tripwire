import type { Block } from "../core/types.ts";

/**
 * One printed line (PDF) or paragraph line (DOCX). `canHead` is false when layout shows the line
 * continues the one before it, or when it sits in a table, so a number there never opens a clause.
 */
export type TextLine = { text: string; page: number | null; canHead: boolean };

const SPACE = "[ \\t\\u00a0\\u2000-\\u200b\\u202f\\u205f\\u3000]";
const NUMBERED = new RegExp(`^(\\d{1,3}(?:\\.\\d{1,3}){0,3})\\.?(?:${SPACE}+|$)([\\s\\S]*)$`);
const MONTHS =
  "Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?";
/**
 * A number followed by one of these is a date, a quantity or a page count, not a clause. Units are
 * lower case and a month counts only as a date, so "2 Business Continuity" or "2 May Terminate"
 * is still a heading.
 */
const NOT_A_CLAUSE = new RegExp(
  [
    `^(?:${MONTHS})\\.?(?:,?\\s+\\d{2,4}\\b|[,.;:]|$)`,
    "^(?:st|nd|rd|th)\\b",
    "^(?:days?|weeks?|months?|years?|hours?|minutes?|business days?|working days?|calendar days?|percent|per cent|times)\\b",
    "^(?:of|and|or|to|x)\\s*\\d",
    "^%",
    "^[-/–—]\\s*\\d",
  ].join("|"),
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

type Pass = { blocks: Block[]; opened: { line: number; number: string }[]; vetoed: { line: number; number: string; at: string | null }[] };

function split(docId: string, lines: TextLine[], forced: Set<number>): Pass {
  const blocks: Block[] = [];
  const opened: Pass["opened"] = [];
  const vetoed: Pass["vetoed"] = [];
  let section: string | null = null;
  lines.forEach((line, index) => {
    const text = line.text.trim();
    if (!text) return;
    const heading = headingOf(text);
    const allowed = line.canHead || forced.has(index);
    const opens = heading !== null && allowed && follows(section, heading.number);
    if (heading && !allowed && follows(section, heading.number)) vetoed.push({ line: index, number: heading.number, at: section });
    let body = text;
    if (heading && opens) {
      section = heading.number;
      opened.push({ line: index, number: heading.number });
      body = heading.body;
      if (!body) return;
    }
    const name = section ?? "0";
    const last = blocks.at(-1);
    if (last && !opens && last.section === name && last.page === line.page) last.text = `${last.text}\n${body}`;
    else blocks.push({ docId, blockId: `${docId}-${blocks.length + 1}`, section: name, page: line.page, text: body });
  });
  return { blocks, opened, vetoed };
}

/**
 * Splits lines into blocks under their printed clause numbers. Text before the first is section 0.
 * Layout can be wrong, so the numbering is checked after the split: a line that layout kept from
 * opening a clause, whose number never opens anywhere and fits between its neighbours, opens it
 * after all. If such a line sits after the last clause, the file is ambiguous and fails.
 */
export function toBlocks(docId: string, lines: TextLine[]): Block[] {
  const forced = new Set<number>();
  let pass = split(docId, lines, forced);
  for (let round = 0; round < lines.length; round += 1) {
    const numbers = new Set(pass.opened.map((o) => o.number));
    const missing = pass.vetoed.find((v) => !numbers.has(v.number));
    if (!missing) break;
    const next = pass.opened.find((o) => o.line > missing.line);
    if (!next) {
      throw new ExtractError(`${docId}: cannot tell whether "${lines[missing.line]?.text.trim().slice(0, 60)}" opens clause ${missing.number}`);
    }
    if (!follows(missing.number, next.number)) {
      pass = { ...pass, vetoed: pass.vetoed.filter((v) => v !== missing) };
      continue;
    }
    forced.add(missing.line);
    pass = split(docId, lines, forced);
  }
  if (pass.blocks.length === 0) throw new ExtractError(`${docId}: no usable text`);
  if (pass.opened.length === 0) throw new ExtractError(`${docId}: no section numbers found`);
  return pass.blocks;
}
