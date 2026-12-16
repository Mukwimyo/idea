import { reasoningEfforts } from '../llm/types.js';
import type { ReasoningEffort } from '../llm/types.js';

export interface TurnConfig {
  apiKey: string;
  modelExtra: string;
  modelMajor: string;
  effort: ReasoningEffort;
  maxTokens: number;
  timeoutMs: number;
  historyMessages: number;
  knowledgeChars: number;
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
  return {
    apiKey,
    modelExtra: env.NPC_MODEL_EXTRA?.trim() || 'claude-haiku-5-5',
    modelMajor: env.NPC_MODEL_MAJOR?.trim() || 'claude-sonnet-5-5',
    effort: effort as ReasoningEffort,
    maxTokens: positiveInteger(env, 'NPC_TURN_MAX_TOKENS', 4000),
    timeoutMs: positiveInteger(env, 'NPC_TURN_TIMEOUT_MS', 120000),
    historyMessages: positiveInteger(env, 'NPC_TURN_HISTORY', 40),
    knowledgeChars: positiveInteger(env, 'NPC_TURN_KNOWLEDGE_CHARS', 1500),
  };
}
