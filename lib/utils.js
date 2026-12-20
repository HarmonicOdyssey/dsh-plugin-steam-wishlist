import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

export function clamp(value, min = 0, max = 100) {
  return Math.min(max, Math.max(min, value));
}

export function round(value, digits = 0) {
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export function mean(values) {
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function median(values) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
}

export function parseLocalizedNumber(text) {
  if (text === null || text === undefined) return null;
  const normalized = String(text)
    .replace(/−/g, '-')
    .replace(/,/g, '')
    .replace(/[ \u00a0\u202f]/g, '');
  if (normalized === '' || /^[—–-]+$/.test(normalized)) return null;
  const match = normalized.match(/[+-]?\d+(?:\.\d+)?/);
  if (!match) return null;
  return Number(match[0]);
}

export function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

export function zonedDateParts(date, timeZone = 'Asia/Shanghai') {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = Object.fromEntries(
    formatter
      .formatToParts(date)
      .filter((part) => part.type !== 'literal')
      .map((part) => [part.type, Number(part.value)]),
  );
  return parts;
}

/** ISO-8601 week in the requested time zone, e.g. 2026-W51. */
export function getIsoWeek(date = new Date(), timeZone = 'Asia/Shanghai') {
  const { year, month, day } = zonedDateParts(date, timeZone);
  const utc = new Date(Date.UTC(year, month - 1, day));
  const weekday = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - weekday);
  const isoYear = utc.getUTCFullYear();
  const yearStart = new Date(Date.UTC(isoYear, 0, 1));
  const week = Math.ceil(((utc - yearStart) / 86400000 + 1) / 7);
  return `${isoYear}-W${String(week).padStart(2, '0')}`;
}

export function assertWeek(week) {
  if (!/^\d{4}-W(?:0[1-9]|[1-4]\d|5[0-3])$/.test(week)) {
    throw new Error(`Invalid ISO week "${week}". Expected YYYY-Www.`);
  }
  return week;
}

export function resolveDataDir(args, config, exec) {
  if (typeof args?.dataDir === 'string' && args.dataDir.trim() !== '') {
    return path.resolve(args.dataDir);
  }
  if (typeof config?.dataDir === 'string' && config.dataDir.trim() !== '') {
    return path.resolve(config.dataDir);
  }
  const base = exec?.host?.cwd || process.cwd();
  return path.resolve(base, 'steam-wishlist-analysis', 'data');
}

export async function readJson(filePath, fallback) {
  try {
    return JSON.parse(await readFile(filePath, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT' && fallback !== undefined) return fallback;
    throw error;
  }
}

export async function writeJsonAtomic(filePath, value) {
  await mkdir(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  await rename(temporary, filePath);
}

export async function writeTextAtomic(filePath, value) {
  await mkdir(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temporary, value, 'utf8');
  await rename(temporary, filePath);
}

export function csvCell(value) {
  if (value === null || value === undefined) return '';
  const text = Array.isArray(value) ? value.join('; ') : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function toCsv(headers, rows) {
  return `${[
    headers.map((header) => csvCell(header.label)).join(','),
    ...rows.map((row) => headers.map((header) => csvCell(row[header.key])).join(',')),
  ].join('\r\n')}\r\n`;
}

export function errorMessage(error) {
  return error instanceof Error && error.message ? error.message : String(error);
}

export function percent(part, total, digits = 1) {
  if (!total) return 0;
  return round((part / total) * 100, digits);
}

export function percentChange(current, previous) {
  if (previous === null || previous === undefined || previous === 0) return null;
  return round(((current - previous) / previous) * 100, 1);
}
