import { describe, expect, it } from 'vitest';
import { loadAdminPort, loadNpcConfig } from './config.js';

const memoryDefaults = {
  enabled: true,
  embeddingModel: 'bge-m3',
  chunkMessages: 12,
  minMessages: 4,
  maxPerChunk: 5,
  temperature: 0.2,
  charBudget: 600,
  maxItems: 5,
  halfLifeHours: 72,
};

describe('loadAdminPort', () => {
  it('관리자 포트의 기본값과 양쪽 경계값을 읽는다', () => {
    expect(loadAdminPort({})).toBe(5174);
    expect(loadAdminPort({ ADMIN_PORT: '1' })).toBe(1);
    expect(loadAdminPort({ ADMIN_PORT: '65535' })).toBe(65535);
  });

  it.each(['', '0', '-1', '5174.5', '65536', 'Infinity'])('%s을 거부한다', (port) => {
    expect(() => loadAdminPort({ ADMIN_PORT: port })).toThrow('ADMIN_PORT');
  });
});

describe('loadNpcConfig', () => {
  it('D-014와 D-015 기본값을 사용한다', () => {
    expect(loadNpcConfig({})).toEqual({
      store: 'supabase',
      factCheck: true,
      temperature: 0.5,
      maxTokens: 300,
      historyCharBudget: 4000,
      historyMaxMessages: 30,
      knowledgeCharBudget: 1500,
      memory: memoryDefaults,
    });
  });

  it('환경 변수에서 대화 한도와 메모리 저장소를 읽는다', () => {
    expect(
      loadNpcConfig({
        NPC_STORE: 'memory',
        DIALOGUE_TEMPERATURE: '0',
        DIALOGUE_MAX_TOKENS: '88',
        DIALOGUE_HISTORY_CHARS: '120',
        DIALOGUE_HISTORY_MESSAGES: '0',
        DIALOGUE_KNOWLEDGE_CHARS: '0',
        DIALOGUE_FACT_CHECK: 'false',
      }),
    ).toEqual({
      store: 'memory',
      factCheck: false,
      temperature: 0,
      maxTokens: 88,
      historyCharBudget: 120,
      historyMaxMessages: 0,
      knowledgeCharBudget: 0,
      memory: memoryDefaults,
    });
  });

  it('샘플링 조정값은 설정했을 때만 읽는다 (D-018)', () => {
    expect(loadNpcConfig({ DIALOGUE_TOP_P: ' ' })).not.toHaveProperty('topP');
    expect(
      loadNpcConfig({
        DIALOGUE_TOP_P: '1',
        DIALOGUE_FREQUENCY_PENALTY: '-2',
        DIALOGUE_PRESENCE_PENALTY: '0.6',
      }),
    ).toMatchObject({ topP: 1, frequencyPenalty: -2, presencePenalty: 0.6 });
  });

  it('기억 설정을 읽고 빈 임베딩 모델을 허용한다', () => {
    expect(
      loadNpcConfig({
        MEMORY_ENABLED: 'false',
        EMBEDDING_MODEL: ' ',
        MEMORY_CHUNK_MESSAGES: '8',
        MEMORY_MIN_MESSAGES: '3',
        MEMORY_MAX_PER_CHUNK: '2',
        MEMORY_TEMPERATURE: '0',
        MEMORY_CHAR_BUDGET: '350',
        MEMORY_MAX_ITEMS: '4',
        MEMORY_HALF_LIFE_HOURS: '36.5',
      }).memory,
    ).toEqual({
      enabled: false,
      embeddingModel: '',
      chunkMessages: 8,
      minMessages: 3,
      maxPerChunk: 2,
      temperature: 0,
      charBudget: 350,
      maxItems: 4,
      halfLifeHours: 36.5,
    });
  });

  it.each([
    ['NPC_STORE', 'file'],
    ['DIALOGUE_TEMPERATURE', 'Infinity'],
    ['DIALOGUE_TEMPERATURE', '-0.2'],
    ['DIALOGUE_MAX_TOKENS', '0'],
    ['DIALOGUE_HISTORY_CHARS', ' '],
    ['DIALOGUE_HISTORY_MESSAGES', '2.5'],
    ['DIALOGUE_KNOWLEDGE_CHARS', '-1'],
    ['DIALOGUE_FACT_CHECK', 'yes'],
    ['DIALOGUE_TOP_P', '0'],
    ['DIALOGUE_TOP_P', '1.1'],
    ['DIALOGUE_FREQUENCY_PENALTY', '2.5'],
    ['DIALOGUE_PRESENCE_PENALTY', 'abc'],
    ['MEMORY_ENABLED', 'yes'],
    ['MEMORY_CHUNK_MESSAGES', '0'],
    ['MEMORY_HALF_LIFE_HOURS', '0'],
  ])('%s 값이 %s이면 오류를 내고 변수명을 알린다', (key, value) => {
    expect(() => loadNpcConfig({ [key]: value })).toThrow(key);
  });
});
