/**
 * A fixed, versioned taxonomy. Classification is a transparent keyword/genre
 * heuristic over Steam Store metadata, not a human editorial genre label.
 */
export const TAXONOMY_VERSION = 1;

export const SKILL_KEYS = [
  'programming',
  'design',
  'writing',
  'art2d',
  'art3d',
  'audio',
  'marketing',
];

export const CATEGORIES = [
  {
    id: 'puzzle_casual',
    label: '解谜 / 休闲',
    labelEn: 'Puzzle & casual',
    description: '规则清楚、内容规模可控的轻量玩法。',
    smallTeamBaseline: 82,
    effortHours: 350,
    budgetUsd: 200,
    skills: { design: 3, programming: 2, art2d: 2, writing: 1, audio: 1, marketing: 1 },
  },
  {
    id: 'cozy_life_sim',
    label: '温馨生活 / 经营',
    labelEn: 'Cozy life & farming sim',
    description: '以生活、农场、陪伴、轻度经营为主的温馨体验。',
    smallTeamBaseline: 72,
    effortHours: 900,
    budgetUsd: 600,
    skills: { design: 3, programming: 2, art2d: 2, art3d: 1, writing: 1, audio: 1, marketing: 1 },
  },
  {
    id: 'simulation_strategy',
    label: '模拟 / 策略',
    labelEn: 'Simulation & strategy',
    description: '模拟经营、RTS、建造管理、自动化等系统驱动型品类。',
    smallTeamBaseline: 66,
    effortHours: 1300,
    budgetUsd: 800,
    skills: { programming: 3, design: 3, art2d: 1, art3d: 1, writing: 1, audio: 1, marketing: 1 },
  },
  {
    id: 'narrative_adventure',
    label: '叙事 / 悬疑冒险',
    labelEn: 'Narrative & mystery adventure',
    description: '叙事、调查、悬疑驱动，重文本和氛围而非大规模资产。',
    smallTeamBaseline: 64,
    effortHours: 700,
    budgetUsd: 500,
    skills: { writing: 3, design: 2, programming: 1, art2d: 2, art3d: 1, audio: 2, marketing: 1 },
  },
  {
    id: 'roguelike_arcade',
    label: '肉鸽 / 动作街机',
    labelEn: 'Roguelike & arcade action',
    description: '肉鸽、自走棋、平台跳跃、跑酷、紧凑型动作玩法。',
    smallTeamBaseline: 57,
    effortHours: 1100,
    budgetUsd: 800,
    skills: { programming: 3, design: 3, art2d: 2, art3d: 1, writing: 1, audio: 1, marketing: 1 },
  },
  {
    id: 'turn_based_rpg',
    label: '回合制 / 剧情 RPG',
    labelEn: 'Turn-based & story RPG',
    description: '回合制、队伍战术、剧情向角色扮演；内容量大但实时资产压力较低。',
    smallTeamBaseline: 52,
    effortHours: 2200,
    budgetUsd: 1500,
    skills: { programming: 2, design: 3, writing: 3, art2d: 2, audio: 2, marketing: 1 },
  },
  {
    id: 'systems_sandbox',
    label: '系统沙盒 / 沉浸模拟',
    labelEn: 'Systems sandbox & immersive sim',
    description: '以互相作用的规则、生成式世界和涌现玩法为核心的中等体量沙盒。',
    smallTeamBaseline: 50,
    effortHours: 1800,
    budgetUsd: 1500,
    skills: { programming: 3, design: 3, art2d: 2, art3d: 1, writing: 1, audio: 1, marketing: 1 },
  },
  {
    id: 'horror_survival',
    label: '恐怖 / 生存恐怖',
    labelEn: 'Horror & survival horror',
    description: '恐怖氛围、生存压力和敌人设计驱动，通常依赖美术与音频表现。',
    smallTeamBaseline: 40,
    effortHours: 1600,
    budgetUsd: 1200,
    skills: { programming: 3, design: 3, art2d: 1, art3d: 2, writing: 1, audio: 2, marketing: 1 },
  },
  {
    id: 'multiplayer_online',
    label: '多人联机 / 在线',
    labelEn: 'Multiplayer & online',
    description: '以联机、合作、对抗或持续在线为核心；包含 F2P/MMO，运营与网络成本另计。',
    smallTeamBaseline: 36,
    effortHours: 2600,
    budgetUsd: 2000,
    skills: { programming: 3, design: 2, art2d: 1, art3d: 2, writing: 1, audio: 1, marketing: 2 },
  },
  {
    id: 'sandbox_survival',
    label: '开放世界 / 生存建造',
    labelEn: 'Open-world survival & crafting',
    description: '开放世界、生存建造、载具或大规模探索，系统与内容吞吐通常较大。',
    smallTeamBaseline: 30,
    effortHours: 3200,
    budgetUsd: 2500,
    skills: { programming: 3, design: 3, art2d: 2, art3d: 2, writing: 1, audio: 1, marketing: 2 },
  },
  {
    id: 'action_adventure',
    label: '动作冒险 / 动作 RPG',
    labelEn: 'Action adventure & action RPG',
    description: '电影化动作、大型动作 RPG、高规格 3D 动作；通常需要较大团队和长周期。',
    smallTeamBaseline: 18,
    effortHours: 4600,
    budgetUsd: 5000,
    skills: { programming: 3, design: 3, writing: 2, art2d: 1, art3d: 3, audio: 2, marketing: 2 },
  },
  {
    id: 'other',
    label: '其他 / 待归类',
    labelEn: 'Other / unclassified',
    description: '公开元数据不足，或不符合上述规则的条目。',
    smallTeamBaseline: 35,
    effortHours: 1800,
    budgetUsd: 1500,
    skills: { programming: 2, design: 2, writing: 1, art2d: 1, art3d: 1, audio: 1, marketing: 1 },
  },
];

export const CATEGORY_IDS = CATEGORIES.map((category) => category.id);
export const CATEGORY_BY_ID = Object.fromEntries(CATEGORIES.map((category) => [category.id, category]));

/**
 * @param {{title?:string, shortDescription?:string, genres?:string[], categories?:string[], type?:string, isDlc?:boolean}} item
 */
export function classifyCategory(item) {
  if (item.isDlc || item.type === 'dlc') {
    return { category: 'dlc', label: 'DLC / 非独立游戏', rule: 'dlc' };
  }
  const genres = item.genres ?? [];
  const features = item.categories ?? item.features ?? [];
  const text = `${item.title ?? ''} ${item.shortDescription ?? ''}`.toLowerCase();
  const has = (genre) => genres.includes(genre);
  const done = (category, rule) => ({
    category,
    label: CATEGORY_BY_ID[category].label,
    rule,
  });

  if (
    has('Massively Multiplayer')
    || has('Free To Play')
    || features.includes('MMO')
    || features.includes('In-App Purchases')
    || /\bmmorpg\b|\bmmo\b|\bfree-to-play\b/.test(text)
  ) {
    return done('multiplayer_online', 'mmo_or_f2p');
  }

  if (
    /\blife[- ]sim(?:ulator)?\b|farming (?:life )?sim|narrative farming|farming life|creature-collecting farming sim|witch life-sim|cozy (?:and spooky )?co-op|spooky co-op|build a family of|life simulation/
      .test(text)
  ) {
    return done('cozy_life_sim', 'cozy_life_keywords');
  }

  // A store page that lists only multiplayer/co-op features is an online-first game.
  if (
    (features.includes('Multi-player') || features.includes('Co-op'))
    && !features.includes('Single-player')
  ) {
    return done('multiplayer_online', 'store_features_online_only');
  }

  if (
    /immersive rpg sandbox|rpg sandbox|randomly generated open world|mystical multiplayer sandbox|every pixel is yours|build spaceships.*(?:factions|territory)|dystopian rpg/
      .test(text)
  ) {
    return done('systems_sandbox', 'systems_sandbox_keywords');
  }

  const survivalWord = /\bsurvive\b|\bsurvival\b/.test(text);
  const craftWord = /\bcraft(?:ing)?\b|\bbuild(?:ing)?\b|\bconstruct\b|\bscavenge\b/.test(text);
  const openWorld = /\bopen[- ]world\b|\bexploration together\b/.test(text);
  const sandboxWord = /\bsandbox\b/.test(text) && (has('Action') || has('Strategy') || has('RPG'));
  const survivalSignal = survivalWord
    && (craftWord || openWorld || /survive alone|survive &|survival (?:game|sim)/.test(text));
  if (survivalSignal || sandboxWord) {
    return done('sandbox_survival', 'survival_or_sandbox_keywords');
  }

  if (
    /\bhorror\b|survival horror|haunted|ghouls|flesh-hungry|infected|undead|nightmarish|zombie|zombies/
      .test(text)
  ) {
    return done('horror_survival', 'horror_keywords');
  }

  const coopSignal = (features.includes('Co-op') || features.includes('Online Co-op'))
    && /\bco-?op\b|cooperative|with friends|team up|team-up|players\b|friends\b/.test(text)
    && !has('Simulation')
    && !has('Strategy');
  if (coopSignal) {
    return done('multiplayer_online', 'coop_keywords');
  }

  if (
    has('RPG')
    && (/turn[- ]based|\bcrpg\b|party-based|tactical combat|\bpersona\b/.test(text)
      || (!has('Action') && !has('Simulation')))
  ) {
    return done('turn_based_rpg', 'rpg_turn_based_signal');
  }

  if (/roguelike|roguelite|autobattler|platformer|metroidvania|parkour|bullet hell|close-quarters gunfights/.test(text)) {
    return done('roguelike_arcade', 'roguelike_or_arcade_keywords');
  }

  if (has('Strategy') || has('Simulation')) {
    return done('simulation_strategy', 'strategy_or_simulation_genre');
  }

  if (
    /\bnarrative\b|\bmystery\b|psychological|investigat|story-driven/.test(text)
    && !/\bfps\b|shooter/.test(text)
  ) {
    return done('narrative_adventure', 'narrative_keywords');
  }

  if (has('Action') || has('Adventure') || has('RPG')) {
    return done('action_adventure', 'action_adventure_genre');
  }

  if (has('Casual')) {
    return done('puzzle_casual', 'casual_genre');
  }

  return done('other', 'fallback');
}
