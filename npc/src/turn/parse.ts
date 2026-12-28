import type { SceneState } from '../persona/types.js';
import { validateSceneState } from '../persona/validate.js';

export interface TurnOutput {
  lines: string[];
  sceneNote: string | null;
  stateSuggestion: SceneState | null;
}

export interface CandidateOutput extends TurnOutput {
  stance: string;
}

/** 모델 출력에서 JSON 한 덩어리를 읽는다. 코드 울타리나 앞뒤 말이 있어도 된다. */
export function parseTurnOutput(text: string): TurnOutput {
  return readTurn(parseObject(text));
}

/** 대사 후보 출력을 읽는다 (D-032). 모양이 틀린 후보는 버리고, 하나도 없으면 오류를 던진다. */
export function parseCandidatesOutput(text: string): CandidateOutput[] {
  const record = parseObject(text);
  if (!Array.isArray(record.candidates)) {
    throw new Error('후보 출력의 candidates는 배열이어야 합니다.');
  }
  const candidates = record.candidates.flatMap((item: unknown) => {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return [];
    const row = item as Record<string, unknown>;
    try {
      const stance = typeof row.stance === 'string' ? row.stance.trim() : '';
      return [{ ...readTurn(row), stance: [...stance].slice(0, 20).join('') }];
    } catch {
      return [];
    }
  });
  if (candidates.length === 0) throw new Error('후보 출력에서 읽을 수 있는 후보가 없습니다.');
  return candidates;
}

function parseObject(text: string): Record<string, unknown> {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('차례 출력에서 JSON을 찾지 못했습니다.');
  let value: unknown;
  try {
    value = JSON.parse(text.slice(start, end + 1));
  } catch {
    throw new Error('차례 출력의 JSON을 읽지 못했습니다.');
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('차례 출력은 JSON 객체여야 합니다.');
  }
  return value as Record<string, unknown>;
}

function readTurn(record: Record<string, unknown>): TurnOutput {
  if (!Array.isArray(record.lines) || !record.lines.every((line) => typeof line === 'string')) {
    throw new Error('차례 출력의 lines는 문자열 배열이어야 합니다.');
  }
  let stateSuggestion: SceneState | null = null;
  if (record.state_suggestion != null) {
    try {
      stateSuggestion = validateSceneState(record.state_suggestion);
    } catch {
      // 제안일 뿐이라 잘못되면 버린다.
    }
  }
  return {
    lines: record.lines as string[],
    sceneNote:
      typeof record.scene_note === 'string' && record.scene_note.trim()
        ? record.scene_note.trim()
        : null,
    stateSuggestion,
  };
}
