import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { createDefaultProfile, mergeProfile, normalizeProfile } from './profile.js';
import { writeReports } from './reports.js';
import {
  METHODOLOGY,
  annotateProduct,
  buildTrends,
  categoryStatsFor,
  screenItems,
  summarizeSnapshot,
} from './screening.js';
import { parseCaptureJson, parseSteamDbHtml, fetchSteamDbHtml, STEAMDB_URL } from './steamdb.js';
import { enrichProducts, fetchStoreDetails } from './store.js';
import { getIsoWeek, readJson, writeJsonAtomic, errorMessage } from './utils.js';

export const SCHEMA_VERSION = 1;

function weekPath(dataDir, week) {
  return path.join(dataDir, 'weeks', `${week}.json`);
}

export async function loadOrCreateProfile(dataDir) {
  const filePath = path.join(dataDir, 'profile.json');
  let raw;
  try {
    raw = await readJson(filePath);
  } catch (error) {
    if (error?.code === 'ENOENT') {
      const profile = createDefaultProfile();
      await writeJsonAtomic(filePath, profile);
      return profile;
    }
    throw new Error(`Cannot read profile.json: ${errorMessage(error)}`);
  }
  try {
    return normalizeProfile(raw);
  } catch (error) {
    throw new Error(`Invalid profile.json: ${errorMessage(error)}`);
  }
}

export async function saveProfile(dataDir, profile) {
  const normalized = normalizeProfile(profile);
  await writeJsonAtomic(path.join(dataDir, 'profile.json'), normalized);
  return normalized;
}

export function buildSnapshot({
  rankingRows,
  storeApps,
  profile,
  capturedAt = new Date(),
  existing = null,
  captureMethod = 'direct-fetch',
  sourceFile = null,
}) {
  const captured = capturedAt instanceof Date ? capturedAt : new Date(capturedAt);
  if (Number.isNaN(captured.getTime())) throw new Error('capturedAt must be a valid date/time.');
  const week = getIsoWeek(captured, 'Asia/Shanghai');
  const normalizedProfile = normalizeProfile(profile);
  const products = enrichProducts(rankingRows, storeApps).map(annotateProduct);
  const screening = screenItems(products, normalizedProfile);
  const categoryStats = categoryStatsFor(products, screening);
  const missing = products.filter((product) => !product.storeMetadataAvailable);
  const snapshot = {
    schemaVersion: SCHEMA_VERSION,
    week,
    timeZone: 'Asia/Shanghai',
    capturedAt: captured.toISOString(),
    firstCapturedAt: existing?.firstCapturedAt ?? captured.toISOString(),
    sources: {
      ranking: {
        url: STEAMDB_URL,
        title: 'SteamDB — Most Wishlisted Upcoming Steam Games',
        range: 'top 100 ranked products as displayed on the page',
        captureMethod,
        ...(sourceFile ? { sourceFile } : {}),
      },
      storeMetadata: {
        url: 'https://store.steampowered.com/api/appdetails',
        country: 'us',
        language: 'english',
        note: 'Official public Steam Store appdetails endpoint; no API key used.',
      },
    },
    limitations: METHODOLOGY.notes,
    items: products,
    categoryStats,
    screening,
  };
  snapshot.summary = summarizeSnapshot(snapshot);
  snapshot.quality = {
    rankedProducts: products.length,
    storeMetadataAvailable: products.length - missing.length,
    storeMetadataMissing: missing.length,
    missingTitles: missing.map((product) => product.title),
  };
  return snapshot;
}

export async function loadAllWeeks(dataDir) {
  let names;
  try {
    names = await readdir(path.join(dataDir, 'weeks'));
  } catch (error) {
    if (error?.code === 'ENOENT') return [];
    throw error;
  }
  const snapshots = [];
  for (const name of names.filter((entry) => /^\d{4}-W\d{2}\.json$/.test(entry)).sort()) {
    snapshots.push(await readJson(path.join(dataDir, 'weeks', name)));
  }
  return snapshots.sort((a, b) => a.week.localeCompare(b.week));
}

export async function loadWeekSnapshot(dataDir, week = 'latest') {
  const snapshots = await loadAllWeeks(dataDir);
  if (snapshots.length === 0) throw new Error('No weekly snapshots exist yet. Run refresh or import first.');
  if (week === 'latest') return snapshots.at(-1);
  const found = snapshots.find((snapshot) => snapshot.week === week);
  if (!found) throw new Error(`No snapshot found for ${week}. Available: ${snapshots.map((item) => item.week).join(', ')}.`);
  return found;
}

export async function finalizeArtifacts(dataDir, snapshots) {
  const ordered = [...snapshots].sort((a, b) => a.week.localeCompare(b.week));
  const trends = buildTrends(ordered);
  await writeJsonAtomic(path.join(dataDir, 'trends.json'), trends);
  let latestFiles = null;
  for (const snapshot of ordered) {
    const files = await writeReports(dataDir, snapshot, trends);
    if (snapshot.week === ordered.at(-1).week) latestFiles = files;
  }
  return { trends, files: latestFiles };
}

export async function saveSnapshot(dataDir, snapshot) {
  await writeJsonAtomic(weekPath(dataDir, snapshot.week), snapshot);
  const snapshots = await loadAllWeeks(dataDir);
  const { trends, files } = await finalizeArtifacts(dataDir, snapshots);
  return { snapshot, trends, files, trendsFile: path.join(dataDir, 'trends.json'), weekFile: weekPath(dataDir, snapshot.week) };
}

export async function refreshAnalysis({
  dataDir,
  config = {},
  force = false,
  now = new Date(),
  cookie = process.env.STEAMDB_COOKIE ?? '',
  fetchHtml = fetchSteamDbHtml,
  fetchStore = fetchStoreDetails,
  signal,
} = {}) {
  if (!dataDir) throw new Error('dataDir is required.');
  const profile = await loadOrCreateProfile(dataDir);
  const captured = now instanceof Date ? now : new Date(now);
  if (Number.isNaN(captured.getTime())) throw new Error('now must be a valid date/time.');
  const targetWeek = getIsoWeek(captured, 'Asia/Shanghai');
  const existing = await readJson(weekPath(dataDir, targetWeek), null);
  if (existing && !force) {
    throw new Error(`${targetWeek} already exists. Use force=true only when you intend to replace this week's snapshot.`);
  }
  const html = await fetchHtml({ cookie, timeoutMs: config.requestTimeoutMs ?? 25000, url: STEAMDB_URL });
  const rows = parseSteamDbHtml(html);
  const storeApps = await fetchStore(rows.map((row) => row.appId), {
    delayMs: config.storeDelayMs ?? 120,
    timeoutMs: config.storeTimeoutMs ?? 20000,
    signal,
  });
  const snapshot = buildSnapshot({
    rankingRows: rows,
    storeApps,
    profile,
    capturedAt: captured,
    existing,
    captureMethod: 'direct-fetch',
  });
  return saveSnapshot(dataDir, snapshot);
}

export async function importAnalysis({
  dataDir,
  config = {},
  sourcePath,
  force = false,
  capturedAt,
  fetchStore = fetchStoreDetails,
  signal,
} = {}) {
  if (!dataDir) throw new Error('dataDir is required.');
  if (!sourcePath) throw new Error('sourcePath is required.');
  const absolute = path.resolve(sourcePath);
  const info = await stat(absolute);
  const text = await readFile(absolute, 'utf8');
  let rows;
  let captureMethod;
  let embeddedCapturedAt;
  if (path.extname(absolute).toLowerCase() === '.json' || /^[\s]*[{[]/.test(text)) {
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      throw new Error(`The capture file is not valid JSON: ${errorMessage(error)}`);
    }
    embeddedCapturedAt = parsed?.capturedAt;
    rows = parseCaptureJson(parsed);
    captureMethod = 'browser-accessibility-json';
  } else {
    rows = parseSteamDbHtml(text);
    captureMethod = 'browser-saved-html';
  }
  const profile = await loadOrCreateProfile(dataDir);
  const captured = new Date(capturedAt ?? embeddedCapturedAt ?? info.mtimeMs);
  if (Number.isNaN(captured.getTime())) throw new Error('Could not determine a valid capture time.');
  const targetWeek = getIsoWeek(captured, 'Asia/Shanghai');
  const existing = await readJson(weekPath(dataDir, targetWeek), null);
  if (existing && !force) {
    throw new Error(`${targetWeek} already exists. Use force=true only when you intend to replace this week's snapshot.`);
  }
  const storeApps = await fetchStore(rows.map((row) => row.appId), {
    delayMs: config.storeDelayMs ?? 120,
    timeoutMs: config.storeTimeoutMs ?? 20000,
    signal,
  });
  const snapshot = buildSnapshot({
    rankingRows: rows,
    storeApps,
    profile,
    capturedAt: captured,
    existing,
    captureMethod,
    sourceFile: path.basename(absolute),
  });
  return saveSnapshot(dataDir, snapshot);
}

function cleanAnnotatedProduct(product) {
  const { category: _category, label: _label, rule: _rule, ...raw } = product;
  return annotateProduct(raw);
}

export async function rescreenAll(dataDir, profile) {
  const snapshots = await loadAllWeeks(dataDir);
  if (snapshots.length === 0) throw new Error('No weekly snapshots exist yet.');
  const normalizedProfile = normalizeProfile(profile);
  const updated = [];
  for (const snapshot of snapshots) {
    const products = snapshot.items.map(cleanAnnotatedProduct);
    const screening = screenItems(products, normalizedProfile);
    const next = {
      ...snapshot,
      items: products,
      screening,
      categoryStats: categoryStatsFor(products, screening),
    };
    next.summary = summarizeSnapshot(next);
    updated.push(next);
  }
  for (const snapshot of updated) await writeJsonAtomic(weekPath(dataDir, snapshot.week), snapshot);
  const { trends, files } = await finalizeArtifacts(dataDir, updated);
  return { snapshots: updated, trends, files };
}

export async function updateProfile(dataDir, patch) {
  const current = await loadOrCreateProfile(dataDir);
  const next = mergeProfile(current, patch);
  await saveProfile(dataDir, next);
  let reevaluated = null;
  try {
    reevaluated = await rescreenAll(dataDir, next);
  } catch (error) {
    if (!/No weekly snapshots/.test(errorMessage(error))) throw error;
  }
  return { profile: next, reevaluated };
}

/**
 * Ensure every stored week was screened with the current profile and current
 * taxonomy/rule versions. Re-screening only changes derived fields.
 */
export async function prepareReports(dataDir, week = 'latest') {
  const profile = await loadOrCreateProfile(dataDir);
  let snapshots = await loadAllWeeks(dataDir);
  if (snapshots.length === 0) throw new Error('No weekly snapshots exist yet. Run refresh or import first.');
  const stale = snapshots.some((snapshot) => (
    !snapshot.screening
    || snapshot.screening.profileFingerprint !== screenItems(snapshot.items.map(cleanAnnotatedProduct), profile).profileFingerprint
    || snapshot.screening.version !== METHODOLOGY.screeningVersion
    || snapshot.screening.taxonomyVersion !== METHODOLOGY.taxonomyVersion
  ));
  let trends;
  let files;
  if (stale) {
    const result = await rescreenAll(dataDir, profile);
    snapshots = result.snapshots;
    trends = result.trends;
    files = result.files;
  } else {
    trends = buildTrends(snapshots);
    await writeJsonAtomic(path.join(dataDir, 'trends.json'), trends);
    const final = await finalizeArtifacts(dataDir, snapshots);
    trends = final.trends;
  }
  let selected;
  if (week === 'latest') selected = snapshots.at(-1);
  else {
    selected = snapshots.find((snapshot) => snapshot.week === week);
    if (!selected) throw new Error(`No snapshot found for ${week}. Available: ${snapshots.map((item) => item.week).join(', ')}.`);
  }
  const reportsDir = path.resolve(dataDir, '..', 'reports');
  return {
    snapshot: selected,
    trends,
    files: {
      markdown: path.join(reportsDir, `${selected.week}.md`),
      csv: path.join(reportsDir, `${selected.week}.csv`),
      trends: path.join(reportsDir, 'trends.md'),
    },
    allWeeks: snapshots,
  };
}

export function trendsSummary(trends) {
  const latest = trends.weeks.at(-1);
  const lines = [
    `周度趋势：已记录 ${trends.weeks.length} 周，最新 ${latest.week}。`,
    `最新周非 DLC 游戏 ${latest.totals.eligibleGames} 款，关注者合计 ${latest.totals.followers.toLocaleString('en-US')}，7 日新增关注 ${latest.totals.gain7d.toLocaleString('en-US')}。`,
  ];
  const sorted = Object.values(latest.categories)
    .filter((category) => category.count > 0)
    .sort((a, b) => b.count - a.count || b.totalGain7d - a.totalGain7d);
  lines.push(`品类结构：${sorted.map((category) => `${category.label} ${category.count} 款（${category.sharePct}%）`).join('；')}。`);
  if (!trends.comparison) {
    lines.push('状态：首周基线已记录，尚未有下一周可做环比。');
  } else {
    const gap = trends.comparison.consecutiveWeeks === false
      ? `；相隔约 ${trends.comparison.spanWeeks} 周，缺少中间周快照，不是严格单周环比`
      : '';
    lines.push(`对比 ${trends.comparison.baselineWeek} → ${trends.comparison.currentWeek}${gap}：`);
    for (const [id, delta] of Object.entries(trends.comparison.deltas)) {
      const category = latest.categories[id];
      if (!category || (category.count === 0 && delta.countDelta === 0)) continue;
      const signed = (value, suffix) => `${value > 0 ? '+' : ''}${value ?? '—'}${suffix}`;
      lines.push(`- ${category.label}：${signed(delta.countDelta, ' 款')}，份额 ${signed(delta.shareDeltaPp, 'pp')}，关注者 ${signed(delta.followersChangePct, '%')}，7 日新增 ${signed(delta.gain7dChangePct, '%')}，小体量候选 ${signed(delta.candidateCountDelta, '')}。`);
    }
  }
  return lines.join('\n');
}
