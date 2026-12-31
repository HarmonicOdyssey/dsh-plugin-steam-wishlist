import { CATEGORIES, CATEGORY_BY_ID, CATEGORY_IDS, TAXONOMY_VERSION, classifyCategory } from './categories.js';
import { estimatedAvailableHours, profileFingerprint } from './profile.js';
import { clamp, mean, median, percent, percentChange, round } from './utils.js';

export const SCREENING_VERSION = 1;

export const METHODOLOGY = {
  taxonomyVersion: TAXONOMY_VERSION,
  screeningVersion: SCREENING_VERSION,
  priorityWeights: { marketDemand: 0.35, productionScope: 0.4, personalResources: 0.25 },
  resourceWeights: { skills: 0.55, time: 0.3, budget: 0.15 },
  scopeThresholds: { smallScopeCandidate: 60, needsValidation: 38 },
  resourceThresholds: { priority: 55, consider: 45 },
  notes: [
    'SteamDB 明确说明愿望单数量不公开；可用的公开数字是 Followers（关注者）和 7d Gain（7 日新增关注）。它们是需求代理，不是愿望单数、销量或经核实的真实流量。',
    '小体量可行性由公开品类、商店功能、开发商、发行商和描述措辞做启发式推断，不代表已核实的制作人数、预算或工期。',
    '需求、小体量、资源和综合分都是当周 Top 100 样本内的 0–100 相对启发式分数，不是市场预测。',
    '人时、预算、品类基线与技能权重是显式的规划假设，可在代码中调整；本插件不预测收入。',
  ],
};

const LARGE_DEVELOPER_PATTERNS = [
  /\bvalve\b/, /playground games/, /creative assembly/, /cd projekt/, /\batlus\b/,
  /crystal dynamics/, /owlcat games/, /digital extremes/, /arenanet/, /arena net/,
  /fromsoftware/, /saber interactive/, /4a games/, /undead labs/, /frictional games/,
  /klei entertainment/, /hinterland studio/, /pocketpair/, /red dot games/, /pugstorm/,
  /chucklefish/, /ghost story games/, /\bci games\b/, /hazelight/, /nekki/, /hello games/,
  /in.?xile entertainment/, /double eleven/, /arena net/, /chrono studio/, /eclipse glow games/,
  /playside/,
];

const LARGE_PUBLISHER_PATTERNS = [
  /xbox game studios/, /\bsega\b/, /\bcapcom\b/, /electronic arts/, /\bea\b/, /\b2k\b/,
  /square enix/, /amazon game studios/, /\bnexon\b/, /\bkrafton\b/, /netease/, /wizards of the coast/,
  /bandai namco/, /activision/, /paradox interactive/, /deep silver/, /sony interactive/,
  /take-two/, /warner bros/, /blizzard/, /tencent/, /level infinite/, /ubisoft/,
];

const MAJOR_IP_PATTERN = /(?:the witcher|resident evil|\bfable\b|total war|warhammer|persona|tomb raider|the expanse|metro 2039|star wars|final fantasy|guild wars|monster hunter|bioshock|jurassic park|the simpsons|game of thrones|dungeons?\s*&\s*dragons|d&d|armored core|lords of the fallen|\boutward\b|atomic heart|euro truck simulator|prison architect|stronghold|don't starve|the long dark|state of decay|palworld)/i;

const HEAVY_SCOPE_SIGNALS = [
  ['开放世界', /\bopen[- ]world\b|\bseamless open world\b|world the size of Earth/i],
  ['电影化或高规格写实', /\bcinematic\b|photorealistic|jaw-dropping visuals|realistic first-person|from the ground up|next-generation|\bAAA\b/i],
  ['第一/第三人称或完整 3D', /\bfirst-person\b|\bthird-person\b|\bfull 3D\b|\b3D\b/i],
  ['大规模内容', /\bmassive\b|\bthousands of\b|\bhundreds of\b|\bvast\b|\bboundless\b/i],
  ['持续在线或服务化', /\bshared-world\b|\bpersistent\b|\blive service\b|\bseason\b|\bbattle pass\b/i],
];

export function annotateProduct(product) {
  return { ...product, ...classifyCategory(product) };
}

function matchOrganizations(values, patterns) {
  return [...new Set(values.filter((value) => patterns.some((pattern) => pattern.test(value.toLowerCase()))))];
}

function scoreMarket(items) {
  const games = items.filter((item) => !item.isDlc && Number.isFinite(item.follows) && item.follows > 0);
  if (games.length === 0) return new Map();
  const logs = games.map((item) => Math.log10(item.follows + 1));
  const minLog = Math.min(...logs);
  const maxLog = Math.max(...logs);
  const rates = games.map((item) => Math.max(0, item.gain7d ?? 0) / item.follows * 100);
  const maxRate = Math.max(...rates, Number.EPSILON);
  const result = new Map();
  for (const item of games) {
    const logValue = Math.log10(item.follows + 1);
    const followNorm = maxLog === minLog ? 1 : (logValue - minLog) / (maxLog - minLog);
    const gainRatePct = Math.max(0, item.gain7d ?? 0) / item.follows * 100;
    const momentumNorm = gainRatePct / maxRate;
    result.set(item.appId, {
      score: Math.round(clamp(100 * (0.65 * followNorm + 0.35 * momentumNorm))),
      gainRatePct: round(gainRatePct, 2),
    });
  }
  return result;
}

function scoreScope(product, category) {
  let score = category.smallTeamBaseline;
  const positive = [];
  const negative = [];
  if (product.genres.includes('Indie')) {
    score += 4;
    positive.push('Steam 标记 Indie（独立游戏信号，不等于人数）');
  }
  if (product.developers.length === 1 && product.publishers.length <= 1) {
    score += 8;
    positive.push(`Steam 仅列出 1 个开发主体「${product.developers[0]}」（不等于个人或实际人数）`);
  }
  const largeDevelopers = matchOrganizations(product.developers, LARGE_DEVELOPER_PATTERNS);
  const largePublishers = matchOrganizations(product.publishers, LARGE_PUBLISHER_PATTERNS);
  if (largeDevelopers.length > 0 || largePublishers.length > 0) {
    score -= 45;
    const names = [...new Set([...largeDevelopers, ...largePublishers])].join('、');
    negative.push(`大型组织信号：${names}（规模可能超出小团队）`);
  }
  const ip = product.title.match(MAJOR_IP_PATTERN)?.[0];
  if (ip) {
    score -= 22;
    negative.push(`成熟 IP / 续作信号：${ip}`);
  }
  const text = `${product.title} ${product.shortDescription}`;
  if (product.isFree || product.genres.includes('Free To Play') || product.genres.includes('Massively Multiplayer') || product.features.includes('MMO')) {
    score -= 22;
    negative.push('F2P / MMO / 持续运营信号（另计服务器、社区与长期内容成本）');
  }
  if (
    (product.features.includes('Multi-player') || product.features.includes('Co-op'))
    && !product.features.includes('Single-player')
  ) {
    score -= 12;
    negative.push('Steam 功能未列单人模式（联机/合作是核心设计）');
  }
  const heavy = HEAVY_SCOPE_SIGNALS.filter(([, pattern]) => pattern.test(text)).map(([label]) => label);
  if (heavy.length > 0) {
    score -= Math.min(24, heavy.length * 8);
    negative.push(`重制作信号：${heavy.join('、')}`);
  }
  if (product.shortDescription.length < 40) {
    negative.push('公开描述较短，制作范围判断不确定性较高');
  }
  if (!product.storeMetadataAvailable) {
    negative.push('缺少 Steam 商店元数据，无法可靠判断制作范围');
  }
  score = Math.round(clamp(score));
  const verdict = score >= METHODOLOGY.scopeThresholds.smallScopeCandidate
    ? 'small_scope_candidate'
    : score >= METHODOLOGY.scopeThresholds.needsValidation
      ? 'needs_validation'
      : 'not_small_scope';
  return { score, verdict, positive, negative };
}

function scoreResources(category, profile) {
  const weights = category.skills;
  const totalWeight = Object.values(weights).reduce((sum, weight) => sum + weight, 0);
  const weightedLevel = Object.entries(weights)
    .reduce((sum, [skill, weight]) => sum + weight * (profile.skills[skill] ?? 0), 0);
  const skillFit = Math.round(clamp(100 * weightedLevel / (totalWeight * 3)));
  const availableHours = estimatedAvailableHours(profile);
  const timeFit = Math.round(clamp(100 * availableHours / category.effortHours));
  const budgetFit = category.budgetUsd > 0
    ? Math.round(clamp(100 * profile.budgetUsd / category.budgetUsd))
    : 100;
  const preferred = profile.preferredCategories.includes(category.id);
  const avoided = profile.avoidCategories.includes(category.id);
  const preferenceAdjustment = preferred ? 8 : avoided ? -35 : 0;
  const score = Math.round(clamp(
    100 * (
      METHODOLOGY.resourceWeights.skills * skillFit
      + METHODOLOGY.resourceWeights.time * timeFit
      + METHODOLOGY.resourceWeights.budget * budgetFit
    ) / 100 + preferenceAdjustment,
  ));
  const gaps = [];
  if (timeFit < 60) gaps.push(`可用约 ${availableHours} 人时，仅为该品类规划基准 ${category.effortHours} 小时的 ${timeFit}%`);
  if (budgetFit < 60) gaps.push(`预算 $${profile.budgetUsd}，低于该品类规划基准 $${category.budgetUsd}`);
  const missingSkills = Object.entries(weights)
    .filter(([skill, weight]) => weight >= 2 && (profile.skills[skill] ?? 0) <= 1)
    .map(([skill]) => `${skill}=${profile.skills[skill] ?? 0}/3`);
  if (missingSkills.length > 0) {
    const budgetNote = budgetFit >= 60 ? '；预算可考虑用于买素材/外包，但需先核价' : '';
    gaps.push(`高权重技能短板：${missingSkills.join('、')}${budgetNote}`);
  }
  if (preferred) gaps.push('命中个人偏好品类（+8）');
  if (avoided) gaps.push('位于个人回避品类（−35）');
  return {
    score,
    skillFit,
    timeFit,
    budgetFit,
    preferred,
    avoided,
    availableHours,
    effortHoursBenchmark: category.effortHours,
    budgetUsdBenchmark: category.budgetUsd,
    gaps,
  };
}

export function screenItems(products, profile) {
  const items = products.map(annotateProduct);
  const market = scoreMarket(items);
  const evaluated = [];
  for (const product of items) {
    if (product.isDlc) {
      evaluated.push({
        rank: product.rank,
        appId: product.appId,
        title: product.title,
        category: 'dlc',
        categoryLabel: 'DLC / 非独立游戏',
        marketDemandScore: null,
        scopeScore: null,
        scopeVerdict: 'excluded_dlc',
        resourceFitScore: null,
        priorityScore: null,
        recommendation: 'exclude',
        scopeSignals: { positive: [], negative: ['DLC / 非独立游戏条目，不纳入小体量游戏筛选'] },
        resourceDetail: null,
        momentumPct: null,
      });
      continue;
    }
    const category = CATEGORY_BY_ID[product.category] ?? CATEGORY_BY_ID.other;
    const scope = scoreScope(product, category);
    const resources = scoreResources(category, profile);
    const demand = market.get(product.appId) ?? { score: 0, gainRatePct: 0 };
    let recommendation;
    if (resources.avoided) recommendation = 'avoid';
    else if (scope.score >= METHODOLOGY.scopeThresholds.smallScopeCandidate && resources.score >= METHODOLOGY.resourceThresholds.priority) recommendation = 'priority_validate';
    else if (scope.score >= 45 && resources.score >= METHODOLOGY.resourceThresholds.consider) recommendation = 'consider';
    else if (scope.score >= METHODOLOGY.scopeThresholds.smallScopeCandidate) recommendation = 'watch_demand_not_fit';
    else recommendation = 'low_priority';
    const priorityScore = Math.round(
      METHODOLOGY.priorityWeights.marketDemand * demand.score
      + METHODOLOGY.priorityWeights.productionScope * scope.score
      + METHODOLOGY.priorityWeights.personalResources * resources.score,
    );
    evaluated.push({
      rank: product.rank,
      appId: product.appId,
      title: product.title,
      category: product.category,
      categoryLabel: category.label,
      marketDemandScore: demand.score,
      scopeScore: scope.score,
      scopeVerdict: scope.verdict,
      resourceFitScore: resources.score,
      priorityScore,
      recommendation,
      scopeSignals: { positive: scope.positive, negative: scope.negative },
      resourceDetail: resources,
      momentumPct: demand.gainRatePct,
    });
  }
  const sorted = [...evaluated].sort((a, b) => (b.priorityScore ?? -1) - (a.priorityScore ?? -1) || a.rank - b.rank);
  const rankByApp = new Map(sorted.map((item, index) => [item.appId, index + 1]));
  for (const item of evaluated) item.priorityPosition = rankByApp.get(item.appId);
  return {
    version: SCREENING_VERSION,
    taxonomyVersion: TAXONOMY_VERSION,
    evaluatedAt: new Date().toISOString(),
    profileFingerprint: profileFingerprint(profile),
    profile,
    methodology: METHODOLOGY,
    items: evaluated,
  };
}

export function recommendationLabel(code) {
  return {
    priority_validate: '优先验证',
    consider: '可考虑',
    watch_demand_not_fit: '热度高但资源暂不匹配',
    low_priority: '暂缓',
    avoid: '回避',
    exclude: '不纳入',
  }[code] ?? code;
}

export function scopeVerdictLabel(code) {
  return {
    small_scope_candidate: '小体量候选',
    needs_validation: '需核实体量',
    not_small_scope: '体量偏重',
    excluded_dlc: '非独立游戏',
  }[code] ?? code;
}

export function categoryStatsFor(products, screening) {
  const categories = Object.fromEntries(CATEGORIES.map((category) => [category.id, {
    id: category.id,
    label: category.label,
    count: 0,
    sharePct: 0,
    totalFollowers: 0,
    medianFollowers: null,
    totalGain7d: 0,
    medianGain7d: null,
    gainRatePct: 0,
    avgRank: null,
    candidateCount: 0,
    priorityCount: 0,
  }]));
  const games = products.filter((product) => !product.isDlc);
  const screenByApp = new Map(screening.items.map((item) => [item.appId, item]));
  for (const product of games) {
    const bucket = categories[product.category] ?? categories.other;
    const item = screenByApp.get(product.appId);
    bucket.count += 1;
    bucket.totalFollowers += product.follows ?? 0;
    bucket.totalGain7d += product.gain7d ?? 0;
    bucket.avgRank ??= { sum: 0 };
    bucket.avgRank.sum += product.rank;
    bucket.medianFollowers ??= { values: [] };
    bucket.medianFollowers.values.push(product.follows ?? 0);
    bucket.medianGain7d ??= { values: [] };
    bucket.medianGain7d.values.push(product.gain7d ?? 0);
    if (item?.scopeVerdict === 'small_scope_candidate') bucket.candidateCount += 1;
    if (item?.recommendation === 'priority_validate' || item?.recommendation === 'consider') bucket.priorityCount += 1;
  }
  const result = {};
  for (const bucket of Object.values(categories)) {
    const avgRank = bucket.avgRank?.sum ? round(bucket.avgRank.sum / bucket.count, 1) : null;
    const medianFollowers = bucket.medianFollowers ? median(bucket.medianFollowers.values) : null;
    const medianGain7d = bucket.medianGain7d ? median(bucket.medianGain7d.values) : null;
    result[bucket.id] = {
      id: bucket.id,
      label: bucket.label,
      count: bucket.count,
      sharePct: percent(bucket.count, games.length),
      totalFollowers: bucket.totalFollowers,
      medianFollowers,
      totalGain7d: bucket.totalGain7d,
      medianGain7d,
      gainRatePct: bucket.totalFollowers > 0 ? round(bucket.totalGain7d / bucket.totalFollowers * 100, 2) : 0,
      avgRank,
      candidateCount: bucket.candidateCount,
      priorityCount: bucket.priorityCount,
    };
  }
  return {
    eligibleGames: games.length,
    excludedDlcOrOther: products.length - games.length,
    categories: result,
  };
}

export function buildTrends(snapshots) {
  const ordered = [...snapshots].sort((a, b) => a.week.localeCompare(b.week));
  const weeks = ordered.map((snapshot) => ({
    week: snapshot.week,
    capturedAt: snapshot.capturedAt,
    profileFingerprint: snapshot.screening?.profileFingerprint ?? null,
    totals: {
      rankedProducts: snapshot.items.length,
      eligibleGames: snapshot.categoryStats.eligibleGames,
      excludedDlcOrOther: snapshot.categoryStats.excludedDlcOrOther,
      followers: snapshot.items.filter((item) => !item.isDlc).reduce((sum, item) => sum + (item.follows ?? 0), 0),
      gain7d: snapshot.items.filter((item) => !item.isDlc).reduce((sum, item) => sum + (item.gain7d ?? 0), 0),
    },
    categories: snapshot.categoryStats.categories,
  }));
  const latest = weeks.at(-1) ?? null;
  const previous = weeks.at(-2) ?? null;
  const deltas = {};
  let comparison = null;
  if (latest && previous) {
    const baselineSnapshot = ordered.at(-2);
    const currentSnapshot = ordered.at(-1);
    const spanDays = Math.max(0, Math.round(
      (new Date(currentSnapshot.capturedAt).getTime() - new Date(baselineSnapshot.capturedAt).getTime()) / 86400000,
    ));
    const spanWeeks = Math.max(1, Math.round(spanDays / 7));
    comparison = {
      currentWeek: latest.week,
      baselineWeek: previous.week,
      spanDays,
      spanWeeks,
      consecutiveWeeks: spanWeeks === 1,
      deltas,
    };
    for (const id of [...CATEGORY_IDS]) {
      const current = latest.categories[id];
      const prior = previous.categories[id];
      if (!current || !prior) continue;
      deltas[id] = {
        baselineWeek: previous.week,
        currentWeek: latest.week,
        countDelta: current.count - prior.count,
        shareDeltaPp: round(current.sharePct - prior.sharePct, 1),
        followersChangePct: percentChange(current.totalFollowers, prior.totalFollowers),
        gain7dChangePct: percentChange(current.totalGain7d, prior.totalGain7d),
        avgRankImprovement: current.avgRank !== null && prior.avgRank !== null ? round(prior.avgRank - current.avgRank, 1) : null,
        candidateCountDelta: current.candidateCount - prior.candidateCount,
        priorityCountDelta: current.priorityCount - prior.priorityCount,
      };
    }
  }
  const categorySeries = {};
  for (const id of CATEGORY_IDS) {
    categorySeries[id] = ordered.map((snapshot) => {
      const metrics = snapshot.categoryStats.categories[id];
      return {
        week: snapshot.week,
        count: metrics?.count ?? 0,
        sharePct: metrics?.sharePct ?? 0,
        totalFollowers: metrics?.totalFollowers ?? 0,
        totalGain7d: metrics?.totalGain7d ?? 0,
        avgRank: metrics?.avgRank ?? null,
        candidateCount: metrics?.candidateCount ?? 0,
        priorityCount: metrics?.priorityCount ?? 0,
      };
    });
  }
  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    methodology: {
      unit: '按 Asia/Shanghai 的 ISO 周记录，每周保留一份最新快照',
      population: 'SteamDB Most Wishlisted 页面前 100 条中的非 DLC 游戏；DLC 从品类份额中剔除。',
      trendBasis: '按启发式主品类聚合；款数与份额描述品类结构，关注者与 7 日新增关注描述公开兴趣代理，不是官方愿望单总数。',
    },
    weeks,
    latestWeek: latest?.week ?? null,
    comparison,
    categorySeries,
  };
}

export function summarizeSnapshot(snapshot) {
  const items = snapshot.screening.items;
  const counts = {
    priority: items.filter((item) => item.recommendation === 'priority_validate').length,
    consider: items.filter((item) => item.recommendation === 'consider').length,
    watch: items.filter((item) => item.recommendation === 'watch_demand_not_fit').length,
    low: items.filter((item) => item.recommendation === 'low_priority').length,
    avoid: items.filter((item) => item.recommendation === 'avoid').length,
    excluded: items.filter((item) => item.recommendation === 'exclude').length,
  };
  return counts;
}
