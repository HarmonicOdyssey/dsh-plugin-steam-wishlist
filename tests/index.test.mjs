import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { apply, inject, name } from '../index.js';
import { buildSnapshot, saveSnapshot } from '../lib/pipeline.js';
import { makeRankingRows, makeStoreApps } from './helpers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function loadTools() {
  const tools = [];
  const ctx = {
    tools: {
      register(definition) {
        tools.push(definition);
        return () => {};
      },
    },
  };
  apply(ctx, {});
  return tools;
}

test('plugin exports a Host-only bundle with five model tools and valid output schemas', () => {
  assert.equal(name, 'steam-wishlist-radar');
  assert.deepEqual(inject, ['tools']);
  const tools = loadTools();
  assert.deepEqual(tools.map((tool) => tool.name), [
    'steam_wishlist_refresh',
    'steam_wishlist_import',
    'steam_wishlist_report',
    'steam_wishlist_trends',
    'steam_wishlist_profile',
  ]);
  for (const tool of tools) {
    assert.equal(tool.host, 'independent');
    assert.equal(tool.output.schema.type, 'object');
    assert.equal(tool.output.schema.required.includes('summary'), true);
    assert.equal(tool.parameters.type, 'object');
    assert.equal(tool.parameters.additionalProperties, false);
    assert.equal(tool.isConcurrencySafe({}), false);
    const rendered = tool.output.render({}, { summary: 'test summary' });
    assert.deepEqual(rendered, [{ type: 'text', text: 'test summary' }]);
  }
  const profileTool = tools.find((tool) => tool.name === 'steam_wishlist_profile');
  assert.deepEqual(profileTool.parameters.properties.action.enum, ['get', 'set']);
});

test('manifest, locales, patch and icon follow DSH bundle packaging rules', async () => {
  const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.name, 'dsh-plugin-steam-wishlist');
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
  assert.equal(pkg.type, 'module');
  assert.equal(pkg.engines.dsh, '^0.3.0-rc.4 || ^0.4.0-rc.2');
  assert.equal(pkg.exports['.'], './index.js');
  assert.equal(pkg.exports['./icon'], './icon.svg');
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml');
  for (const required of ['index.js', 'lib', 'cordis.patch.yml', 'locale/*.json', 'icon.svg', 'README.md', 'CHANGELOG.md']) {
    assert.ok(pkg.files.includes(required), required);
  }
  assert.ok(!pkg.files.includes('data'));
  assert.ok(!pkg.files.includes('reports'));
  const patch = await readFile(path.join(root, 'cordis.patch.yml'), 'utf8');
  assert.match(patch, /id: dsh-plugin-steam-wishlist/);
  assert.match(patch, /name: dsh-plugin-steam-wishlist/);
  for (const locale of ['zh', 'en']) {
    const json = JSON.parse(await readFile(path.join(root, 'locale', `${locale}.json`), 'utf8'));
    assert.ok(json.meta.title.length > 3);
    assert.ok(json.meta.description.includes('SteamDB'));
    assert.ok(json.meta.description.includes('Follows') || json.meta.description.includes('关注者'));
    assert.equal(json.meta.detail, undefined, 'README fallback is intentional; no unused detail document');
  }
  const icon = await readFile(path.join(root, 'icon.svg'), 'utf8');
  assert.match(icon, /width="36" height="36" viewBox="0 0 36 36"/);
  assert.ok(Buffer.byteLength(icon) < 256 * 1024);
  assert.ok(!/<script|onload=|<style|<image|<foreignObject/i.test(icon));
});

test('profile, report and trends tools wire through to persisted workspace artifacts', async (t) => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'steam-wishlist-index-test-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const dataDir = path.join(temp, 'data');
  const tools = Object.fromEntries(loadTools().map((tool) => [tool.name, tool]));

  const got = await tools.steam_wishlist_profile.execute({ action: 'get', dataDir }, {});
  assert.match(got.summary, /初始基准画像/);
  assert.equal(got.profile.isDefault, true);

  const saved = await tools.steam_wishlist_profile.execute({
    action: 'set',
    dataDir,
    profile: {
      label: '独立开发者测试画像',
      teamSize: 1,
      hoursPerWeek: 30,
      monthsAvailable: 12,
      budgetUsd: 2000,
      skills: { programming: 3, design: 3, writing: 2, art2d: 3, art3d: 1, audio: 2, marketing: 2 },
      preferredCategories: ['cozy_life_sim'],
    },
  }, {});
  assert.equal(saved.profile.isDefault, false);
  assert.equal(saved.profile.skillsConfirmed, true);
  assert.equal(saved.profile.label, '独立开发者测试画像');
  assert.equal(saved.affectedWeeks, 0);
  assert.match(saved.summary, /资源画像已保存/);

  const rows = makeRankingRows();
  rows[0] = { ...rows[0], titleRaw: 'Cozy Test', follows: 50000, gain7d: 500 };
  const stores = makeStoreApps(rows);
  stores[900001] = {
    success: true,
    data: {
      steam_appid: 900001,
      name: 'Cozy Test',
      type: 'game',
      is_free: false,
      short_description: 'A cozy farming life sim with romance and hand drawn art.',
      developers: ['Solo Studio'],
      publishers: ['Solo Studio'],
      genres: [{ id: 4, description: 'Casual' }, { id: 23, description: 'Indie' }, { id: 28, description: 'Simulation' }],
      categories: [{ id: 2, description: 'Single-player' }],
      release_date: { coming_soon: true, date: '2027' },
    },
  };
  const snapshot = buildSnapshot({ rankingRows: rows, storeApps: stores, profile: saved.profile, capturedAt: '2026-12-20T04:00:00Z' });
  await saveSnapshot(dataDir, snapshot);

  const report = await tools.steam_wishlist_report.execute({ dataDir }, {});
  assert.equal(report.week, '2026-W51');
  assert.match(report.summary, /优先验证 1/);
  assert.match(report.summary, /Cozy Test/);
  assert.ok(report.reportPath.endsWith(path.join('reports', '2026-W51.md')));
  assert.match(await readFile(report.reportPath, 'utf8'), /独立开发者测试画像/);
  assert.equal(report.dataPath, path.join(dataDir, 'weeks', '2026-W51.json'));

  const trends = await tools.steam_wishlist_trends.execute({ dataDir }, {});
  assert.deepEqual(trends.weeks, ['2026-W51']);
  assert.equal(trends.comparison, null);
  assert.match(trends.summary, /首周基线已记录/);
  assert.ok(trends.trendsFile.endsWith(path.join('data', 'trends.json')));
  assert.match(trends.summary, /趋势周报/);
});
