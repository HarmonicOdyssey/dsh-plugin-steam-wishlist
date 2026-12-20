import { CATEGORY_IDS, SKILL_KEYS } from './categories.js';
import { canonicalJson, clamp, round, sha256 } from './utils.js';

export const PROFILE_SCHEMA_VERSION = 1;

export function createDefaultProfile() {
  return {
    schemaVersion: PROFILE_SCHEMA_VERSION,
    isDefault: true,
    skillsConfirmed: false,
    label: '初始基准画像（示例假设，请按你的真实资源修改）',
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
    notes: '',
    updatedAt: null,
  };
}

const PROFILE_KEYS = new Set([
  'schemaVersion',
  'isDefault',
  'skillsConfirmed',
  'label',
  'teamSize',
  'hoursPerWeek',
  'monthsAvailable',
  'budgetUsd',
  'skills',
  'preferredCategories',
  'avoidCategories',
  'notes',
  'updatedAt',
]);

function finiteNumber(value, name, { min, max, integer = false }) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${name} must be a finite number.`);
  }
  if (value < min || value > max) throw new Error(`${name} must be between ${min} and ${max}.`);
  if (integer && !Number.isInteger(value)) throw new Error(`${name} must be an integer.`);
  return value;
}

export function normalizeProfile(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Profile must be an object.');
  }
  const base = createDefaultProfile();
  const profile = {
    ...base,
    ...input,
    skills: { ...base.skills, ...(input.skills ?? {}) },
    preferredCategories: input.preferredCategories ?? base.preferredCategories,
    avoidCategories: input.avoidCategories ?? base.avoidCategories,
  };

  if (typeof profile.label !== 'string' || profile.label.trim().length < 1 || profile.label.length > 120) {
    throw new Error('label must be a non-empty string of at most 120 characters.');
  }
  profile.label = profile.label.trim();
  finiteNumber(profile.teamSize, 'teamSize', { min: 1, max: 20, integer: true });
  finiteNumber(profile.hoursPerWeek, 'hoursPerWeek', { min: 1, max: 100 });
  finiteNumber(profile.monthsAvailable, 'monthsAvailable', { min: 1, max: 60 });
  finiteNumber(profile.budgetUsd, 'budgetUsd', { min: 0, max: 10000000 });
  for (const key of SKILL_KEYS) {
    finiteNumber(profile.skills[key], `skills.${key}`, { min: 0, max: 3 });
    profile.skills[key] = round(profile.skills[key], 1);
  }
  for (const key of ['preferredCategories', 'avoidCategories']) {
    const value = profile[key];
    if (!Array.isArray(value)) throw new Error(`${key} must be an array.`);
    for (const id of value) {
      if (!CATEGORY_IDS.includes(id)) throw new Error(`${key} contains unknown category "${id}".`);
    }
    profile[key] = [...new Set(value)];
  }
  const overlap = profile.preferredCategories.filter((id) => profile.avoidCategories.includes(id));
  if (overlap.length > 0) {
    throw new Error(`Categories cannot be both preferred and avoided: ${overlap.join(', ')}.`);
  }
  if (typeof profile.notes !== 'string' || profile.notes.length > 2000) {
    throw new Error('notes must be a string of at most 2000 characters.');
  }
  profile.schemaVersion = PROFILE_SCHEMA_VERSION;
  profile.isDefault = Boolean(input.isDefault);
  profile.skillsConfirmed = Boolean(input.skillsConfirmed);
  profile.updatedAt = typeof input.updatedAt === 'string' ? input.updatedAt : null;
  return profile;
}

export function mergeProfile(current, patch, now = new Date()) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    throw new Error('profile patch must be an object.');
  }
  for (const key of Object.keys(patch)) {
    if (!PROFILE_KEYS.has(key)) throw new Error(`Unknown profile field "${key}".`);
    if (key === 'schemaVersion' || key === 'isDefault' || key === 'skillsConfirmed' || key === 'updatedAt') {
      throw new Error(`Profile field "${key}" is managed by the plugin.`);
    }
  }
  const skillsComplete = Boolean(
    patch.skills
    && typeof patch.skills === 'object'
    && SKILL_KEYS.every((key) => Object.prototype.hasOwnProperty.call(patch.skills, key)),
  );
  const merged = {
    ...current,
    ...patch,
    skills: { ...current.skills, ...(patch.skills ?? {}) },
    preferredCategories: patch.preferredCategories ?? current.preferredCategories,
    avoidCategories: patch.avoidCategories ?? current.avoidCategories,
    isDefault: false,
    skillsConfirmed: Boolean(current.skillsConfirmed || skillsComplete),
    updatedAt: now.toISOString(),
  };
  if (typeof patch.label !== 'string') merged.label = current.isDefault ? '我的资源画像' : current.label;
  return normalizeProfile(merged);
}

export function profileFingerprint(profile) {
  const normalized = normalizeProfile(profile);
  const { isDefault: _isDefault, updatedAt: _updatedAt, ...material } = normalized;
  return sha256(canonicalJson(material)).slice(0, 16);
}

export function estimatedAvailableHours(profile) {
  return Math.round(profile.teamSize * profile.hoursPerWeek * 4.33 * profile.monthsAvailable);
}

export function profileSummary(profile) {
  const hours = estimatedAvailableHours(profile);
  return [
    `${profile.label}${profile.isDefault ? '｜示例基准，非真实自述' : !profile.skillsConfirmed ? '｜技能自评未确认，仍为示例占位' : ''}`,
    `团队 ${profile.teamSize} 人｜每周 ${profile.hoursPerWeek} 小时｜周期 ${profile.monthsAvailable} 个月｜约 ${hours} 人时｜预算 $${profile.budgetUsd}`,
    `技能：${SKILL_KEYS.map((key) => `${key}=${profile.skills[key]}/3`).join('，')}`,
  ].join('\n');
}
