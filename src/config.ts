export interface DialogueConfig {
  temperature: number;
  maxTokens: number;
  historyCharBudget: number;
  historyMaxMessages: number;
  knowledgeCharBudget: number;
}

export interface NpcConfig extends DialogueConfig {
  store: 'supabase' | 'memory';
}

function readNumber(
  env: Record<string, string | undefined>,
  key: string,
  fallback: number,
  kind: 'nonnegative-number' | 'positive-integer' | 'nonnegative-integer',
): number {
  const raw = env[key];
  if (raw === undefined) return fallback;
  const value = raw.trim() ? Number(raw) : NaN;
  if (kind === 'nonnegative-number' && Number.isFinite(value) && value >= 0) return value;
  if (kind === 'positive-integer' && Number.isSafeInteger(value) && value > 0) return value;
  if (kind === 'nonnegative-integer' && Number.isSafeInteger(value) && value >= 0) return value;

  const description = {
    'nonnegative-number': '0 이상의 유한한 수',
    'positive-integer': '양의 정수',
    'nonnegative-integer': '0 이상의 정수',
  }[kind];
  throw new Error(`${key}에 ${description}를 입력해야 합니다.`);
}

export function loadNpcConfig(env: Record<string, string | undefined> = process.env): NpcConfig {
  const store = env.NPC_STORE ?? 'supabase';
  if (store !== 'supabase' && store !== 'memory') {
    throw new Error('NPC_STORE에는 supabase 또는 memory를 지정해야 합니다.');
  }
  return {
    store,
    temperature: readNumber(env, 'DIALOGUE_TEMPERATURE', 0.8, 'nonnegative-number'),
    maxTokens: readNumber(env, 'DIALOGUE_MAX_TOKENS', 300, 'positive-integer'),
    historyCharBudget: readNumber(env, 'DIALOGUE_HISTORY_CHARS', 4000, 'nonnegative-integer'),
    historyMaxMessages: readNumber(env, 'DIALOGUE_HISTORY_MESSAGES', 30, 'nonnegative-integer'),
    knowledgeCharBudget: readNumber(env, 'DIALOGUE_KNOWLEDGE_CHARS', 1500, 'nonnegative-integer'),
  };
}
