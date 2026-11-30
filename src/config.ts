export interface DialogueConfig {
  temperature: number;
  maxTokens: number;
  historyCharBudget: number;
  historyMaxMessages: number;
  knowledgeCharBudget: number;
}

export interface NpcConfig extends DialogueConfig {
  store: 'supabase' | 'memory';
  memory: MemoryConfig;
}

export interface MemoryConfig {
  enabled: boolean;
  embeddingModel: string;
  chunkMessages: number;
  minMessages: number;
  maxPerChunk: number;
  temperature: number;
  charBudget: number;
  maxItems: number;
  halfLifeHours: number;
}

function readNumber(
  env: Record<string, string | undefined>,
  key: string,
  fallback: number,
  kind: 'nonnegative-number' | 'positive-integer' | 'nonnegative-integer' | 'positive-number',
): number {
  const raw = env[key];
  if (raw === undefined) return fallback;
  const value = raw.trim() ? Number(raw) : NaN;
  if (kind === 'nonnegative-number' && Number.isFinite(value) && value >= 0) return value;
  if (kind === 'positive-number' && Number.isFinite(value) && value > 0) return value;
  if (kind === 'positive-integer' && Number.isSafeInteger(value) && value > 0) return value;
  if (kind === 'nonnegative-integer' && Number.isSafeInteger(value) && value >= 0) return value;

  const description = {
    'nonnegative-number': '0 이상의 유한한 수',
    'positive-number': '0보다 큰 유한한 수',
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
  const enabled = env.MEMORY_ENABLED ?? 'true';
  if (enabled !== 'true' && enabled !== 'false') {
    throw new Error('MEMORY_ENABLED에는 true 또는 false를 지정해야 합니다.');
  }
  return {
    store,
    temperature: readNumber(env, 'DIALOGUE_TEMPERATURE', 0.5, 'nonnegative-number'),
    maxTokens: readNumber(env, 'DIALOGUE_MAX_TOKENS', 300, 'positive-integer'),
    historyCharBudget: readNumber(env, 'DIALOGUE_HISTORY_CHARS', 4000, 'nonnegative-integer'),
    historyMaxMessages: readNumber(env, 'DIALOGUE_HISTORY_MESSAGES', 30, 'nonnegative-integer'),
    knowledgeCharBudget: readNumber(env, 'DIALOGUE_KNOWLEDGE_CHARS', 1500, 'nonnegative-integer'),
    memory: {
      enabled: enabled === 'true',
      embeddingModel: env.EMBEDDING_MODEL?.trim() ?? 'bge-m3',
      chunkMessages: readNumber(env, 'MEMORY_CHUNK_MESSAGES', 12, 'positive-integer'),
      minMessages: readNumber(env, 'MEMORY_MIN_MESSAGES', 4, 'positive-integer'),
      maxPerChunk: readNumber(env, 'MEMORY_MAX_PER_CHUNK', 5, 'positive-integer'),
      temperature: readNumber(env, 'MEMORY_TEMPERATURE', 0.2, 'nonnegative-number'),
      charBudget: readNumber(env, 'MEMORY_CHAR_BUDGET', 600, 'nonnegative-integer'),
      maxItems: readNumber(env, 'MEMORY_MAX_ITEMS', 5, 'nonnegative-integer'),
      halfLifeHours: readNumber(env, 'MEMORY_HALF_LIFE_HOURS', 72, 'positive-number'),
    },
  };
}

export function loadAdminPort(env: Record<string, string | undefined> = process.env): number {
  const port = readNumber(env, 'ADMIN_PORT', 5174, 'positive-integer');
  if (port > 65535) throw new Error('ADMIN_PORT에 1~65535 사이의 정수를 입력해야 합니다.');
  return port;
}
