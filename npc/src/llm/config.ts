import { reasoningEfforts } from './types.js';
import type { ReasoningEffort } from './types.js';

export interface LLMConnectionConfig {
  baseUrl: string;
  apiKey?: string;
  timeoutMs: number;
}

export interface LLMConfig extends LLMConnectionConfig {
  model: string;
  reasoningEffort?: ReasoningEffort;
}

export function loadLLMConfig(env: Record<string, string | undefined> = process.env): LLMConfig {
  const baseUrl = env.LLM_BASE_URL ?? 'http://localhost:11434/v1';
  const url = URL.parse(baseUrl);
  if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:')) {
    throw new Error('LLM_BASE_URL은 유효한 HTTP 또는 HTTPS URL이어야 합니다.');
  }

  const model = env.LLM_MODEL;
  if (!model) {
    throw new Error('LLM_MODEL에 사용할 모델 이름을 지정해야 합니다.');
  }

  const timeoutMs = Number(env.LLM_TIMEOUT_MS ?? '120000');
  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0) {
    throw new Error('LLM_TIMEOUT_MS는 밀리초 단위의 양의 정수여야 합니다.');
  }
  const reasoningEffort = env.LLM_REASONING_EFFORT || undefined;
  if (
    reasoningEffort !== undefined &&
    !reasoningEfforts.includes(reasoningEffort as ReasoningEffort)
  ) {
    throw new Error('LLM_REASONING_EFFORT는 none, low, medium, high 중 하나여야 합니다.');
  }

  const apiKey = env.LLM_API_KEY;
  return {
    baseUrl: baseUrl.replace(/\/+$/, ''),
    model,
    timeoutMs,
    ...(apiKey ? { apiKey } : {}),
    ...(reasoningEffort ? { reasoningEffort: reasoningEffort as ReasoningEffort } : {}),
  };
}
