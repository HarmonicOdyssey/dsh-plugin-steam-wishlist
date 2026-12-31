import test from 'node:test';
import assert from 'node:assert/strict';
import { CATEGORY_BY_ID, classifyCategory } from '../lib/categories.js';
import { createDefaultProfile, mergeProfile, normalizeProfile, profileFingerprint } from '../lib/profile.js';
import { annotateProduct, buildTrends, screenItems } from '../lib/screening.js';
import { normalizeProduct } from '../lib/store.js';
import { fixedProfile } from './helpers.mjs';

const baseProduct = {
  rank: 1,
  appId: 123,
  title: 'Test',
  isDlc: false,
  type: 'game',
  genres: [],
  features: ['Single-player'],
  developers: ['Studio'],
  publishers: ['Studio'],
  shortDescription: 'A sufficiently detailed description of the actual game design and gameplay loop for testing.',
  isFree: false,
  storeMetadataAvailable: true,
  follows: 1000,
  gain7d: 10,
};

test('fixed taxonomy distinguishes cozy, simulation, horror, narrative and heavy categories', () => {
  const cases = [
    ['cozy_life_sim', { title: 'Witchbrook', genres: ['Indie', 'RPG', 'Simulation'], shortDescription: 'A spellbinding witch life-sim in a seaside town.' }],
    ['simulation_strategy', { title: 'Dust Front RTS', genres: ['Indie', 'Strategy'], shortDescription: 'A classic RTS with grand strategy elements and a non-linear campaign.' }],
    ['horror_survival', { title: 'Holstin', genres: ['Action', 'Adventure'], shortDescription: 'A psychological survival horror game in an eerie isolated town.' }],
    ['turn_based_rpg', { title: 'Threads of Time', genres: ['RPG'], shortDescription: 'An era-spanning, turn-based RPG with a party of heroes.' }],
    ['roguelike_arcade', { title: 'Crowsworn', genres: ['Action', 'Adventure', 'Simulation'], shortDescription: 'Explore a dark world in this action packed platformer.' }],
    ['multiplayer_online', { title: 'Deadlock', genres: ['Action'], features: ['Multi-player'], shortDescription: 'Deadlock is a multiplayer game in early development.' }],
    ['multiplayer_online', { title: 'We Are So Cooked', genres: ['Casual', 'Indie'], features: ['Single-player', 'Co-op'], shortDescription: 'A 1-4 player co-op stealth game built around physics with friends.' }],
    ['sandbox_survival', { title: 'Rooted', genres: ['Action', 'Adventure', 'Indie', 'Simulation'], features: ['Single-player', 'Co-op'], shortDescription: 'Explore a vast open world, salvage, build, craft and survive alone or with friends.' }],
    ['systems_sandbox', { title: 'Streets of Rogue 2', genres: ['Action', 'Adventure', 'Indie', 'RPG', 'Simulation'], shortDescription: 'A crazy immersive RPG sandbox in a randomly generated open world.' }],
    ['narrative_adventure', { title: 'ONTOS', genres: ['Action', 'Adventure', 'Indie'], shortDescription: 'A sci-fi mystery. Uncover cryptic experiments and piece together a narrative.' }],
    ['action_adventure', { title: 'Tides of Annihilation', genres: ['Action', 'Adventure'], shortDescription: 'An action-adventure game steeped in the legends of King Arthur.' }],
    ['puzzle_casual', { title: 'Small Puzzle', genres: ['Casual', 'Indie'], features: ['Single-player'], shortDescription: 'A relaxing picture puzzle with hand drawn levels.' }],
  ];
  for (const [expected, item] of cases) {
    assert.equal(classifyCategory(item).category, expected, item.title);
  }
  assert.equal(classifyCategory({ ...baseProduct, title: 'Expansion', isDlc: true, type: 'dlc' }).category, 'dlc');
});

test('normalizeProduct preserves observed public metrics and classifies DLC', () => {
  const row = { rank: 15, appId: 5006530, titleRaw: 'Songs of the Past DLC', priceText: '—', ratingText: '—', discountText: '', releaseText: 'Soon', follows: null, gain7d: null };
  const dlc = normalizeProduct(row, { success: true, data: { type: 'dlc', name: 'Songs of the Past', developers: ['CD PROJEKT RED', null, '  '], publishers: [null, ''], categories: [{ description: 'Downloadable Content' }, null], genres: [null, { description: 'Action' }] } });
  assert.equal(dlc.isDlc, true);
  assert.equal(dlc.type, 'dlc');
  assert.equal(dlc.title, 'Songs of the Past');
  assert.equal(dlc.follows, null);
  assert.deepEqual(dlc.developers, ['CD PROJEKT RED']);
  assert.deepEqual(dlc.publishers, []);
  assert.deepEqual(dlc.genres, ['Action']);

  const game = normalizeProduct(
    { rank: 64, appId: 1228610, titleRaw: 'KARLSON', priceText: '—', ratingText: '—', discountText: '', releaseText: 'Soon', follows: 163447, gain7d: 135 },
    { success: true, data: { type: 'game', name: 'KARLSON', is_free: false, short_description: 'Combine an FPS, Parkour, Slowmo and Milk.', developers: ['Dani'], publishers: ['Dani'], genres: [{ description: 'Action' }, { description: 'Adventure' }, { description: 'Casual' }, { description: 'Indie' }], categories: [{ description: 'Single-player' }, { description: 'Multi-player' }] } },
  );
  assert.equal(game.follows, 163447);
  assert.equal(game.gain7d, 135);
  assert.equal(game.isDlc, false);
});

test('scope and resource scoring reproduce a transparent priority candidate', () => {
  const product = annotateProduct({
    ...baseProduct,
    rank: 64,
    appId: 1228610,
    title: 'KARLSON',
    genres: ['Action', 'Adventure', 'Casual', 'Indie'],
    features: ['Single-player', 'Multi-player'],
    developers: ['Dani'],
    publishers: ['Dani'],
    shortDescription: 'What do you get if you combine an FPS, Parkour, Slowmo and Milk? The milk-infused man will stop at nothing.',
    follows: 163447,
    gain7d: 135,
  });
  const screening = screenItems([product], normalizeProfile(fixedProfile));
  const result = screening.items[0];
  assert.equal(result.category, 'roguelike_arcade');
  assert.equal(result.scopeScore, 69);
  assert.equal(result.resourceFitScore, 60);
  assert.equal(result.recommendation, 'priority_validate');
  assert.equal(result.scopeVerdict, 'small_scope_candidate');
  assert.ok(result.scopeSignals.positive.some((signal) => signal.includes('Dani')));
  assert.equal(result.resourceDetail.availableHours, 779);
});

test('DLC is excluded and preferred/avoided categories change resource fit', () => {
  const dlc = { ...baseProduct, appId: 2, title: 'DLC', isDlc: true, type: 'dlc' };
  const karlson = annotateProduct({ ...baseProduct, appId: 3, title: 'KARLSON', genres: ['Action', 'Adventure', 'Casual', 'Indie'], developers: ['Dani'], publishers: ['Dani'], shortDescription: 'An FPS with parkour and slow motion.' });
  const baseline = screenItems([dlc, karlson], normalizeProfile(fixedProfile));
  assert.equal(baseline.items.find((item) => item.appId === 2).recommendation, 'exclude');
  assert.equal(baseline.items.find((item) => item.appId === 3).resourceFitScore, 60);

  const preferred = screenItems([karlson], normalizeProfile({ ...fixedProfile, preferredCategories: ['roguelike_arcade'] })).items[0];
  assert.equal(preferred.resourceFitScore, 68);
  assert.equal(preferred.resourceDetail.preferred, true);

  const avoided = screenItems([karlson], normalizeProfile({ ...fixedProfile, avoidCategories: ['roguelike_arcade'] })).items[0];
  assert.equal(avoided.resourceFitScore, 25);
  assert.equal(avoided.recommendation, 'avoid');
});

test('profiles validate controlled values and merge preserves omitted fields', () => {
  assert.throws(() => normalizeProfile({ ...fixedProfile, teamSize: 0 }), /teamSize/);
  assert.throws(() => normalizeProfile({ ...fixedProfile, skills: { ...fixedProfile.skills, programming: 4 } }), /programming/);
  assert.throws(() => normalizeProfile({ ...fixedProfile, preferredCategories: ['unknown'] }), /unknown category/);
  assert.throws(() => normalizeProfile({ ...fixedProfile, preferredCategories: ['cozy_life_sim'], avoidCategories: ['cozy_life_sim'] }), /both preferred and avoided/);
  const merged = mergeProfile(normalizeProfile(fixedProfile), { hoursPerWeek: 35, skills: { audio: 2 } }, new Date('2026-12-20T04:00:00Z'));
  assert.equal(merged.hoursPerWeek, 35);
  assert.equal(merged.skills.audio, 2);
  assert.equal(merged.skills.programming, 3);
  assert.equal(merged.isDefault, false);
  assert.notEqual(profileFingerprint(merged), profileFingerprint(fixedProfile));
  assert.equal(CATEGORY_BY_ID.cozy_life_sim.smallTeamBaseline, 72);
  const knownFactsOnly = mergeProfile(createDefaultProfile(), { hoursPerWeek: 40, monthsAvailable: 3, budgetUsd: 1000 });
  assert.equal(knownFactsOnly.skillsConfirmed, false, 'placeholder skills must not become confirmed just because other facts were set');
  assert.match(knownFactsOnly.label, /我的资源画像/);
});

test('first-week trends contain a baseline and never fabricate a comparison', () => {
  const screening = screenItems([annotateProduct({ ...baseProduct, categoryHint: null })], normalizeProfile(fixedProfile));
  const snapshot = {
    week: '2026-W51',
    capturedAt: '2026-12-20T00:00:00.000Z',
    items: [{ ...baseProduct, category: 'action_adventure' }],
    screening,
    categoryStats: { eligibleGames: 1, excludedDlcOrOther: 0, categories: { action_adventure: { id: 'action_adventure', label: '动作冒险 / 动作 RPG', count: 1, sharePct: 100, totalFollowers: 1000, medianFollowers: 1000, totalGain7d: 10, medianGain7d: 10, gainRatePct: 1, avgRank: 1, candidateCount: 0, priorityCount: 0 } } },
  };
  const trends = buildTrends([snapshot]);
  assert.equal(trends.weeks.length, 1);
  assert.equal(trends.comparison, null);
  assert.equal(trends.categorySeries.action_adventure[0].count, 1);
  const later = { ...snapshot, week: '2026-W53', capturedAt: '2026-12-31T02:22:56.066Z' };
  const gap = buildTrends([snapshot, later]);
  assert.equal(gap.comparison.baselineWeek, '2026-W51');
  assert.equal(gap.comparison.currentWeek, '2026-W53');
  assert.equal(gap.comparison.spanDays, 11);
  assert.equal(gap.comparison.spanWeeks, 2);
  assert.equal(gap.comparison.consecutiveWeeks, false);
});
