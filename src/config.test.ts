import { describe, expect, it } from 'vitest';
import { loadNpcConfig } from './config.js';

describe('loadNpcConfig', () => {
  it('D-014 기본값을 사용한다', () => {
    expect(loadNpcConfig({})).toEqual({
      store: 'supabase',
      temperature: 0.8,
      maxTokens: 300,
      historyCharBudget: 4000,
      historyMaxMessages: 30,
      knowledgeCharBudget: 1500,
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
      }),
    ).toEqual({
      store: 'memory',
      temperature: 0,
      maxTokens: 88,
      historyCharBudget: 120,
      historyMaxMessages: 0,
      knowledgeCharBudget: 0,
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
  ])('%s 값이 %s이면 오류를 내고 변수명을 알린다', (key, value) => {
    expect(() => loadNpcConfig({ [key]: value })).toThrow(key);
  });
});
