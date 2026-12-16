import { traitKeys } from './types.js';
import type { PersonaProfile, PersonaTraits, SceneState } from './types.js';

function readObject(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`${path}: JSON 객체여야 합니다.`);
  }
  return value as Record<string, unknown>;
}

function readText(value: unknown, path: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`${path}: 비어 있지 않은 문자열이어야 합니다.`);
  }
  return value;
}

function readArray<T>(
  value: unknown,
  path: string,
  readItem: (item: unknown, path: string) => T,
): T[] {
  if (!Array.isArray(value)) {
    throw new Error(`${path}: 배열이어야 합니다.`);
  }
  return Array.from(value, (item: unknown, index) => readItem(item, `${path}[${index}]`));
}

function readInteger(value: unknown, path: string, min: number, max: number): number {
  if (!Number.isInteger(value) || (value as number) < min || (value as number) > max) {
    const range = max === Infinity ? `${min} 이상` : `${min}~${max}`;
    throw new Error(`${path}: ${range} 정수여야 합니다.`);
  }
  return value as number;
}

function readTraits(value: unknown, path: string): PersonaTraits {
  const input = readObject(value, path);
  const traits: PersonaTraits = {};
  for (const key of Object.keys(input)) {
    if (!(traitKeys as readonly string[]).includes(key)) {
      throw new Error(`${path}.${key}: 알 수 없는 성격값입니다.`);
    }
  }
  for (const key of traitKeys) {
    if (input[key] !== undefined) traits[key] = readInteger(input[key], `${path}.${key}`, 1, 5);
  }
  return traits;
}

export function validateSceneState(value: unknown): SceneState {
  const input = readObject(value, '상태값');
  const state: SceneState = {};
  if (input.mood !== undefined) state.mood = readText(input.mood, 'mood');
  if (input.fatigue !== undefined) state.fatigue = readInteger(input.fatigue, 'fatigue', 1, 5);
  if (input.reveal_stage !== undefined) {
    state.reveal_stage = readInteger(input.reveal_stage, 'reveal_stage', 0, Infinity);
  }
  if (input.note !== undefined) {
    if (typeof input.note !== 'string') throw new Error('note: 문자열이어야 합니다.');
    state.note = input.note;
  }
  return state;
}

export function validatePersonaProfile(value: unknown): PersonaProfile {
  const input = readObject(value, '인물 설정');
  const profile: PersonaProfile = {
    name: readText(input.name, 'name'),
    summary: readText(input.summary, 'summary'),
    region: readText(input.region, 'region'),
    affiliations: readArray(input.affiliations, 'affiliations', readText),
    personality: readText(input.personality, 'personality'),
    speechStyle: readText(input.speechStyle, 'speechStyle'),
    background: readText(input.background, 'background'),
  };

  for (const key of ['aliases', 'interests', 'exampleLines'] as const) {
    if (input[key] !== undefined) {
      profile[key] = readArray(input[key], key, readText);
    }
  }
  if (input.relationships !== undefined) {
    profile.relationships = readArray(input.relationships, 'relationships', (item, path) => {
      const relationship = readObject(item, path);
      const slug = readText(relationship.slug, `${path}.slug`);
      if (!/^[a-z0-9][a-z0-9_-]*$/.test(slug)) {
        throw new Error(
          `${path}.slug: 소문자 영문 또는 숫자로 시작하고 소문자 영문, 숫자, _, -만 써야 합니다.`,
        );
      }
      return { slug, description: readText(relationship.description, `${path}.description`) };
    });
  }
  if (input.tier !== undefined) {
    if (input.tier !== 'extra' && input.tier !== 'major') {
      throw new Error('tier: extra 또는 major여야 합니다.');
    }
    profile.tier = input.tier;
  }
  for (const key of ['goal', 'surface', 'inner', 'flaw'] as const) {
    if (input[key] !== undefined) profile[key] = readText(input[key], key);
  }
  if (input.revealStages !== undefined) {
    profile.revealStages = readArray(input.revealStages, 'revealStages', readText);
  }
  if (input.traits !== undefined) profile.traits = readTraits(input.traits, 'traits');
  return profile;
}
