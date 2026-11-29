import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, dirname, extname, join } from "node:path";
import mammoth from "mammoth";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { Block } from "../core/types.ts";
import { ExtractError, headingOf, toBlocks, type TextLine } from "./sections.ts";

const STANDARD_FONTS = `${join(dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json")), "standard_fonts")}/`;

type Line = { page: number; y: number; x: number; right: number; text: string };

const PAGE_NUMBER = /^(?:page\s+)?[-–—\s]*\d{1,4}[-–—\s]*(?:(?:of|\/)\s*\d{1,4})?$/i;

function quantile(values: number[], q: number, fallback: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length * q)] ?? fallback;
}

/**
 * Page furniture: a line at the very top or bottom of a page, set apart from the body by more than
 * a line step, that is either a page number or a running line. A running line repeats at the same
 * height on two or more pages (digits aside), lies outside every other line on every page, and does
 * not end a sentence. A line that could open a clause is never dropped.
 */
function dropFurniture(pages: Line[][], step: number, height: number): Line[][] {
  const shape = (l: Line) => `${Math.round(l.y / 3)}|${l.text.replace(/d+/g, "#")}`;
  const seen = new Map<string, Set<number>>();
  const all = pages.flat();
  for (const l of all) seen.set(shape(l), (seen.get(shape(l)) ?? new Set()).add(l.page));
  const others = (l: Line) => all.filter((o) => shape(o) !== shape(l));
  const furniture = (l: Line, neighbour: Line | undefined, top: boolean) => {
    if (headingOf(l.text) !== null) return false;
    if (neighbour && Math.abs(neighbour.y - l.y) <= step + height / 2) return false;
    if (PAGE_NUMBER.test(l.text)) return true;
    const outside = others(l).every((o) => (top ? o.y < l.y - 1 : o.y > l.y + 1));
    return (seen.get(shape(l))?.size ?? 0) >= 2 && outside && !endsSentence(l.text);
  };
  return pages.map((lines) => {
    const kept = [...lines];
    for (let n = 0; n < 2 && kept.length > 0 && furniture(kept[0] as Line, kept[1], true); n += 1) kept.shift();
    for (let n = 0; n < 2 && kept.length > 0 && furniture(kept.at(-1) as Line, kept.at(-2), false); n += 1) kept.pop();
    return kept;
  });
}

function endsSentence(text: string): boolean {
  return /[.;:!?]["'”’)\]]*$/.test(text);
}

export async function pdfLines(data: Uint8Array): Promise<TextLine[]> {
  const task = getDocument({ data, useSystemFonts: false, standardFontDataUrl: STANDARD_FONTS });
  const pdf = await task.promise;
  try {
    const pages: Line[][] = [];
    const heights: number[] = [];
    for (let n = 1; n <= pdf.numPages; n += 1) {
      const content = await (await pdf.getPage(n)).getTextContent();
      const own: Line[] = [];
      let current: Line | null = null;
      for (const item of content.items) {
        if (!("str" in item)) continue;
        const x = item.transform[4] ?? 0;
        if (!current) current = { page: n, y: item.transform[5] ?? 0, x, right: x, text: "" };
        current.text += item.str;
        if (item.str.trim()) {
          current.x = current.text.trim() === item.str.trim() ? x : Math.min(current.x, x);
          current.right = Math.max(current.right, x + item.width);
          if (item.height > 0) heights.push(item.height);
        }
        if (item.hasEOL) {
          own.push(current);
          current = null;
        }
      }
      if (current) own.push(current);
      pages.push(
        own
          .map((l) => ({ ...l, text: l.text.trim() }))
          .filter((l) => l.text)
          .sort((a, b) => b.y - a.y),
      );
    }
    const gaps = pages.flatMap((lines) => lines.slice(1).map((l, i) => Math.abs((lines[i]?.y ?? 0) - l.y)));
    const height = quantile(heights, 0.5, 11);
    // The usual step from one line to the next: the smallest gap that is not two items on one line.
    const step = Math.min(...gaps.filter((g) => g >= height * 0.8), height * 2.5);
    const body = dropFurniture(pages, step, height);

    const out: TextLine[] = [];
    let prev: Line | undefined;
    const all = body.flat();
    const left = Math.min(...all.map((l) => l.x));
    const right = Math.max(...all.map((l) => l.right));
    const slack = Math.max(6 * height, 0.15 * (right - left));
    for (const lines of body) {
      for (const line of lines) {
        // A number at a line start opens a clause only if the line before ended: a sentence end, a
        // short line, or this line sitting further left. A full line that runs on vetoes it.
        const canHead =
          !prev || endsSentence(prev.text) || prev.right < right - slack || (prev.page === line.page && line.x < prev.x - 2);
        out.push({ text: line.text, page: line.page, canHead });
        prev = line;
      }
    }
    return out;
  } finally {
    await task.destroy();
  }
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function decode(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code.startsWith("#x") || code.startsWith("#X")) return String.fromCodePoint(Number.parseInt(code.slice(2), 16));
    if (code.startsWith("#")) return String.fromCodePoint(Number(code.slice(1)));
    return ENTITIES[code.toLowerCase()] ?? whole;
  });
}

/** Paragraphs and line breaks from the Word file. Text in tables never opens a clause. */
export async function docxLines(data: Uint8Array): Promise<TextLine[]> {
  const { value: html } = await mammoth.convertToHtml({ buffer: Buffer.from(data) });
  const out: TextLine[] = [];
  let tableDepth = 0;
  for (const token of html.split(/(<[^>]+>)/)) {
    const tag = /^<(\/?)([a-z0-9]+)/i.exec(token);
    if (tag) {
      const name = (tag[2] ?? "").toLowerCase();
      if (name === "table") tableDepth += tag[1] ? -1 : 1;
      // After a manual break a number opens a clause only if the text before it ended or was short.
      if (name === "br") {
        const before = out.at(-1)?.text.trim() ?? "";
        out.push({ text: "", page: null, canHead: tableDepth === 0 && (endsSentence(before) || before.length <= 40) });
      }
      else if (!tag[1] && /^(p|h[1-6]|li|td|th)$/.test(name)) out.push({ text: "", page: null, canHead: tableDepth === 0 });
      continue;
    }
    const last = out.at(-1);
    if (last) last.text += decode(token);
    else out.push({ text: decode(token), page: null, canHead: tableDepth === 0 });
  }
  return out;
}

export function docIdOf(path: string): string {
  return basename(path, extname(path));
}

export async function extractFile(path: string): Promise<Block[]> {
  const name = basename(path);
  const ext = extname(path).toLowerCase();
  if (ext !== ".pdf" && ext !== ".docx") throw new ExtractError(`${name}: only PDF and DOCX are read`);
  let lines: TextLine[];
  try {
    const data = new Uint8Array(await readFile(path));
    lines = ext === ".pdf" ? await pdfLines(data) : await docxLines(data);
  } catch (error) {
    throw new ExtractError(`${name}: could not be read (${error instanceof Error ? error.message : String(error)})`);
  }
  return toBlocks(docIdOf(path), lines);
}
