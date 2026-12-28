import { reasoningEfforts } from '../llm/types.js';
import type { ReasoningEffort } from '../llm/types.js';
import { TURN_PROMPT_VERSION, turnPromptVersions } from './prompt.js';
import type { TurnPromptVersion } from './prompt.js';

/** 대사 후보 기본 모델 (D-032 8). */
export const DEFAULT_PICK_MODEL = 'claude-sonnet-5-6';

export interface TurnConfig {
  apiKey: string;
  modelExtra: string;
  modelMajor: string;
  /** 대사 후보 모델. 인물 비중과 상관없이 쓴다. 없으면 DEFAULT_PICK_MODEL (D-032 8). */
  modelPick?: string;
  effort: ReasoningEffort;
  maxTokens: number;
  timeoutMs: number;
  historyMessages: number;
  knowledgeChars: number;
  /** 없으면 TURN_PROMPT_VERSION (D-027 3). */
  promptVersion?: TurnPromptVersion;
  /** 한 번에 만드는 대사 후보 수. 없으면 3 (D-032). */
  candidateCount?: number;
}

function positiveInteger(env: Record<string, string | undefined>, key: string, fallback: number) {
  const raw = env[key]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${key}에 양의 정수를 입력해야 합니다.`);
  }
  return value;
}

/** 차례 생성 설정 (D-026 7). ANTHROPIC_API_KEY가 없으면 undefined(차례 생성을 끈다). */
export function loadTurnConfig(
  env: Record<string, string | undefined> = process.env,
): TurnConfig | undefined {
  const apiKey = env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) return undefined;
  const effort = env.NPC_TURN_EFFORT?.trim() || 'low';
  if (!reasoningEfforts.includes(effort as ReasoningEffort)) {
    throw new Error('NPC_TURN_EFFORT는 none, low, medium, high 중 하나여야 합니다.');
  }
  const promptVersion = env.NPC_TURN_PROMPT?.trim() || TURN_PROMPT_VERSION;
  if (!turnPromptVersions.includes(promptVersion as TurnPromptVersion)) {
    throw new Error(`NPC_TURN_PROMPT는 ${turnPromptVersions.join(', ')} 중 하나여야 합니다.`);
  }
  const candidateCount = positiveInteger(env, 'NPC_CANDIDATE_COUNT', 3);
  if (candidateCount < 2 || candidateCount > 5) {
    throw new Error('NPC_CANDIDATE_COUNT는 2에서 5 사이여야 합니다.');
  }
  return {
    apiKey,
    modelExtra: env.NPC_MODEL_EXTRA?.trim() || 'claude-haiku-5-5',
    modelMajor: env.NPC_MODEL_MAJOR?.trim() || 'claude-sonnet-5-5',
    modelPick: env.NPC_MODEL_PICK?.trim() || DEFAULT_PICK_MODEL,
    effort: effort as ReasoningEffort,
    maxTokens: positiveInteger(env, 'NPC_TURN_MAX_TOKENS', 4000),
    timeoutMs: positiveInteger(env, 'NPC_TURN_TIMEOUT_MS', 120000),
    historyMessages: positiveInteger(env, 'NPC_TURN_HISTORY', 40),
    knowledgeChars: positiveInteger(env, 'NPC_TURN_KNOWLEDGE_CHARS', 1500),
    promptVersion: promptVersion as TurnPromptVersion,
    candidateCount,
  };
}
