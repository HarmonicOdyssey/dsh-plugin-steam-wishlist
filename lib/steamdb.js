import { parseLocalizedNumber } from './utils.js';

export const STEAMDB_URL = 'https://steamdb.info/stats/mostwished/';
export const EXPECTED_ROWS = 100;

const ENTITY_MAP = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

export class SteamDbAccessError extends Error {
  constructor(message, { status = null } = {}) {
    super(message);
    this.name = 'SteamDbAccessError';
    this.code = 'STEAMDB_ACCESS_BLOCKED';
    this.status = status;
  }
}

export class SteamDbParseError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'SteamDbParseError';
    this.code = 'STEAMDB_PARSE_FAILED';
    this.details = details;
  }
}

export function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, entity) => {
    if (entity[0] === '#') {
      const code = entity[1]?.toLowerCase() === 'x'
        ? Number.parseInt(entity.slice(2), 16)
        : Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
    }
    return ENTITY_MAP[entity.toLowerCase()] ?? whole;
  });
}

export function textFromHtml(html) {
  return decodeEntities(
    String(html)
      .replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<\/(?:td|th|span|div|p|a|strong|small|abbr|time)>/gi, ' ')
      .replace(/<[^>]*>/g, ' '),
  )
    .replace(/[\u200b\u200c\u200d\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function findTable(html) {
  const candidates = [...html.matchAll(/<table\b([^>]*)>([\s\S]*?)<\/table>/gi)];
  if (candidates.length === 0) return null;
  let best = null;
  let bestScore = -1;
  for (const candidate of candidates) {
    const attrs = candidate[1] ?? '';
    const body = candidate[2] ?? '';
    const links = (body.match(/\/app\/\d+/g) ?? []).length;
    const idBonus = /most.?wish|wishlist/i.test(attrs) ? 10000 : 0;
    const score = links + idBonus;
    if (links > 0 && score > bestScore) {
      best = { attrs, body };
      bestScore = score;
    }
  }
  return best;
}

function headerIndexes(headers, cells, titleIndex) {
  const normalized = headers.map((header) => header.toLowerCase());
  const find = (pattern) => normalized.findIndex((header) => pattern.test(header));
  let rank = find(/^#|^rank|^no\.?$/);
  let discount = find(/discount|^%$/);
  let price = find(/price/);
  let rating = find(/rating/);
  let release = find(/release/);
  let follows = find(/follows?/);
  let gain = find(/gain/);
  if (headers.length === cells) {
    if (rank < 0) rank = 0;
    if (follows >= 0 && gain >= 0 && release >= 0) {
      return { rank, title: titleIndex, discount, price, rating, release, follows, gain };
    }
  }
  // SteamDB's default desktop table: rank, icon, name, discount, price, rating, release, follows, 7d gain.
  rank = 0;
  if (titleIndex >= 1) {
    return {
      rank,
      title: titleIndex,
      discount: titleIndex + 1,
      price: titleIndex + 2,
      rating: titleIndex + 3,
      release: titleIndex + 4,
      follows: titleIndex + 5,
      gain: titleIndex + 6,
    };
  }
  return null;
}

function cleanText(cellHtml) {
  return textFromHtml(cellHtml)
    .replace(/\s+/g, ' ')
    .trim();
}

function extractCells(rowHtml, tag) {
  return [...rowHtml.matchAll(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'gi'))]
    .map((match) => match[1] ?? '');
}

function normalizeTableRow(values) {
  return {
    rank: values.rank,
    appId: values.appId,
    titleRaw: values.titleRaw,
    discountText: values.discountText,
    ratingText: values.ratingText,
    priceText: values.priceText,
    releaseText: values.releaseText,
    follows: parseLocalizedNumber(values.followsText),
    gain7d: parseLocalizedNumber(values.gainText),
    followsText: values.followsText,
    gain7dText: values.gainText,
  };
}

function validateRanking(rows) {
  if (!Array.isArray(rows) || rows.length !== EXPECTED_ROWS) {
    throw new SteamDbParseError(
      `Expected ${EXPECTED_ROWS} ranked products, parsed ${Array.isArray(rows) ? rows.length : 0}. The page layout may have changed.`,
      { parsed: Array.isArray(rows) ? rows.length : 0 },
    );
  }
  const seenRanks = new Set();
  const seenApps = new Set();
  for (const row of rows) {
    if (!Number.isInteger(row.rank) || row.rank < 1 || row.rank > EXPECTED_ROWS) {
      throw new SteamDbParseError(`Invalid rank: ${JSON.stringify(row.rank)}.`);
    }
    if (!Number.isInteger(row.appId) || row.appId <= 0) {
      throw new SteamDbParseError(`Missing Steam AppID for rank ${row.rank}.`);
    }
    if (!row.titleRaw) throw new SteamDbParseError(`Missing product name for rank ${row.rank}.`);
    if (seenRanks.has(row.rank) || seenApps.has(row.appId)) {
      throw new SteamDbParseError(`Duplicate rank or AppID near rank ${row.rank}.`);
    }
    seenRanks.add(row.rank);
    seenApps.add(row.appId);
  }
  for (let rank = 1; rank <= EXPECTED_ROWS; rank += 1) {
    if (!seenRanks.has(rank)) throw new SteamDbParseError(`Rank ${rank} is missing.`);
  }
  return rows.sort((a, b) => a.rank - b.rank);
}

/**
 * Parse a SteamDB Most Wishlisted HTML page saved from a browser or fetched directly.
 * @param {string} html
 */
export function parseSteamDbHtml(html) {
  if (typeof html !== 'string' || html.length === 0) {
    throw new SteamDbParseError('The source HTML is empty.');
  }
  const table = findTable(html);
  if (!table) throw new SteamDbParseError('No SteamDB ranking table was found in the HTML.');
  const headerHtml = table.body.match(/<thead\b[^>]*>[\s\S]*?<\/thead>/i)?.[0]
    ?? table.body.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/i)?.[0]
    ?? '';
  const headers = extractCells(headerHtml, 'th').map(cleanText);
  const bodyHtml = table.body.replace(/<thead\b[^>]*>[\s\S]*?<\/thead>/gi, '');
  const rowHtmls = [...bodyHtml.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map((match) => match[1] ?? '');
  const parsed = [];

  for (const rowHtml of rowHtmls) {
    const cells = extractCells(rowHtml, 'td');
    if (cells.length < 6) continue;
    let titleIndex = -1;
    let appId = null;
    for (let index = 0; index < cells.length; index += 1) {
      const text = cleanText(cells[index]);
      const link = cells[index].match(/href\s*=\s*["'][^"']*\/app\/(\d+)/i);
      if (link && text.length > 0) {
        titleIndex = index;
        appId = Number(link[1]);
        break;
      }
    }
    if (titleIndex < 0 || !appId) continue;
    const mapping = headerIndexes(headers, cells.length, titleIndex);
    if (!mapping) continue;
    const rankText = cleanText(cells[mapping.rank] ?? '');
    const rank = Number(rankText.match(/\d+/)?.[0]);
    if (!Number.isInteger(rank)) continue;
    const get = (index) => (index >= 0 && index < cells.length ? cleanText(cells[index]) : '');
    const normalized = normalizeTableRow({
      rank,
      appId,
      titleRaw: cleanText(cells[mapping.title]),
      discountText: get(mapping.discount),
      ratingText: get(mapping.rating),
      priceText: get(mapping.price) || '—',
      releaseText: get(mapping.release) || '—',
      followsText: get(mapping.follows),
      gainText: get(mapping.gain),
    });
    parsed.push(normalized);
  }
  return validateRanking(parsed);
}

/**
 * Import the compact capture used by the analysis workspace. Each row may contain
 * either accessible-table cells or plain named fields.
 */
export function parseCaptureJson(input) {
  const rawRows = Array.isArray(input) ? input : input?.rows;
  if (!Array.isArray(rawRows)) throw new SteamDbParseError('Capture JSON must contain a rows array.');
  const parsed = [];
  for (const raw of rawRows) {
    const row = typeof raw === 'object' && raw !== null ? raw : {};
    if (Array.isArray(row.cells)) {
      const cells = [...row.cells];
      if (/^\d+\.$/.test(cells[0] ?? '')) cells.shift();
      if (cells.length < 8) continue;
      parsed.push(normalizeTableRow({
        rank: Number(row.rank),
        appId: Number(row.appId),
        titleRaw: String(cells[1] ?? '').trim(),
        discountText: String(cells[2] ?? ''),
        ratingText: String(cells[3] ?? ''),
        priceText: String(cells[4] ?? '—'),
        releaseText: String(cells[5] ?? '—'),
        followsText: String(cells[6] ?? ''),
        gainText: String(cells[7] ?? ''),
      }));
    } else {
      parsed.push(normalizeTableRow({
        rank: Number(row.rank),
        appId: Number(row.appId),
        titleRaw: String(row.titleRaw ?? row.title ?? row.name ?? '').trim(),
        discountText: String(row.discountText ?? ''),
        ratingText: String(row.ratingText ?? ''),
        priceText: String(row.priceText ?? row.price ?? '—'),
        releaseText: String(row.releaseText ?? row.release ?? '—'),
        followsText: String(row.followsText ?? row.follows ?? ''),
        gainText: String(row.gain7dText ?? row.gain7d ?? row.gain ?? ''),
      }));
    }
  }
  return validateRanking(parsed);
}

export async function fetchSteamDbHtml({
  url = STEAMDB_URL,
  cookie = '',
  timeoutMs = 25000,
  fetchImpl = fetch,
} = {}) {
  const headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9',
    'Cache-Control': 'no-cache',
  };
  if (cookie) headers.Cookie = cookie;
  let response;
  try {
    response = await fetchImpl(url, {
      method: 'GET',
      redirect: 'follow',
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw new SteamDbAccessError(`Could not reach SteamDB: ${error instanceof Error ? error.message : String(error)}`);
  }
  const html = await response.text();
  const challenged = /just a moment|checking your browser|cf-chl|cf-browser-verification|challenge-platform|verify you are human/i.test(html);
  if (!response.ok || challenged) {
    throw new SteamDbAccessError(
      `SteamDB returned HTTP ${response.status}${challenged ? ' with a browser challenge' : ''}. No bypass was attempted. Open ${STEAMDB_URL} in your real browser, then either set STEAMDB_COOKIE or save the HTML and use steam_wishlist_import.`,
      { status: response.status },
    );
  }
  return html;
}
