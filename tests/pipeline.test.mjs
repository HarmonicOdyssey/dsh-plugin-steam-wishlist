import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile, access } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildSnapshot,
  importAnalysis,
  loadAllWeeks,
  loadOrCreateProfile,
  prepareReports,
  refreshAnalysis,
  saveSnapshot,
  updateProfile,
} from '../lib/pipeline.js';
import { createDefaultProfile, normalizeProfile } from '../lib/profile.js';
import { parseCaptureJson } from '../lib/steamdb.js';
import { fixedProfile, makeHtml, makeRankingRows, makeStoreApps } from './helpers.mjs';

const rawUrl = new URL('../data/raw/steamdb-2026-W51.rows.json', import.meta.url);
const storeUrl = new URL('../data/raw/store-2026-W51.json', import.meta.url);
const raw = JSON.parse(await readFile(rawUrl, 'utf8'));
const store = JSON.parse(await readFile(storeUrl, 'utf8'));
const realRows = parseCaptureJson(raw);

async function tempDir(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'steam-wishlist-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test('real 2026-W51 capture builds 100 ranked items with 97 standalone games', async () => {
  const snapshot = buildSnapshot({
    rankingRows: realRows,
    storeApps: store.apps,
    profile: normalizeProfile(fixedProfile),
    capturedAt: raw.capturedAt,
    captureMethod: 'browser-accessibility-json',
  });
  assert.equal(snapshot.week, '2026-W51');
  assert.equal(snapshot.items.length, 100);
  assert.equal(snapshot.quality.storeMetadataAvailable, 100);
  assert.equal(snapshot.categoryStats.eligibleGames, 97);
  assert.equal(snapshot.categoryStats.excludedDlcOrOther, 3);
  assert.deepEqual(snapshot.items.filter((item) => item.isDlc).map((item) => item.rank), [15, 31, 75]);
  const totalFollowers = snapshot.items.filter((item) => !item.isDlc).reduce((sum, item) => sum + item.follows, 0);
  const totalGain = snapshot.items.filter((item) => !item.isDlc).reduce((sum, item) => sum + item.gain7d, 0);
  assert.equal(totalFollowers, 6732159);
  assert.equal(totalGain, 150314);
  const categoryCount = Object.values(snapshot.categoryStats.categories).reduce((sum, category) => sum + category.count, 0);
  assert.equal(categoryCount, 97);
  const priorityTitles = snapshot.screening.items.filter((item) => item.recommendation === 'priority_validate').map((item) => item.title);
  for (const title of ['KARLSON', 'Dust Front RTS', 'PVKK: Planetenverteidigungskanonenkommandant', 'Grave Seasons']) {
    assert.ok(priorityTitles.includes(title), title);
  }
  assert.ok(!priorityTitles.includes('The Witcher 4'));
  assert.ok(!priorityTitles.includes('Deadlock'));
  assert.equal(snapshot.summary.excluded, 3);
  assert.equal(snapshot.summary.avoid, 0);
  assert.equal(snapshot.summary.priority, 10);
  assert.equal(snapshot.summary.consider, 6);
});

test('saving a week writes the snapshot, report, CSV, trend JSON and trend Markdown', async (t) => {
  const dataDir = path.join(await tempDir(t), 'data');
  await loadOrCreateProfile(dataDir);
  const snapshot = buildSnapshot({ rankingRows: realRows, storeApps: store.apps, profile: normalizeProfile(fixedProfile), capturedAt: raw.capturedAt });
  const result = await saveSnapshot(dataDir, snapshot);
  assert.match(result.files.markdown, /2026-W51\.md$/);
  const report = await readFile(result.files.markdown, 'utf8');
  assert.match(report, /愿望单数量不公开|Number of wishlists is unknown/);
  assert.match(report, /Follows（关注者）/);
  assert.match(report, /优先验证/);
  assert.match(report, /KARLSON/);
  assert.match(report, /本周为趋势基线/);
  assert.match(report, /非 DLC 游戏条目/);
  const csv = await readFile(result.files.csv, 'utf8');
  assert.ok(csv.startsWith('\ufeffweek,'));
  assert.equal(csv.split('\r\n').filter(Boolean).length, 101);
  assert.equal((await readFile(result.files.trends, 'utf8')).includes('目前只有一个周快照'), true);
  const trends = JSON.parse(await readFile(result.trendsFile, 'utf8'));
  assert.equal(trends.comparison, null);
  assert.equal(trends.latestWeek, '2026-W51');
  assert.equal(trends.weeks[0].totals.eligibleGames, 97);
  assert.equal(trends.weeks[0].totals.followers, 6732159);
});

test('a second ISO week produces real week-over-week category and screening deltas', async (t) => {
  const dataDir = path.join(await tempDir(t), 'data');
  await loadOrCreateProfile(dataDir);
  const first = buildSnapshot({ rankingRows: realRows, storeApps: store.apps, profile: normalizeProfile(fixedProfile), capturedAt: raw.capturedAt });
  await saveSnapshot(dataDir, first);

  const rows2 = structuredClone(realRows);
  const stores2 = structuredClone(store.apps);
  // Reclassify Tides of Annihilation from action/adventure to a small puzzle game in the next week.
  rows2[19].follows += 1000;
  rows2[19].gain7d += 100;
  stores2[3292470].data.genres = [{ id: 4, description: 'Casual' }, { id: 23, description: 'Indie' }];
  stores2[3292470].data.short_description = 'A relaxing picture puzzle with hand drawn levels and no combat.';
  const second = buildSnapshot({ rankingRows: rows2, storeApps: stores2, profile: normalizeProfile(fixedProfile), capturedAt: '2026-12-27T04:00:00.000Z' });
  assert.equal(second.week, '2026-W52');
  const saved = await saveSnapshot(dataDir, second);
  assert.equal(saved.trends.weeks.length, 2);
  assert.ok(saved.trends.comparison);
  assert.equal(saved.trends.comparison.baselineWeek, '2026-W51');
  assert.equal(saved.trends.comparison.currentWeek, '2026-W52');
  assert.equal(saved.trends.comparison.spanWeeks, 1);
  assert.equal(saved.trends.comparison.consecutiveWeeks, true);
  assert.equal(saved.trends.comparison.deltas.action_adventure.countDelta, -1);
  assert.equal(saved.trends.comparison.deltas.puzzle_casual.countDelta, 1);
  assert.equal(saved.trends.comparison.deltas.puzzle_casual.shareDeltaPp, 1);
  assert.equal(saved.trends.weeks[1].totals.followers - saved.trends.weeks[0].totals.followers, 1000);
  assert.ok(saved.trends.comparison.deltas.action_adventure.followersChangePct < 0);
  const trendReport = await readFile(saved.files.trends, 'utf8');
  assert.match(trendReport, /最新周环比（2026-W51 → 2026-W52）/);
  assert.match(trendReport, /解谜 \/ 休闲/);
  assert.equal((await loadAllWeeks(dataDir)).length, 2);
});

test('refresh fetches once, refuses duplicate week before network, and supports explicit force', async (t) => {
  const dataDir = path.join(await tempDir(t), 'data');
  await loadOrCreateProfile(dataDir);
  const rows = makeRankingRows();
  const html = makeHtml(rows);
  let fetchCalls = 0;
  let storeCalls = 0;
  let cookieSeen = null;
  const fetchHtml = async (options) => {
    fetchCalls += 1;
    cookieSeen = options.cookie;
    return html;
  };
  const fetchStore = async (ids) => {
    storeCalls += 1;
    assert.equal(ids.length, 100);
    return makeStoreApps(rows);
  };
  const first = await refreshAnalysis({ dataDir, now: new Date('2026-12-20T04:00:00Z'), cookie: 'session=example', fetchHtml, fetchStore });
  assert.equal(first.snapshot.week, '2026-W51');
  assert.equal(first.snapshot.sources.ranking.captureMethod, 'direct-fetch');
  assert.equal(fetchCalls, 1);
  assert.equal(storeCalls, 1);
  assert.equal(cookieSeen, 'session=example');

  await assert.rejects(
    refreshAnalysis({ dataDir, now: new Date('2026-12-20T05:00:00Z'), fetchHtml, fetchStore }),
    /already exists/,
  );
  assert.equal(fetchCalls, 1, 'duplicate week must be rejected before any network call');
  const forced = await refreshAnalysis({ dataDir, now: new Date('2026-12-20T05:00:00Z'), force: true, fetchHtml, fetchStore });
  assert.equal(forced.snapshot.week, '2026-W51');
  assert.equal(forced.snapshot.firstCapturedAt, first.snapshot.firstCapturedAt);
  assert.equal(fetchCalls, 2);
});

test('import reads compact browser capture JSON and builds the real baseline', async (t) => {
  const dataDir = path.join(await tempDir(t), 'data');
  let received = 0;
  const result = await importAnalysis({
    dataDir,
    sourcePath: fileURLToPath(rawUrl),
    fetchStore: async (ids) => {
      received = ids.length;
      return store.apps;
    },
  });
  assert.equal(received, 100);
  assert.equal(result.snapshot.week, '2026-W51');
  assert.equal(result.snapshot.sources.ranking.captureMethod, 'browser-accessibility-json');
  assert.equal(result.snapshot.sources.ranking.sourceFile, 'steamdb-2026-W51.rows.json');
  assert.equal(result.snapshot.quality.storeMetadataAvailable, 100);
  assert.equal(result.snapshot.summary.priority, 10);
  await access(result.files.markdown);
  await access(result.files.csv);
  await access(result.files.trends);
});

test('profile updates persist, re-screen recorded weeks and refresh reports', async (t) => {
  const dataDir = path.join(await tempDir(t), 'data');
  const defaults = await loadOrCreateProfile(dataDir);
  assert.equal(defaults.isDefault, true);
  const snapshot = buildSnapshot({ rankingRows: realRows, storeApps: store.apps, profile: defaults, capturedAt: raw.capturedAt });
  assert.equal(snapshot.screening.profile.isDefault, true);
  await saveSnapshot(dataDir, snapshot);

  const changed = await updateProfile(dataDir, {
    label: '三人小团队的真实测试画像',
    teamSize: 3,
    hoursPerWeek: 40,
    monthsAvailable: 12,
    budgetUsd: 5000,
    skills: { programming: 3, design: 3, writing: 2, art2d: 3, art3d: 2, audio: 2, marketing: 2 },
    preferredCategories: ['cozy_life_sim'],
  });
  assert.equal(changed.profile.isDefault, false);
  assert.equal(changed.profile.skillsConfirmed, true);
  assert.equal(changed.profile.teamSize, 3);
  assert.equal(changed.reevaluated.snapshots.length, 1);
  const persisted = JSON.parse(await readFile(path.join(dataDir, 'profile.json'), 'utf8'));
  assert.equal(persisted.label, '三人小团队的真实测试画像');
  const [week] = await loadAllWeeks(dataDir);
  assert.equal(week.screening.profile.label, '三人小团队的真实测试画像');
  assert.notEqual(week.screening.profileFingerprint, snapshot.screening.profileFingerprint);
  assert.equal(week.screening.items.find((item) => item.title === 'KARLSON').resourceDetail.preferred, false);
  assert.ok(week.screening.items.find((item) => item.title === 'KARLSON').resourceFitScore > snapshot.screening.items.find((item) => item.title === 'KARLSON').resourceFitScore);
  assert.ok(week.screening.items.find((item) => item.category === 'cozy_life_sim').resourceDetail.preferred);
  const report = await readFile(path.join(dataDir, '..', 'reports', '2026-W51.md'), 'utf8');
  assert.match(report, /三人小团队的真实测试画像/);
  assert.doesNotMatch(report, /当前仍是初始示例画像/);
  const prepared = await prepareReports(dataDir, 'latest');
  assert.equal(prepared.snapshot.week, '2026-W51');
});
