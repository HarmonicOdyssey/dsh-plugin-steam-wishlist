import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SteamDbAccessError,
  SteamDbParseError,
  fetchSteamDbHtml,
  parseCaptureJson,
  parseSteamDbHtml,
  textFromHtml,
} from '../lib/steamdb.js';
import { parseLocalizedNumber } from '../lib/utils.js';
import { makeHtml, makeRankingRows } from './helpers.mjs';

test('parseSteamDbHtml parses 100 rows, removes markup, and keeps public metrics', () => {
  const rows = parseSteamDbHtml(makeHtml());
  assert.equal(rows.length, 100);
  assert.equal(rows[0].rank, 1);
  assert.equal(rows[0].appId, 900001);
  assert.equal(rows[0].titleRaw, 'Study Game 1');
  assert.equal(rows[0].follows, 19900);
  assert.equal(rows[0].gain7d, 101);
  assert.equal(rows[99].rank, 100);
  assert.equal(rows[99].follows, 10000);
});

test('HTML text decoding handles entities, badges and missing values', () => {
  assert.equal(textFromHtml('<td>A &amp; B&nbsp;<span class="badge">DLC</span></td>'), 'A & B DLC');
  assert.equal(parseLocalizedNumber('+41,113'), 41113);
  assert.equal(parseLocalizedNumber('538,422'), 538422);
  assert.equal(parseLocalizedNumber('—'), null);
  const rows = makeRankingRows();
  rows[14] = { ...rows[14], titleRaw: 'Songs &amp; Stories DLC', follows: null, gain7d: null };
  const html = makeHtml(rows);
  const parsed = parseSteamDbHtml(html);
  assert.equal(parsed[14].titleRaw, 'Songs &amp; Stories DLC');
  assert.equal(parsed[14].follows, null);
  assert.equal(parsed[14].gain7d, null);
});

test('parser rejects incomplete, duplicate or structurally changed pages', () => {
  assert.throws(() => parseSteamDbHtml(makeHtml(makeRankingRows(99))), SteamDbParseError);
  const rows = makeRankingRows();
  rows[5] = { ...rows[5], rank: 1 };
  assert.throws(() => parseSteamDbHtml(makeHtml(rows)), /Duplicate|missing/);
  assert.throws(() => parseSteamDbHtml('<html><body>changed</body></html>'), /No SteamDB ranking table/);
  assert.throws(() => parseSteamDbHtml(''), /empty/);
});

test('compact capture JSON supports accessible-table cells and named fields', () => {
  const named = makeRankingRows().map((row) => ({
    rank: row.rank,
    appId: row.appId,
    title: row.titleRaw,
    release: row.releaseText,
    price: row.priceText,
    follows: row.follows.toLocaleString('en-US'),
    gain7d: `+${row.gain7d.toLocaleString('en-US')}`,
  }));
  const parsed = parseCaptureJson({ rows: named });
  assert.equal(parsed.length, 100);
  assert.equal(parsed[0].follows, 19900);
  assert.equal(parsed[0].gain7d, 101);

  const cells = makeRankingRows().map((row) => ({
    rank: row.rank,
    appId: row.appId,
    cells: ['', row.titleRaw, '', '—', row.priceText, row.releaseText, row.follows.toLocaleString('en-US'), `+${row.gain7d}`],
  }));
  const parsedCells = parseCaptureJson({ capturedAt: '2026-12-20T03:00:00.000Z', rows: cells });
  assert.equal(parsedCells[42].titleRaw, 'Study Game 43');
  assert.equal(parsedCells[42].follows, 15700);
});

test('fetchSteamDbHtml sends optional cookie once and refuses Cloudflare challenge', async () => {
  let calls = 0;
  let seen;
  const html = await fetchSteamDbHtml({
    cookie: 'cf_clearance=example',
    fetchImpl: async (_url, options) => {
      calls += 1;
      seen = options;
      return new Response('<html>ok</html>', { status: 200 });
    },
  });
  assert.equal(html, '<html>ok</html>');
  assert.equal(calls, 1);
  assert.equal(seen.headers.Cookie, 'cf_clearance=example');
  assert.equal(seen.method, 'GET');

  let blockedCalls = 0;
  await assert.rejects(
    fetchSteamDbHtml({
      fetchImpl: async () => {
        blockedCalls += 1;
        return new Response('<title>Just a moment...</title>Checking your browser', { status: 403 });
      },
    }),
    (error) => error instanceof SteamDbAccessError && error.code === 'STEAMDB_ACCESS_BLOCKED' && error.status === 403,
  );
  assert.equal(blockedCalls, 1, 'blocked access must not be retried');
});
