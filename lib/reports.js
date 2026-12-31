import path from 'node:path';
import { recommendationLabel, scopeVerdictLabel } from './screening.js';
import { toCsv, writeTextAtomic } from './utils.js';

function esc(value) {
  return String(value ?? '').replaceAll('|', '\\|').replaceAll('\r', ' ').replaceAll('\n', ' ');
}

function fmt(value, digits = 0) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  return Number(value).toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: digits });
}

function signed(value, suffix = '') {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  return `${value > 0 ? '+' : ''}${fmt(value, Number.isInteger(value) ? 0 : 1)}${suffix}`;
}

function table(headers, rows) {
  return [
    `| ${headers.join(' | ')} |`,
    `| ${headers.map(() => '---').join(' | ')} |`,
    ...rows.map((row) => `| ${row.join(' | ')} |`),
  ].join('\n');
}

function sortedCategories(snapshot) {
  return Object.values(snapshot.categoryStats.categories)
    .filter((category) => category.count > 0)
    .sort((a, b) => b.count - a.count || b.totalGain7d - a.totalGain7d || a.id.localeCompare(b.id));
}

export function renderMarkdownReport(snapshot) {
  const byPosition = [...snapshot.screening.items].sort((a, b) => (a.priorityPosition ?? 999) - (b.priorityPosition ?? 999));
  const products = new Map(snapshot.items.map((item) => [item.appId, item]));
  const priority = byPosition.filter((item) => item.recommendation === 'priority_validate');
  const consider = byPosition.filter((item) => item.recommendation === 'consider');
  const watch = byPosition.filter((item) => item.recommendation === 'watch_demand_not_fit');
  const counts = snapshot.summary;
  const eligible = snapshot.items.filter((item) => !item.isDlc);
  const totalFollowers = eligible.reduce((sum, item) => sum + (item.follows ?? 0), 0);
  const totalGain = eligible.reduce((sum, item) => sum + (item.gain7d ?? 0), 0);
  const topGainer = [...eligible].sort((a, b) => (b.gain7d ?? 0) - (a.gain7d ?? 0))[0];
  const lines = [];

  lines.push(`# Steam 愿望单雷达｜${snapshot.week} 周报`, '');
  lines.push(`- 采集时间：${snapshot.capturedAt}（周次按 Asia/Shanghai 的 ISO 周）`);
  lines.push(`- 排行来源：[SteamDB — Most Wishlisted Upcoming Steam Games](${snapshot.sources.ranking.url})，取页面前 100 条`);
  lines.push(`- 元数据来源：[Steam Store appdetails](https://store.steampowered.com/api/appdetails)（官方公开接口，无 API Key）`);
  lines.push(`- 筛选画像：${snapshot.screening.profile.label}（fingerprint \`${snapshot.screening.profileFingerprint}\`）`, '');
  lines.push('> **口径提醒：** SteamDB 页面明确写着“Number of wishlists is unknown as Steam does not publicise it.” 页面可排序的公开数字是 **Follows（关注者）** 与 **7d Gain（7 日新增关注）**，不是愿望单数、销量或经核实的真实流量。本报告以这两个公开指标作为需求热度代理，不把关注数换算成愿望单数。', '');

  lines.push('## 一、本周结论', '');
  lines.push(`- 前 100 条中：${snapshot.categoryStats.eligibleGames} 款非 DLC 游戏条目，${snapshot.categoryStats.excludedDlcOrOther} 条 DLC/非独立游戏（已剔除出品类统计和筛选）。`);
  lines.push(`- 非 DLC 游戏关注者合计 **${fmt(totalFollowers)}**，页面所示 7 日新增关注合计 **${signed(totalGain)}**；7 日增量约为累计关注者的 **${fmt(totalGain / totalFollowers * 100, 2)}%**。`);
  if (topGainer) lines.push(`- 本周 7 日新增关注最高：**${esc(topGainer.title)}**（#${topGainer.rank}，${signed(topGainer.gain7d)}）。`);
  lines.push(`- 启发式筛选：**优先验证 ${counts.priority}**｜可考虑 ${counts.consider}｜热度高但资源暂不匹配 ${counts.watch}｜暂缓 ${counts.low}｜回避 ${counts.avoid}｜剔除 ${counts.excluded}。`);
  if (snapshot.screening.profile.isDefault) {
    lines.push('- **当前仍是初始示例画像，不代表你的真实技能、时间或预算。** 它只用于让流程可运行；请用 `steam_wishlist_profile` 的 `set` 动作填写真实资源后，再运行 `steam_wishlist_report`。');
  } else if (!snapshot.screening.profile.skillsConfirmed) {
    lines.push(`- 当前画像：团队 ${snapshot.screening.profile.teamSize} 人，每周 ${snapshot.screening.profile.hoursPerWeek} 小时，周期 ${snapshot.screening.profile.monthsAvailable} 个月，预算 $${fmt(snapshot.screening.profile.budgetUsd)}。**技能自评仍是示例占位值**，资源分与优先排序尚不能当作你的个人匹配结论；请补充 7 项技能自评后重新运行报告。`);
  } else {
    lines.push(`- 当前画像：团队 ${snapshot.screening.profile.teamSize} 人，每周 ${snapshot.screening.profile.hoursPerWeek} 小时，周期 ${snapshot.screening.profile.monthsAvailable} 个月，预算 $${fmt(snapshot.screening.profile.budgetUsd)}。`);
  }
  lines.push('- 这是“先去验证什么”的排序，不是“做哪个一定赚钱”的预测；小体量仅由公开信息做启发式推断，制作人数、资产量和工期需要逐项核实。', '');

  lines.push('## 二、优先验证', '');
  if (priority.length === 0) {
    lines.push('当前画像下没有同时达到小体量候选线（≥60）和资源匹配线（≥55）的游戏。可先查看“可考虑”或调整真实资源画像。', '');
  } else {
    lines.push(table(
      ['优先序', 'SteamDB #', '游戏', '启发式品类', '关注者', '7日新增', '增量/关注', '需求分', '小体量分', '资源分', '综合分'],
      priority.map((item, index) => {
        const product = products.get(item.appId);
        return [
          index + 1,
          item.rank,
          esc(item.title),
          esc(item.categoryLabel),
          fmt(product.follows),
          signed(product.gain7d),
          `${fmt(item.momentumPct, 2)}%`,
          item.marketDemandScore,
          item.scopeScore,
          item.resourceFitScore,
          item.priorityScore,
        ];
      }),
    ), '');
    lines.push('### 逐项证据与下一步', '');
    priority.forEach((item, index) => {
      const product = products.get(item.appId);
      lines.push(`#### ${index + 1}. ${esc(item.title)}（SteamDB #${item.rank}）`, '');
      lines.push(`- **判断：** ${item.categoryLabel}；${scopeVerdictLabel(item.scopeVerdict)}（制作范围分 ${item.scopeScore}/100）；个人资源匹配 ${item.resourceFitScore}/100；综合 ${item.priorityScore}/100。`);
      lines.push(`- **公开需求代理：** 关注者 ${fmt(product.follows)}，7 日新增 ${signed(product.gain7d)}，增量约为累计关注的 ${fmt(item.momentumPct, 2)}%；页面排位 #${item.rank}。`);
      lines.push(`- **商店信息：** ${esc(product.developers.join('、') || '未知开发商')} 开发；${esc(product.publishers.join('、') || '未知发行商')} 发行；${esc(product.releaseText)}；${esc(product.priceText)}；${product.genres.map(esc).join(' / ') || '品类未返回'}。${product.isFree ? ' Free-to-Play。' : ''}`);
      lines.push(`- **支持小体量的信号：** ${item.scopeSignals.positive.map(esc).join('；') || '无强正向信号，主要依据品类基线'}。`);
      lines.push(`- **范围风险：** ${item.scopeSignals.negative.map(esc).join('；') || '未命中规则中的重制作信号；仍需人工核实'}。`);
      lines.push(`- **资源缺口：** ${item.resourceDetail.gaps.map(esc).join('；') || '按当前画像未发现高权重技能/时间/预算硬缺口'}。`);
      lines.push(`- **建议核验：** 先查开发者访谈/制作名单与实机内容量，估算美术与音频外包清单；用 1–2 周做可玩核心原型，再决定是否投入。Steam 页：${product.storeUrl}`, '');
    });
  }

  lines.push('## 三、可考虑（先补短板或进一步核实体量）', '');
  if (consider.length === 0) {
    lines.push('当前画像下没有条目达到“可考虑”线（小体量分 ≥45 且资源分 ≥45，但未达到优先线）。', '');
  } else {
    lines.push(table(
      ['SteamDB #', '游戏', '启发式品类', '关注者', '7日新增', '小体量分', '资源分', '综合分', '主要缺口'],
      consider.map((item) => {
        const product = products.get(item.appId);
        return [
          item.rank,
          esc(item.title),
          esc(item.categoryLabel),
          fmt(product.follows),
          signed(product.gain7d),
          item.scopeScore,
          item.resourceFitScore,
          item.priorityScore,
          esc(item.resourceDetail.gaps[0] ?? '需人工核实体量'),
        ];
      }),
    ), '');
    const featured = consider.slice(0, 8);
    if (featured.length > 0) {
      lines.push('### 可考虑项证据（按综合分取前 8 条）', '');
      featured.forEach((item, index) => {
        const product = products.get(item.appId);
        lines.push(`#### 可考虑 ${index + 1}. ${esc(item.title)}（SteamDB #${item.rank}）`, '');
        lines.push(`- **判断：** ${item.categoryLabel}；${scopeVerdictLabel(item.scopeVerdict)}（制作范围分 ${item.scopeScore}/100）；个人资源匹配 ${item.resourceFitScore}/100；综合 ${item.priorityScore}/100。`);
        lines.push(`- **公开需求代理：** 关注者 ${fmt(product.follows)}，7 日新增 ${signed(product.gain7d)}；页面排位 #${item.rank}。`);
        lines.push(`- **商店信息：** ${esc(product.developers.join('、') || '未知开发商')} 开发；${esc(product.publishers.join('、') || '未知发行商')} 发行；${esc(product.releaseText)}；${esc(product.priceText)}；${product.genres.map(esc).join(' / ') || '品类未返回'}。`);
        lines.push(`- **支持小体量的信号：** ${item.scopeSignals.positive.map(esc).join('；') || '无强正向信号，主要依据品类基线'}。`);
        lines.push(`- **范围风险：** ${item.scopeSignals.negative.map(esc).join('；') || '未命中规则中的重制作信号；仍需人工核实'}。`);
        lines.push(`- **资源缺口：** ${item.resourceDetail.gaps.map(esc).join('；') || '未发现高权重技能/时间/预算硬缺口'}。`);
        const p = snapshot.screening.profile;
        lines.push(`- **下一步：** 先验证能否把范围压到当前画像的 ${p.teamSize} 人 × 每周 ${p.hoursPerWeek} 小时 × ${p.monthsAvailable} 个月可交付的 MVP；把美术、音频、营销缺口写成明确的采购或合作清单后再投入。Steam 页：${product.storeUrl}`, '');
      });
      if (consider.length > featured.length) lines.push(`其余 ${consider.length - featured.length} 条见上表与完整 CSV。`, '');
    }
  }

  lines.push('## 四、热度高但当前资源不匹配（观察池）', '');
  if (watch.length === 0) {
    lines.push('无。', '');
  } else {
    lines.push(table(
      ['SteamDB #', '游戏', '启发式品类', '关注者', '7日新增', '小体量分', '资源分', '主要资源缺口'],
      watch.map((item) => {
        const product = products.get(item.appId);
        return [
          item.rank,
          esc(item.title),
          esc(item.categoryLabel),
          fmt(product.follows),
          signed(product.gain7d),
          item.scopeScore,
          item.resourceFitScore,
          esc(item.resourceDetail.gaps.slice(0, 2).join('；') || '低于优先线'),
        ];
      }),
    ), '');
  }

  lines.push('## 五、Top 100 品类结构', '');
  const categoryRows = sortedCategories(snapshot).map((category) => [
    esc(category.label),
    category.count,
    `${fmt(category.sharePct, 1)}%`,
    fmt(category.medianFollowers),
    signed(category.totalGain7d),
    `${fmt(category.gainRatePct, 2)}%`,
    fmt(category.avgRank, 1),
    category.candidateCount,
    category.priorityCount,
  ]);
  lines.push(table(
    ['品类', '款数', '份额', '关注者中位数', '7日新增合计', '增量/关注', '平均排名', '小体量候选', '优先/可考虑'],
    categoryRows,
  ), '');
  const trend = renderTrendSection(snapshot.trends);
  lines.push(...trend, '');

  lines.push('## 七、方法与局限', '');
  for (const note of snapshot.limitations) lines.push(`- ${note}`);
  lines.push('- 分类是固定关键词 + Steam 官方品类/功能规则的启发式结果；“其他”表示公开元数据不足或未命中规则。');
  lines.push('- 需求分 = 65% 样本内关注者对数值 + 35% 7 日新增关注率；小体量分 = 品类基线 + 独立/单主体信号 − 大型组织、成熟 IP、重制作信号；资源分 = 55% 技能加权匹配 + 30% 可用人时/基准 + 15% 预算/基准；综合分 = 35% 需求 + 40% 小体量 + 25% 资源。权重是透明的决策辅助假设，不是统计拟合模型。');
  lines.push('- 完整 100 条的分数、标签、信号和链接见同周 CSV；机器可读数据见 `data/weeks/' + snapshot.week + '.json`，跨周序列见 `data/trends.json`。', '');

  return `${lines.join('\n')}\n`;
}

function renderTrendSection(trends) {
  const lines = ['## 六、周度品类趋势（筛选记录）', ''];
  if (!trends) return [...lines, '尚无趋势文件。', ''];
  lines.push(`- 当前周：${trends.latestWeek}；已记录 ${trends.weeks.length} 个周快照。`);
  if (!trends.comparison) {
    lines.push('- 状态：**本周为趋势基线。** 品类份额、关注者与 7 日新增已写入 trends.json；至少再采集下一个 ISO 周，才能计算周环比。', '');
    return lines;
  }
  const { currentWeek, baselineWeek, deltas, spanDays = null, spanWeeks = null, consecutiveWeeks = null } = trends.comparison;
  const current = trends.weeks.find((week) => week.week === currentWeek)?.categories ?? {};
  const gapNote = consecutiveWeeks === false
    ? `两次采集相隔 ${spanDays} 天（约 ${spanWeeks} 周），缺少中间周快照，因此是跨周累计对比，不是严格单周环比`
    : `两次采集相隔 ${spanDays ?? '—'} 天`;
  lines.push(`- 对比：${baselineWeek} → ${currentWeek}；${gapNote}。排名改善为正表示平均名次上升（数字变小）。`, '');
  const rows = Object.keys(current)
    .filter((id) => current[id].count > 0 || deltas[id]?.countDelta !== 0)
    .sort((a, b) => current[b].count - current[a].count || a.localeCompare(b))
    .map((id) => {
      const c = current[id];
      const d = deltas[id];
      return [
        esc(c.label),
        c.count,
        signed(d?.countDelta),
        `${fmt(c.sharePct, 1)}%`,
        signed(d?.shareDeltaPp, 'pp'),
        signed(d?.followersChangePct, '%'),
        signed(d?.gain7dChangePct, '%'),
        signed(d?.avgRankImprovement, ' 位'),
        signed(d?.candidateCountDelta),
        signed(d?.priorityCountDelta),
      ];
    });
  lines.push(table(
    ['品类', '款数', '款数Δ', '份额', '份额Δ', '关注者Δ', '7日新增Δ', '平均排名改善', '小体量候选Δ', '优先/可考虑Δ'],
    rows,
  ), '');
  return lines;
}

export function renderCsvReport(snapshot) {
  const products = new Map(snapshot.items.map((item) => [item.appId, item]));
  const items = [...snapshot.screening.items].sort((a, b) => (a.priorityPosition ?? 999) - (b.priorityPosition ?? 999));
  const headers = [
    ['week', 'week'],
    ['priorityPosition', 'priorityPosition'],
    ['steamdbRank', 'rank'],
    ['appId', 'appId'],
    ['title', 'title'],
    ['category', 'categoryLabel'],
    ['recommendation', 'recommendation'],
    ['recommendationZh', 'recommendationLabel'],
    ['scopeVerdict', 'scopeVerdict'],
    ['priorityScore', 'priorityScore'],
    ['marketDemandScore', 'marketDemandScore'],
    ['scopeScore', 'scopeScore'],
    ['resourceFitScore', 'resourceFitScore'],
    ['followers', 'product.follows'],
    ['gain7d', 'product.gain7d'],
    ['momentumPct', 'momentumPct'],
    ['scopePositive', 'signals.positive'],
    ['scopeNegative', 'signals.negative'],
    ['resourceGaps', 'resource.gaps'],
    ['developers', 'product.developers'],
    ['publishers', 'product.publishers'],
    ['genres', 'product.genres'],
    ['release', 'product.releaseText'],
    ['price', 'product.priceText'],
    ['storeUrl', 'product.storeUrl'],
    ['steamdbUrl', 'product.steamdbUrl'],
  ];
  const rows = items.map((item) => {
    const product = products.get(item.appId);
    const get = (key) => {
      if (key === 'week') return snapshot.week;
      if (key === 'recommendationLabel') return recommendationLabel(item.recommendation);
      if (key === 'scopeVerdict') return scopeVerdictLabel(item.scopeVerdict);
      if (key === 'signals.positive') return item.scopeSignals.positive;
      if (key === 'signals.negative') return item.scopeSignals.negative;
      if (key === 'resource.gaps') return item.resourceDetail?.gaps ?? [];
      if (key.startsWith('product.')) return product[key.slice('product.'.length)] ?? '';
      return item[key] ?? '';
    };
    return Object.fromEntries(headers.map(([label, key]) => [label, get(key)]));
  });
  return `\ufeff${toCsv(headers.map(([label]) => ({ label, key: label })), rows)}`;
}

export function renderTrendsMarkdown(trends) {
  const lines = ['# Steam 愿望单雷达｜周度品类趋势', ''];
  lines.push(`- 生成时间：${trends.generatedAt}`);
  lines.push(`- 已记录周次：${trends.weeks.map((week) => week.week).join('、') || '无'}`);
  lines.push(`- 口径：${trends.methodology.population}`);
  lines.push(`- 说明：${trends.methodology.trendBasis}`, '');
  if (trends.comparison) {
    const { currentWeek, baselineWeek, consecutiveWeeks = null, spanWeeks = null, spanDays = null } = trends.comparison;
    const current = trends.weeks.find((week) => week.week === currentWeek).categories;
    const deltas = trends.comparison.deltas;
    const rows = Object.keys(current)
      .filter((id) => current[id].count > 0 || deltas[id]?.countDelta !== 0)
      .sort((a, b) => current[b].count - current[a].count || a.localeCompare(b))
      .map((id) => [
        esc(current[id].label), current[id].count, signed(deltas[id]?.countDelta), `${fmt(current[id].sharePct, 1)}%`,
        signed(deltas[id]?.shareDeltaPp, 'pp'), signed(deltas[id]?.followersChangePct, '%'), signed(deltas[id]?.gain7dChangePct, '%'),
        signed(deltas[id]?.avgRankImprovement, ' 位'), signed(deltas[id]?.candidateCountDelta), signed(deltas[id]?.priorityCountDelta),
      ]);
    const heading = consecutiveWeeks === false
      ? `## 跨周对比（${baselineWeek} → ${currentWeek}；缺少中间周）`
      : `## 最新周环比（${baselineWeek} → ${currentWeek}）`;
    lines.push(heading, '');
    if (consecutiveWeeks === false) {
      lines.push(`两次采集相隔 ${spanDays} 天（约 ${spanWeeks} 周），以下变化是两次快照之间的累计差，不是严格单周环比。`, '');
    }
    lines.push(table(['品类', '款数', '款数Δ', '份额', '份额Δ', '关注者Δ', '7日新增Δ', '平均排名改善', '小体量候选Δ', '优先/可考虑Δ'], rows), '');
  } else {
    lines.push('## 基线已建立', '', '目前只有一个周快照，尚无周环比。继续按周采集后，本文件会显示款数、份额、关注者、7 日新增、平均名次和筛选数量的变化。', '');
  }
  lines.push('## 各周汇总', '');
  for (const week of trends.weeks) {
    lines.push(`### ${week.week}`, '');
    lines.push(`采集时间 ${week.capturedAt}；非 DLC 游戏 ${week.totals.eligibleGames} 款；关注者合计 ${fmt(week.totals.followers)}；7 日新增关注合计 ${signed(week.totals.gain7d)}；画像 fingerprint \`${week.profileFingerprint ?? '—'}\`。`, '');
    const rows = Object.values(week.categories)
      .filter((category) => category.count > 0)
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
      .map((category) => [esc(category.label), category.count, `${fmt(category.sharePct, 1)}%`, fmt(category.medianFollowers), signed(category.totalGain7d), `${fmt(category.gainRatePct, 2)}%`, fmt(category.avgRank, 1), category.candidateCount, category.priorityCount]);
    lines.push(table(['品类', '款数', '份额', '关注者中位数', '7日新增合计', '增量/关注', '平均排名', '小体量候选', '优先/可考虑'], rows), '');
  }
  return `${lines.join('\n')}\n`;
}

export async function writeReports(dataDir, snapshot, trends) {
  const reportsDir = path.resolve(dataDir, '..', 'reports');
  const files = {
    markdown: path.join(reportsDir, `${snapshot.week}.md`),
    csv: path.join(reportsDir, `${snapshot.week}.csv`),
    trends: path.join(reportsDir, 'trends.md'),
  };
  await writeTextAtomic(files.markdown, renderMarkdownReport({ ...snapshot, trends }));
  await writeTextAtomic(files.csv, renderCsvReport(snapshot));
  await writeTextAtomic(files.trends, renderTrendsMarkdown(trends));
  return files;
}
