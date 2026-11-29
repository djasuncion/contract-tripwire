import type { Block, Clause } from "./types.ts";

/** Marks a hyphen at a line end. The printed word may or may not have one, so matching allows both. */
export const SOFT = "­";

export function normalize(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[­​﻿]/g, "")
    .replace(/[‘’‚‛′]/g, "'")
    .replace(/[“”„‟″]/g, '"')
    .replace(/[‐-―−]/g, "-")
    .replace(/(\p{L})-[ \t]*\r?\n\s*(\p{Ll})/gu, `$1${SOFT}$2`)
    .replace(/\s+/g, " ")
    .trim();
}

export function plain(text: string): string {
  return text.replaceAll(SOFT, "");
}

export type Located =
  | { ok: true; start: number; end: number }
  | { ok: false; reason: "not_found" | "ambiguous" };

function matchAt(text: string, quote: string, start: number): number | null {
  let i = start;
  for (const char of quote) {
    if (text[i] === SOFT) {
      i += 1;
      if (char === "-") continue;
    }
    if (!text.startsWith(char, i)) return null;
    i += char.length;
  }
  return i;
}

export function locateQuote(sectionText: string, quote: string): Located {
  const text = normalize(sectionText) === plain(sectionText) ? sectionText : normalize(sectionText);
  const wanted = plain(normalize(quote));
  if (wanted === "") return { ok: false, reason: "not_found" };
  let found: { start: number; end: number } | null = null;
  for (let start = 0; start < text.length; start += 1) {
    if (text[start] === SOFT) continue;
    const end = matchAt(text, wanted, start);
    if (end === null) continue;
    if (found) return { ok: false, reason: "ambiguous" };
    found = { start, end };
  }
  return found ? { ok: true, ...found } : { ok: false, reason: "not_found" };
}

export function sectionId(section: string): string {
  return section
    .trim()
    .replace(/^(section|clause|§)\s*/i, "")
    .replace(/\.$/, "");
}

export function clauseKey(docId: string, section: string): string {
  return `${docId}#${sectionId(section)}`;
}

export function toClauses(blocks: Block[]): Clause[] {
  const groups = new Map<string, Block[]>();
  for (const block of blocks) {
    const key = clauseKey(block.docId, block.section);
    groups.set(key, [...(groups.get(key) ?? []), block]);
  }
  return [...groups.values()].flatMap((group) => {
    const first = group[0];
    if (!first) return [];
    const text = normalize(group.map((b) => b.text).join("\n"));
    return [{ docId: first.docId, section: sectionId(first.section), page: first.page, text }];
  });
}

/** Where the quote starts, for documents whose sections run over a page break. */
export function pageOf(blocks: Block[], clause: Clause, start: number): number | null {
  const own = blocks.filter((b) => clauseKey(b.docId, b.section) === clauseKey(clause.docId, clause.section));
  let page = clause.page;
  for (let n = 1; n <= own.length; n += 1) {
    page = own[n - 1]?.page ?? page;
    if (normalize(own.slice(0, n).map((b) => b.text).join("\n")).length > start) return page;
  }
  return page;
}
