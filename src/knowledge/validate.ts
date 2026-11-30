import type { NewKnowledgeItem } from '../store/types.js';

function readDate(value: unknown, label: string): string | null {
  if (value == null) return null;
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) {
    throw new Error(`${label}에 유효한 날짜와 시각을 입력해 주세요.`);
  }
  return new Date(value).toISOString();
}

function validateItem(value: unknown, index: number): NewKnowledgeItem {
  const label = `지식 항목 ${index + 1}`;
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`${label}은 JSON 객체여야 합니다.`);
  }
  const {
    title,
    content,
    kind,
    visibility,
    scope = [],
    starts_at,
    ends_at,
  } = value as Record<string, unknown>;
  if (typeof title !== 'string' || !title.trim() || typeof content !== 'string') {
    throw new Error(`${label}의 제목과 내용을 문자열로 입력해 주세요.`);
  }
  if (kind !== 'fact' && kind !== 'event') {
    throw new Error(`${label}의 종류는 fact 또는 event여야 합니다.`);
  }
  if (
    visibility !== 'public' &&
    visibility !== 'region' &&
    visibility !== 'affiliation' &&
    visibility !== 'private'
  ) {
    throw new Error(
      `${label}의 공개 범위는 public, region, affiliation, private 중 하나여야 합니다.`,
    );
  }
  if (
    !Array.isArray(scope) ||
    !scope.every(
      (entry: unknown): entry is string => typeof entry === 'string' && !!entry.trim(),
    ) ||
    (visibility === 'public') !== (scope.length === 0)
  ) {
    throw new Error(
      `${label}의 공개 범위를 확인해 주세요. 전체 공개이면 범위를 비우고, 그 밖에는 하나 이상 지정해 주세요.`,
    );
  }
  const start = readDate(starts_at, `${label} 시작 시각`);
  const end = readDate(ends_at, `${label} 종료 시각`);
  if (start && end && Date.parse(start) >= Date.parse(end)) {
    throw new Error(`${label}의 시작 시각은 종료 시각보다 빨라야 합니다.`);
  }
  return { title, content, kind, visibility, scope, starts_at: start, ends_at: end };
}

export function validateKnowledgeItems(input: unknown): NewKnowledgeItem[] {
  if (!Array.isArray(input)) throw new Error('가져올 지식은 JSON 배열이어야 합니다.');
  return input.map(validateItem);
}
