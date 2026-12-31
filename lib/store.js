const STORE_DETAILS_URL = 'https://store.steampowered.com/api/appdetails';

function sleep(milliseconds, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new Error('Aborted'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, milliseconds);
    function onAbort() {
      clearTimeout(timer);
      reject(signal.reason ?? new Error('Aborted'));
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function trimStoreData(data) {
  return {
    steam_appid: data.steam_appid,
    name: data.name,
    type: data.type,
    is_free: data.is_free,
    short_description: data.short_description,
    developers: data.developers,
    publishers: data.publishers,
    genres: data.genres,
    categories: data.categories,
    release_date: data.release_date,
    price_overview: data.price_overview,
    supported_languages: data.supported_languages,
    platforms: data.platforms,
  };
}

/**
 * Fetch public metadata from Steam's official store appdetails endpoint.
 * No Steam Web API key is needed. The endpoint is one app per request.
 */
export async function fetchStoreDetails(
  appIds,
  {
    fetchImpl = fetch,
    delayMs = 120,
    concurrency = 4,
    timeoutMs = 20000,
    maxAttempts = 3,
    language = 'english',
    country = 'us',
    signal,
  } = {},
) {
  const apps = {};
  const ids = [...new Set(appIds)];
  let cursor = 0;

  async function worker() {
    while (cursor < ids.length) {
      if (signal?.aborted) throw signal.reason ?? new Error('Aborted');
      const id = ids[cursor];
      cursor += 1;
      let lastError = null;
      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        try {
          const url = `${STORE_DETAILS_URL}?appids=${id}&cc=${country}&l=${language}`;
          const timeoutSignal = AbortSignal.timeout(timeoutMs);
          const requestSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
          const response = await fetchImpl(url, {
            headers: { 'User-Agent': 'dsh-plugin-steam-wishlist/1.0 (official Steam Store metadata)' },
            signal: requestSignal,
          });
          if (!response.ok) {
            const error = new Error(`Steam Store API returned HTTP ${response.status} for AppID ${id}.`);
            error.retryable = response.status === 429 || response.status >= 500;
            throw error;
          }
          const json = await response.json();
          const entry = json?.[String(id)];
          if (!entry) {
            const error = new Error(`Steam Store API returned malformed JSON for AppID ${id}.`);
            error.retryable = false;
            throw error;
          }
          apps[id] = entry.success && entry.data
            ? { success: true, data: trimStoreData(entry.data) }
            : { success: false };
          lastError = null;
          break;
        } catch (error) {
          lastError = error;
          const retryable = error?.retryable !== false;
          if (!retryable || attempt === maxAttempts || signal?.aborted) break;
          await sleep(350 * attempt, signal);
        }
      }
      if (lastError) {
        apps[id] = { success: false, error: lastError instanceof Error ? lastError.message : String(lastError) };
      }
      if (delayMs > 0) await sleep(delayMs, signal);
    }
  }

  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, ids.length || 1)) }, () => worker()));
  return apps;
}

export function normalizeProduct(row, storeEntry) {
  const data = storeEntry?.success ? storeEntry.data : null;
  const namedValues = (values) => (Array.isArray(values)
    ? values
      .map((value) => (typeof value === 'string' ? value : value?.description))
      .filter((value) => typeof value === 'string')
      .map((value) => value.trim())
      .filter(Boolean)
    : []);
  const features = namedValues(data?.categories);
  const isDlc = data?.type === 'dlc'
    || features.includes('Downloadable Content')
    || /(?:^|\s)DLC$/.test(row.titleRaw);
  const title = data?.name || row.titleRaw.replace(/\s+DLC$/, '');
  const genres = namedValues(data?.genres);
  const priceUsd = data?.price_overview?.final !== undefined
    ? data.price_overview.final / 100
    : null;
  return {
    rank: row.rank,
    appId: row.appId,
    title,
    titleOnSteamDb: row.titleRaw,
    isDlc,
    type: data?.type ?? (isDlc ? 'dlc' : 'unknown'),
    steamdbUrl: `https://steamdb.info/app/${row.appId}/`,
    storeUrl: `https://store.steampowered.com/app/${row.appId}/`,
    priceText: row.priceText === '—' || !row.priceText ? (data?.is_free ? 'Free' : '—') : row.priceText,
    priceUsd,
    ratingText: row.ratingText || '—',
    discountText: row.discountText || '',
    releaseText: row.releaseText && row.releaseText !== '—' ? row.releaseText : (data?.release_date?.date ?? '—'),
    releaseComingSoon: data?.release_date?.coming_soon ?? null,
    follows: row.follows,
    gain7d: row.gain7d,
    isFree: data?.is_free ?? null,
    genres,
    features,
    developers: namedValues(data?.developers),
    publishers: namedValues(data?.publishers),
    shortDescription: data?.short_description ?? '',
    storeMetadataAvailable: Boolean(data),
    storeError: storeEntry?.success === false ? (storeEntry.error ?? 'Steam Store appdetails returned no data') : null,
  };
}

export function enrichProducts(rows, storeApps) {
  return rows.map((row) => normalizeProduct(row, storeApps?.[row.appId]));
}
