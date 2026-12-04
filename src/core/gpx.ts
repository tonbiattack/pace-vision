/**
 * GPX のローカル解析。
 * ファイルはブラウザ内で完結し、外部へ送信しない。
 * 名前空間や trkseg の分割、重複点、GPS 飛び、欠損標高を扱う。
 */

import { buildCourse, type BuildCourseInput, type Course, type RawPoint } from './course';
import { LocalProjection } from './geo';

export const MAX_GPX_BYTES = 10 * 1024 * 1024;
export const MAX_GPX_POINTS = 100_000;

export interface ParseGpxOptions {
  fileName?: string;
  byteLength?: number;
  maxBytes?: number;
  maxPoints?: number;
}

export interface ParseGpxResult {
  course: Course | null;
  warnings: string[];
  error: string | null;
}

function decodeEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function readName(xml: string): string | null {
  const match = /<name>\s*([\s\S]*?)\s*<\/name>/i.exec(xml);
  if (!match?.[1]) return null;
  const name = decodeEntities(match[1]).trim().slice(0, 80);
  return name.length > 0 ? name : null;
}

function readAttribute(attributes: string, name: string): number {
  const pattern = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const match = pattern.exec(attributes);
  const raw = match?.[1] ?? match?.[2] ?? '';
  return Number(raw.trim());
}

interface ParsedPoint extends RawPoint {
  index: number;
}

/** 1 セグメント分の trkpt を抽出する。 */
function parseSegment(
  segmentXml: string,
  startIndex: number,
  options: Required<Pick<ParseGpxOptions, 'maxPoints'>>,
  warnings: string[],
): ParsedPoint[] {
  const pointPattern =
    /<(?:[A-Za-z_][\w.-]*:)?(?:trkpt|rtept)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?(?:trkpt|rtept)>)/g;
  const points: ParsedPoint[] = [];
  let match: RegExpExecArray | null;
  let invalid = 0;

  while ((match = pointPattern.exec(segmentXml)) !== null) {
    const attributes = match[1] ?? '';
    const inner = match[2] ?? '';
    const lat = readAttribute(attributes, 'lat');
    const lon = readAttribute(attributes, 'lon');
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      invalid++;
      continue;
    }
    const eleMatch = /<(?:[A-Za-z_][\w.-]*:)?ele>\s*([^<]*?)\s*<\/(?:[A-Za-z_][\w.-]*:)?ele>/i.exec(inner);
    const ele = eleMatch?.[1] !== undefined ? Number(eleMatch[1]) : undefined;
    const point: ParsedPoint = { index: startIndex + points.length, lat, lon };
    if (ele !== undefined && Number.isFinite(ele)) point.ele = ele;
    points.push(point);
    if (points.length > options.maxPoints) {
      throw new Error(`トラックポイントが上限（${MAX_GPX_POINTS.toLocaleString('ja-JP')}点）を超えています`);
    }
  }

  if (invalid > 0) {
    warnings.push(`緯度経度が不正なトラックポイントを ${invalid} 件除外しました`);
  }
  return points;
}

/**
 * GPS の瞬間的な飛び（前後から離れた孤立点）を除去する。
 * 前後が近いのに 800m 以上離れた点だけを飛びとみなし、疎なトラックは保持する。
 */
function removeSpikes(points: RawPoint[], warnings: string[]): RawPoint[] {
  if (points.length < 3) return points;
  const projection = new LocalProjection(points[0]!.lat, points[0]!.lon);
  const xy = points.map((p) => projection.project(p.lat, p.lon));
  const removed = new Set<number>();
  for (let i = 1; i < points.length - 1; i++) {
    const a = xy[i - 1]!;
    const b = xy[i]!;
    const c = xy[i + 1]!;
    const jump = Math.hypot(b.x - a.x, b.z - a.z);
    const back = Math.hypot(c.x - a.x, c.z - a.z);
    if (jump > 800 && back < 100) removed.add(i);
  }
  if (removed.size === 0) return points;
  warnings.push(`GPS の飛びとみられる点を ${removed.size} 件除外しました`);
  return points.filter((_, index) => !removed.has(index));
}

/**
 * GPX テキストを解析して Course を返す。
 * 失敗時は course=null と日本語の error を返す（例外は投げない）。
 */
export function parseGpx(text: string, options: ParseGpxOptions = {}): ParseGpxResult {
  const warnings: string[] = [];
  const maxBytes = options.maxBytes ?? MAX_GPX_BYTES;
  const maxPoints = options.maxPoints ?? MAX_GPX_POINTS;

  const byteLength = options.byteLength ?? new TextEncoder().encode(text).length;
  if (byteLength > maxBytes) {
    return {
      course: null,
      warnings,
      error: `ファイルが大きすぎます（上限 ${Math.round(maxBytes / 1024 / 1024)}MB）`,
    };
  }
  if (!text.trim()) {
    return { course: null, warnings, error: 'ファイルが空です' };
  }

  const xml = text.replace(/<!--[\s\S]*?-->/g, '');
  if (!/<gpx\b/i.test(xml)) {
    return { course: null, warnings, error: 'GPX ファイルとして認識できません（<gpx> 要素がありません）' };
  }

  const segmentMatches = [...xml.matchAll(/<(?:[A-Za-z_][\w.-]*:)?trkseg\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?trkseg>/gi)];
  const segmentXmls =
    segmentMatches.length > 0
      ? segmentMatches.map((m) => m[1] ?? '')
      : [xml];

  const runs: RawPoint[][] = [];
  let totalPoints = 0;
  let pointCounter = 0;

  try {
    for (const segmentXml of segmentXmls) {
      const parsed = parseSegment(segmentXml, pointCounter, { maxPoints }, warnings);
      pointCounter += parsed.length;
      totalPoints += parsed.length;
      if (parsed.length === 0) continue;
      if (totalPoints > maxPoints) {
        throw new Error(`トラックポイントが上限（${MAX_GPX_POINTS.toLocaleString('ja-JP')}点）を超えています`);
      }
      const cleaned = removeSpikes(parsed, warnings);
      if (cleaned.length >= 2) runs.push(cleaned);
    }
  } catch (error) {
    return {
      course: null,
      warnings,
      error: error instanceof Error ? error.message : 'GPX の解析に失敗しました',
    };
  }

  if (totalPoints === 0) {
    return { course: null, warnings, error: 'トラックポイント（<trkpt>）が見つかりません' };
  }
  if (runs.length === 0) {
    return { course: null, warnings, error: '走行可能な区間がありません（2点以上のトラックが必要）' };
  }

  const name = readName(xml) ?? options.fileName?.replace(/\.gpx$/i, '') ?? 'GPX コース';
  const input: BuildCourseInput = {
    id: `gpx:${name}`,
    name: name.slice(0, 80),
    source: 'gpx',
    runs,
    warnings,
    environment: 'generic',
  };

  try {
    const course = buildCourse(input);
    if (course.totalDistanceM < 20) {
      return { course: null, warnings, error: 'コース距離が短すぎます（20m 以上必要）' };
    }
    return { course, warnings: course.warnings, error: null };
  } catch (error) {
    return {
      course: null,
      warnings,
      error: error instanceof Error ? error.message : 'コースの生成に失敗しました',
    };
  }
}

/** File を読み込んで解析する（ブラウザ専用）。 */
export async function parseGpxFile(file: File): Promise<ParseGpxResult> {
  if (file.size > MAX_GPX_BYTES) {
    return {
      course: null,
      warnings: [],
      error: `ファイルが大きすぎます（上限 ${MAX_GPX_BYTES / 1024 / 1024}MB）`,
    };
  }
  const text = await file.text();
  return parseGpx(text, { fileName: file.name, byteLength: file.size });
}
