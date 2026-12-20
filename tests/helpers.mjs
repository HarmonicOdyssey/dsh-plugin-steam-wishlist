export function makeRankingRows(count = 100, overrides = {}) {
  const rows = [];
  for (let rank = 1; rank <= count; rank += 1) {
    const appId = 900000 + rank;
    const base = {
      rank,
      appId,
      titleRaw: `Study Game ${rank}`,
      priceText: '—',
      ratingText: '—',
      discountText: '',
      releaseText: '2027',
      follows: 10000 + (count - rank) * 100,
      gain7d: 100 + rank,
    };
    rows.push({ ...base, ...(overrides[rank] ?? {}) });
  }
  return rows;
}

export function makeStoreApps(rows, overrides = {}) {
  const apps = {};
  for (const row of rows) {
    const generatedDescription = 'A concise indie action adventure with a compact handcrafted campaign.';
    const generated = {
      success: true,
      data: {
        steam_appid: row.appId,
        name: row.titleRaw,
        type: 'game',
        is_free: false,
        short_description: generatedDescription,
        developers: [`Studio ${row.rank}`],
        publishers: [`Studio ${row.rank}`],
        genres: [{ id: 1, description: 'Action' }, { id: 2, description: 'Adventure' }],
        categories: [{ id: 2, description: 'Single-player' }],
        release_date: { coming_soon: true, date: row.releaseText },
        price_overview: undefined,
      },
    };
    apps[row.appId] = overrides[row.appId] ?? generated;
  }
  return apps;
}

export function makeHtml(rows = makeRankingRows()) {
  const body = rows.map((row) => {
    const price = row.priceText ?? '—';
    const titleEscaped = row.titleRaw.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    return [
      `<tr data-appid="${row.appId}">`,
      `<td>${row.rank}.</td>`,
      '<td><img src="https://cdn.cloudflare.steamstatic.com/steam/apps/x/header.jpg"></td>',
      `<td><a href="https://steamdb.info/app/${row.appId}/">${titleEscaped}</a></td>`,
      `<td>${row.discountText ?? ''}</td>`,
      `<td>${price}</td>`,
      `<td>${row.ratingText ?? '—'}</td>`,
      `<td>${row.releaseText ?? '—'}</td>`,
      `<td>${row.follows === null ? '—' : row.follows.toLocaleString('en-US')}</td>`,
      `<td>${row.gain7d === null ? '—' : `+${row.gain7d.toLocaleString('en-US')}`}</td>`,
      '</tr>',
    ].join('');
  }).join('\n');
  return [
    '<!doctype html><html><head><title>Most Wishlisted Games on Steam · SteamDB</title></head><body>',
    '<table id="table-most-wished" class="table">',
    '<thead><tr><th>#</th><th></th><th>Name</th><th>%</th><th>Price</th><th>Rating</th><th>Release</th><th>Follows</th><th>7d Gain</th></tr></thead>',
    `<tbody>${body}</tbody>`,
    '</table>',
    '<footer>Number of wishlists is unknown as Steam does not publicise it.</footer>',
    '</body></html>',
  ].join('\n');
}

export const fixedProfile = {
  schemaVersion: 1,
  isDefault: false,
  skillsConfirmed: true,
  label: '测试画像',
  teamSize: 1,
  hoursPerWeek: 20,
  monthsAvailable: 9,
  budgetUsd: 500,
  skills: {
    programming: 3,
    design: 2,
    writing: 1,
    art2d: 1,
    art3d: 0,
    audio: 0,
    marketing: 1,
  },
  preferredCategories: [],
  avoidCategories: [],
  notes: 'unit test',
  updatedAt: '2026-12-20T00:00:00.000Z',
};
