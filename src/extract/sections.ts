import type { Block } from "../core/types.ts";

export type Paragraph = { text: string; page: number | null };

const NUMBERED = /^(\d{1,3}(?:\.\d{1,3}){0,3})\.?(?:[ \t]+|\n|$)([\s\S]*)$/;

function parts(section: string): number[] {
  return section.split(".").map(Number);
}

/**
 * Whether a number at the start of a paragraph can be the next clause. This keeps a wrapped line
 * that happens to begin with "30 days" from opening a new section: the number has to follow on
 * from the last section, a little ahead at most.
 */
export function follows(previous: string | null, next: string): boolean {
  const n = parts(next);
  if (n.some((x) => !Number.isInteger(x))) return false;
  if (previous === null) return n.length === 1 ? n[0]! <= 2 : n.every((x, i) => (i === 0 ? x <= 2 : x <= 1));
  const p = parts(previous);
  if (n.length === p.length + 1 && n.slice(0, -1).join(".") === previous) return n.at(-1)! <= 2;
  for (let level = 0; level < Math.min(p.length, n.length); level += 1) {
    if (p.slice(0, level).join(".") !== n.slice(0, level).join(".")) return false;
    const step = n[level]! - p[level]!;
    if (step === 0) continue;
    if (step < 1 || step > 2) return false;
    return n.slice(level + 1).every((x) => x === 1) && n.length <= level + 2;
  }
  return false;
}

export class ExtractError extends Error {}

/** Splits paragraphs into blocks under their printed clause numbers. Text before the first is section 0. */
export function toBlocks(docId: string, paragraphs: Paragraph[]): Block[] {
  const blocks: Block[] = [];
  let section: string | null = null;
  for (const paragraph of paragraphs) {
    const text = paragraph.text.trim();
    if (!text) continue;
    const match = NUMBERED.exec(text);
    let body = text;
    if (match?.[1] && follows(section, match[1])) {
      section = match[1];
      body = (match[2] ?? "").trim();
      if (!body) continue;
    }
    blocks.push({ docId, blockId: `${docId}-${blocks.length + 1}`, section: section ?? "0", page: paragraph.page, text: body });
  }
  if (blocks.length === 0) throw new ExtractError(`${docId}: no usable text`);
  if (section === null) throw new ExtractError(`${docId}: no section numbers found`);
  return blocks;
}
