import path from 'node:path';
import { CATEGORIES, CATEGORY_IDS, SKILL_KEYS } from './lib/categories.js';
import {
  importAnalysis,
  loadOrCreateProfile,
  prepareReports,
  refreshAnalysis,
  trendsSummary,
  updateProfile,
} from './lib/pipeline.js';
import { profileSummary } from './lib/profile.js';
import { scopeVerdictLabel } from './lib/screening.js';
import { resolveDataDir } from './lib/utils.js';

export const name = 'steam-wishlist-radar';
export const inject = ['tools'];

const OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string', description: 'Human-readable bounded summary of the result.' },
    week: { type: 'string' },
    reportPath: { type: 'string' },
    csvPath: { type: 'string' },
    trendsPath: { type: 'string' },
    dataPath: { type: 'string' },
  },
  required: ['summary'],
  additionalProperties: true,
};

function output(summary, extra = {}) {
  return {
    schema: OUTPUT_SCHEMA,
    render: (_args, value) => [{ type: 'text', text: value.summary }],
    ...extra,
  };
}

function snapshotSummary(result) {
  const { snapshot, files, weekFile, trendsFile } = result;
  const counts = snapshot.summary;
  const priority = snapshot.screening.items
    .filter((item) => item.recommendation === 'priority_validate')
    .sort((a, b) => a.priorityPosition - b.priorityPosition);
  const lines = [
    `已保存 ${snapshot.week} 周快照（采集时间 ${snapshot.capturedAt}，Asia/Shanghai ISO 周）。`,
    `Top 100：非 DLC 游戏 ${snapshot.categoryStats.eligibleGames} 款，DLC/非独立游戏 ${snapshot.categoryStats.excludedDlcOrOther} 条已剔除；Steam 商店元数据 ${snapshot.quality.storeMetadataAvailable}/100 条可用。`,
    `筛选计数：优先验证 ${counts.priority}｜可考虑 ${counts.consider}｜热度高但资源暂不匹配 ${counts.watch}｜暂缓 ${counts.low}｜回避 ${counts.avoid}｜剔除 ${counts.excluded}。`,
    `画像：${snapshot.screening.profile.label}${snapshot.screening.profile.isDefault ? '（仍是示例假设，请改为真实资源后再下结论）' : !snapshot.screening.profile.skillsConfirmed ? '（团队/时间/预算已记录，但技能自评仍为示例占位，排名不能当作个人匹配结论）' : ''}。`,
  ];
  if (priority.length > 0) {
    lines.push('优先验证：');
    for (const item of priority.slice(0, 8)) {
      lines.push(`- #${item.rank} ${item.title}｜${item.categoryLabel}｜关注 ${item.marketDemandScore} / 小体量 ${item.scopeScore} / 资源 ${item.resourceFitScore} / 综合 ${item.priorityScore}`);
    }
    if (priority.length > 8) lines.push(`- …另有 ${priority.length - 8} 条，见周报。`);
  }
  lines.push(`周报：${files.markdown}`);
  lines.push(`完整 CSV：${files.csv}`);
  lines.push(`趋势：${trendsFile}（Markdown：${files.trends}）`);
  lines.push(`周快照数据：${weekFile}`);
  return lines.join('\n');
}

function reportSummary(result) {
  const { snapshot, files } = result;
  const counts = snapshot.summary;
  const priority = snapshot.screening.items
    .filter((item) => item.recommendation === 'priority_validate')
    .sort((a, b) => a.priorityPosition - b.priorityPosition);
  const consider = snapshot.screening.items
    .filter((item) => item.recommendation === 'consider')
    .sort((a, b) => a.priorityPosition - b.priorityPosition);
  const lines = [
    `周报 ${snapshot.week} 已生成并保存。`,
    `优先验证 ${counts.priority}｜可考虑 ${counts.consider}｜热度高但资源暂不匹配 ${counts.watch}｜暂缓 ${counts.low}｜回避 ${counts.avoid}。`,
  ];
  if (snapshot.screening.profile.isDefault) {
    lines.push('注意：当前使用初始示例画像（1 人、每周 20 小时、9 个月、$500、技能为占位假设）。它只验证流程；请先调用 steam_wishlist_profile 填入真实资源，再解读排名。');
  } else if (!snapshot.screening.profile.skillsConfirmed) {
    lines.push('注意：团队、时间与预算已记录；7 项技能自评仍是示例占位值，因此下面的资源分与排名只验证流程，不能当作你的真实匹配结论。补充技能后我会重算。');
  } else {
    lines.push(profileSummary(snapshot.screening.profile));
  }
  if (priority.length > 0) {
    lines.push('优先验证清单：');
    for (const item of priority.slice(0, 10)) {
      lines.push(`- SteamDB #${item.rank} ${item.title}｜${item.categoryLabel}｜关注 ${item.marketDemandScore} / 小体量 ${item.scopeScore} / 资源 ${item.resourceFitScore} / 综合 ${item.priorityScore}｜${scopeVerdictLabel(item.scopeVerdict)}`);
    }
    if (priority.length > 10) lines.push(`- …另有 ${priority.length - 10} 条，见周报。`);
  } else {
    lines.push('当前画像下没有达到优先验证线的条目。');
  }
  if (consider.length > 0) {
    lines.push(`可考虑：${consider.slice(0, 8).map((item) => `${item.title}（#${item.rank}）`).join('、')}${consider.length > 8 ? ' 等' : ''}。`);
  }
  lines.push(`周报：${files.markdown}`);
  lines.push(`完整 CSV：${files.csv}`);
  lines.push(`品类趋势：${files.trends}`);
  lines.push('口径：SteamDB 公开的是 Follows 与 7d Gain，不是愿望单数或销量；小体量判断是待验证的启发式。');
  return lines.join('\n');
}

const PROFILE_PATCH_SCHEMA = {
  type: 'object',
  description: 'Partial resource profile. Omitted fields keep their current value.',
  properties: {
    label: { type: 'string', description: 'Short label for this resource profile.' },
    teamSize: { type: 'integer', minimum: 1, maximum: 20, description: 'Number of people who can work on the game.' },
    hoursPerWeek: { type: 'number', minimum: 1, maximum: 100, description: 'Hours each available person can contribute per week.' },
    monthsAvailable: { type: 'number', minimum: 1, maximum: 60, description: 'Planning horizon in months.' },
    budgetUsd: { type: 'number', minimum: 0, maximum: 10000000, description: 'Available out-of-pocket budget in USD for assets, tools and services.' },
    skills: {
      type: 'object',
      description: 'Self-rated ability 0 (none) to 3 (strong). Omitted skills keep their value.',
      properties: Object.fromEntries(SKILL_KEYS.map((key) => [key, { type: 'number', minimum: 0, maximum: 3 }])),
      additionalProperties: false,
    },
    preferredCategories: {
      type: 'array',
      items: { type: 'string', enum: CATEGORY_IDS },
      description: 'Categories you want to prioritize (+8 resource score).',
    },
    avoidCategories: {
      type: 'array',
      items: { type: 'string', enum: CATEGORY_IDS },
      description: 'Categories to avoid (−35 resource score and marked avoid).',
    },
    notes: { type: 'string', description: 'Optional context, at most 2000 characters.' },
  },
  additionalProperties: false,
};

const DATA_DIR_PARAM = {
  type: 'string',
  description: 'Analysis data directory. Omit to use plugin config, then the current tool workspace + steam-wishlist-analysis/data.',
};

/**
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {{dataDir?:string,requestTimeoutMs?:number,storeDelayMs?:number,storeTimeoutMs?:number}} [config]
 */
export function apply(ctx, config = {}) {
  const dataDirFor = (args, exec) => resolveDataDir(args, config, exec);

  ctx.tools.register({
    name: 'steam_wishlist_refresh',
    description: 'Collect the current SteamDB Most Wishlisted page top 100, enrich it from Steam Store appdetails, save one ISO-week snapshot, screen it with the saved personal resource profile, and update weekly category trends. SteamDB is Cloudflare-protected: if direct fetch is blocked, do not bypass it and do not repeatedly retry; use steam_wishlist_import with HTML saved from the user’s browser or ask the user for a logged-in session. Network-heavy. Existing week requires force=true.',
    parameters: {
      type: 'object',
      properties: {
        dataDir: DATA_DIR_PARAM,
        force: { type: 'boolean', description: 'Replace an existing snapshot for this ISO week. Defaults to false.' },
      },
      additionalProperties: false,
    },
    host: 'independent',
    timeoutMs: 300000,
    output: output('Human-readable collection and screening summary.'),
    async execute(args, exec) {
      const dataDir = dataDirFor(args, exec);
      const result = await refreshAnalysis({ dataDir, config, force: args.force === true, signal: exec?.signal });
      return {
        summary: snapshotSummary(result),
        week: result.snapshot.week,
        reportPath: result.files.markdown,
        csvPath: result.files.csv,
        trendsPath: result.trendsFile,
        dataPath: result.weekFile,
        counts: result.snapshot.summary,
      };
    },
    isConcurrencySafe() {
      return false;
    },
  });

  ctx.tools.register({
    name: 'steam_wishlist_import',
    description: 'Import the SteamDB Most Wishlisted top 100 from a file the user saved in their real browser (complete HTML preferred; compact capture JSON with 100 rows also accepted). Enriches from official Steam Store appdetails, screens, and writes the same weekly report and trends as refresh. Use this when direct access is Cloudflare-blocked. Existing week requires force=true.',
    parameters: {
      type: 'object',
      properties: {
        sourcePath: { type: 'string', description: 'Path to browser-saved HTML or capture JSON on the DSH host.' },
        dataDir: DATA_DIR_PARAM,
        force: { type: 'boolean', description: 'Replace an existing snapshot for the capture ISO week. Defaults to false.' },
        capturedAt: { type: 'string', description: 'Optional ISO date/time for the capture. Defaults to JSON capturedAt or the file modification time.' },
      },
      required: ['sourcePath'],
      additionalProperties: false,
    },
    host: 'independent',
    timeoutMs: 300000,
    output: output('Human-readable import and screening summary.'),
    async execute(args, exec) {
      const dataDir = dataDirFor(args, exec);
      const result = await importAnalysis({
        dataDir,
        config,
        sourcePath: args.sourcePath,
        force: args.force === true,
        capturedAt: args.capturedAt,
        signal: exec?.signal,
      });
      return {
        summary: snapshotSummary(result),
        week: result.snapshot.week,
        reportPath: result.files.markdown,
        csvPath: result.files.csv,
        trendsPath: result.trendsFile,
        dataPath: result.weekFile,
        counts: result.snapshot.summary,
      };
    },
    isConcurrencySafe() {
      return false;
    },
  });

  ctx.tools.register({
    name: 'steam_wishlist_report',
    description: 'Re-screen recorded snapshots against the current saved resource profile, refresh the Markdown/CSV report for one ISO week, and return a bounded priority shortlist with report paths. Defaults to the latest week. The report always labels Steam followers/7-day gains as demand proxies and small-team scope as heuristic, not verified headcount.',
    parameters: {
      type: 'object',
      properties: {
        week: { type: 'string', description: 'ISO week YYYY-Www, or "latest" (default).' },
        dataDir: DATA_DIR_PARAM,
      },
      additionalProperties: false,
    },
    host: 'independent',
    output: output('Bounded weekly screening summary and artifact paths.'),
    async execute(args, exec) {
      const dataDir = dataDirFor(args, exec);
      const result = await prepareReports(dataDir, args.week || 'latest');
      return {
        summary: reportSummary(result),
        week: result.snapshot.week,
        reportPath: result.files.markdown,
        csvPath: result.files.csv,
        trendsPath: result.files.trends,
        counts: result.snapshot.summary,
        dataPath: path.join(dataDir, 'weeks', `${result.snapshot.week}.json`),
      };
    },
    isConcurrencySafe() {
      return false;
    },
  });

  ctx.tools.register({
    name: 'steam_wishlist_trends',
    description: 'Read the week-over-week category trend record for the SteamDB top 100. Makes sure every recorded week is screened with the current resource profile, rebuilds data/trends.json and reports/trends.md, and returns the latest category mix plus week-over-week changes when at least two weeks exist. Never invents a comparison for the first week.',
    parameters: {
      type: 'object',
      properties: { dataDir: DATA_DIR_PARAM },
      additionalProperties: false,
    },
    host: 'independent',
    output: output('Latest category mix and week-over-week trend summary.'),
    async execute(args, exec) {
      const dataDir = dataDirFor(args, exec);
      const result = await prepareReports(dataDir, 'latest');
      return {
        summary: `${trendsSummary(result.trends)}\n趋势 JSON：${path.join(dataDir, 'trends.json')}\n趋势周报：${result.files.trends}`,
        weeks: result.trends.weeks.map((week) => week.week),
        latestWeek: result.trends.latestWeek,
        comparison: result.trends.comparison,
        trendsFile: path.join(dataDir, 'trends.json'),
        trendsReportPath: result.files.trends,
      };
    },
    isConcurrencySafe() {
      return false;
    },
  });

  ctx.tools.register({
    name: 'steam_wishlist_profile',
    description: 'Get or update the personal resource profile used to match small-team game opportunities: team size, weekly hours, months available, budget, skill ratings 0–3, preferred/avoided categories, and notes. action=get returns the current profile; action=set merges the supplied fields, saves profile.json, re-screens all recorded weeks and refreshes reports. Ask the user for their real resources instead of guessing if they have not provided them.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['get', 'set'], description: 'get current profile or set/merge fields.' },
        profile: PROFILE_PATCH_SCHEMA,
        dataDir: DATA_DIR_PARAM,
      },
      required: ['action'],
      additionalProperties: false,
    },
    host: 'independent',
    output: output('Current profile and allowed controlled vocabularies.'),
    async execute(args, exec) {
      const dataDir = dataDirFor(args, exec);
      const vocab = `可控品类 ID：${CATEGORIES.map((category) => `${category.id}=${category.label}`).join('；')}\n技能键：${SKILL_KEYS.join('、')}（0 不会，1 入门，2 能独立交付，3 强项）。`;
      if (args.action === 'get') {
        const profile = await loadOrCreateProfile(dataDir);
        return {
          summary: `${profileSummary(profile)}\n偏好：${profile.preferredCategories.join('、') || '未指定'}｜回避：${profile.avoidCategories.join('、') || '未指定'}｜备注：${profile.notes || '无'}\n${vocab}\n下一步：用 action="set" 和 profile 对象填入真实资源，然后运行 steam_wishlist_report。`,
          profile,
          categories: CATEGORIES.map((category) => ({ id: category.id, label: category.label })),
          skills: SKILL_KEYS,
        };
      }
      if (!args.profile || typeof args.profile !== 'object') {
        throw new Error('action="set" requires a profile object containing the fields to update.');
      }
      const { profile, reevaluated } = await updateProfile(dataDir, args.profile);
      const affected = reevaluated ? reevaluated.snapshots.length : 0;
      return {
        summary: `资源画像已保存并重算 ${affected} 个周快照。\n${profileSummary(profile)}\n下一步：steam_wishlist_report 查看按真实资源更新后的优先清单。\n${reevaluated ? `最新周报：${reevaluated.files?.markdown ?? ''}` : '尚无周快照，请先 refresh 或 import。'}`,
        profile,
        affectedWeeks: affected,
      };
    },
    isConcurrencySafe() {
      return false;
    },
  });
}
