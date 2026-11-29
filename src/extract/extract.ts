import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, dirname, extname, join } from "node:path";
import mammoth from "mammoth";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { Block } from "../core/types.ts";
import { ExtractError, toBlocks, type TextLine } from "./sections.ts";

const STANDARD_FONTS = `${join(dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json")), "standard_fonts")}/`;

type Line = { page: number; pageHeight: number; y: number; x: number; right: number; text: string };

const PAGE_NUMBER = /^(?:page\s+)?[-–—\s]*\d{1,4}[-–—\s]*(?:(?:of|\/)\s*\d{1,4})?$/i;

function quantile(values: number[], q: number, fallback: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length * q)] ?? fallback;
}

/** Page furniture can only be removed from this outer band at the top and bottom of a page. */
export const MARGIN_BAND = 60;

/**
 * Page furniture, judged before any clause logic, and removed only with proof of position: a line
 * whose baseline sits in the outer margin band and that is either a page number or the same text
 * at the same height on two or more pages, with every number in it constant or moving with the
 * page, and only as a block at the page edge set clearly apart from the text; a candidate at normal
 * line spacing from the text fails the file. Nothing inside the body area is ever removed. A line outside the band that repeats at a
 * page edge and stands apart from the body might be a header that cannot be proved, so it fails.
 * A margin line that appears once is kept as text (a known limit).
 */
function dropFurniture(pages: Line[][], step: number): Line[][] {
  const inBand = (l: Line) => l.y > l.pageHeight - MARGIN_BAND || l.y < MARGIN_BAND;
  const shape = (l: Line) => `${Math.round(l.y / 3)}|${l.text.replace(/\d+/g, "#")}`;
  const groups = new Map<string, Line[]>();
  for (const l of pages.flat()) groups.set(shape(l), [...(groups.get(shape(l)) ?? []), l]);
  const repeats = (l: Line) => {
    const members = groups.get(shape(l)) ?? [];
    if (new Set(members.map((m) => m.page)).size < 2) return false;
    const numbers = members.map((m) => (m.text.match(/\d+/g) ?? []).map(Number));
    return (numbers[0] ?? []).every((_, k) => {
      const values = numbers.map((n) => n[k] ?? Number.NaN);
      const offsets = values.map((v, n) => v - (members[n]?.page ?? 0));
      return values.every((v) => v === values[0]) || offsets.every((o) => o === offsets[0]);
    });
  };
  const candidate = (l: Line) => inBand(l) && (PAGE_NUMBER.test(l.text) || repeats(l));
  const unclear = (l: Line) => new ExtractError(`page ${l.page}: "${l.text.slice(0, 60)}" sits in the page margin but runs on from the text`);
  return pages.map((lines) => {
    // The furniture blocks: candidates touching the top or bottom edge. Each block must stand
    // clearly apart from the text (more than 1.5 line steps); otherwise it may be body text.
    let top = 0;
    while (top < lines.length && candidate(lines[top] as Line)) top += 1;
    let bottom = lines.length;
    while (bottom > top && candidate(lines[bottom - 1] as Line)) bottom -= 1;
    const apart = (a: Line | undefined, b: Line | undefined) => !a || !b || Math.abs(a.y - b.y) > step * 1.5;
    if (top > 0 && !apart(lines[top - 1], lines[top])) throw unclear(lines[top - 1] as Line);
    if (bottom < lines.length && !apart(lines[bottom], lines[bottom - 1])) throw unclear(lines[bottom] as Line);
    const middle = lines.slice(top, bottom);
    const stray = middle.find(candidate);
    if (stray) throw unclear(stray);
    return middle.filter((l, n) => {
      const top = n === 0;
      const bottom = n === middle.length - 1;
      if (!(top || bottom) || !repeats(l)) return true;
      const neighbour = middle[top ? 1 : n - 1];
      if (neighbour && Math.abs(neighbour.y - l.y) > step * 2) {
        throw new ExtractError(`page ${l.page}: "${l.text.slice(0, 60)}" looks like a running ${top ? "header" : "footer"} outside the page margin`);
      }
      return true;
    });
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
    let pageWidth = 612;
    for (let n = 1; n <= pdf.numPages; n += 1) {
      const page = await pdf.getPage(n);
      const pageHeight = page.view[3] ?? 792;
      pageWidth = page.view[2] ?? 612;
      const content = await page.getTextContent();
      const own: Line[] = [];
      let current: Line | null = null;
      for (const item of content.items) {
        if (!("str" in item)) continue;
        const x = item.transform[4] ?? 0;
        if (!current) current = { page: n, pageHeight, y: item.transform[5] ?? 0, x, right: x, text: "" };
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
    const body = dropFurniture(pages, step);

    const out: TextLine[] = [];
    let prev: Line | undefined;
    const all = body.flat();
    const left = Math.min(...all.map((l) => l.x));
    // Most lines, not the widest: a wide one-off header must not move the margin.
    // On a short file few lines reach the margin, so assume margins as wide on the right as the left.
    const right = Math.max(quantile(all.map((l) => l.right), 0.9, 540), all.length < 20 ? pageWidth - left : 0);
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
        out.push({ text: "", page: null, inTable: tableDepth > 0, canHead: tableDepth === 0 && (endsSentence(before) || before.length <= 40) });
      }
      else if (!tag[1] && /^(p|h[1-6]|li|td|th)$/.test(name)) out.push({ text: "", page: null, canHead: tableDepth === 0, inTable: tableDepth > 0 });
      continue;
    }
    const last = out.at(-1);
    if (last) last.text += decode(token);
    else out.push({ text: decode(token), page: null, canHead: tableDepth === 0, inTable: tableDepth > 0 });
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
