import type { PersonaProfile } from './types.js';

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
  return profile;
}
