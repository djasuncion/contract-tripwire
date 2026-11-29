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
 * Page furniture, judged before any clause logic. Among the first and last 3 lines of each page, a
 * line is furniture when the same text sits at the same height on two or more pages and every
 * number in it is either the same on each page or moves with the page number. A lone page number
 * set apart at the edge of a one-page file is furniture too. A line with clause text after a
 * leading number is never furniture, so page-top clause lines survive.
 */
function dropFurniture(pages: Line[][], step: number, height: number): Line[][] {
  const edge = (lines: Line[], l: Line) => {
    const i = lines.indexOf(l);
    return i < 3 ? "top" : i >= lines.length - 3 ? "bottom" : null;
  };
  const groups = new Map<string, Line[]>();
  for (const lines of pages) {
    for (const l of lines) {
      const side = edge(lines, l);
      if (!side) continue;
      const key = `${side}|${Math.round(l.y / 3)}|${l.text.replace(/\d+/g, "#")}`;
      groups.set(key, [...(groups.get(key) ?? []), l]);
    }
  }
  const furniture = new Set<Line>();
  for (const members of groups.values()) {
    if (new Set(members.map((m) => m.page)).size < 2) continue;
    if (members.some((m) => (headingOf(m.text)?.body ?? "") !== "")) continue;
    const numbers = members.map((m) => (m.text.match(/\d+/g) ?? []).map(Number));
    const steady = (numbers[0] ?? []).every((_, k) => {
      const values = numbers.map((n) => n[k] ?? Number.NaN);
      const offsets = values.map((v, i) => v - (members[i]?.page ?? 0));
      return values.every((v) => v === values[0]) || offsets.every((o) => o === offsets[0]);
    });
    if (steady) for (const m of members) furniture.add(m);
  }
  if (pages.length === 1) {
    const lines = pages[0] ?? [];
    for (const [l, neighbour] of [[lines[0], lines[1]], [lines.at(-1), lines.at(-2)]] as const) {
      if (l && PAGE_NUMBER.test(l.text) && (!neighbour || Math.abs(neighbour.y - l.y) > step + height / 2)) furniture.add(l);
    }
  }
  return pages.map((lines) => lines.filter((l) => !furniture.has(l)));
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
    // Most lines, not the widest: a wide one-off header must not move the margin.
    const right = quantile(all.map((l) => l.right), 0.9, 540);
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
