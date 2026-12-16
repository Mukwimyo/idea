import { describe, expect, it } from 'vitest';
import { loadNpcConfig } from '../src/config.js';
import type { ChatMessage, ChatRequest, ChatResponse, LLMProvider } from '../src/llm/index.js';
import { buildExample, chooseCandidates, runScene } from './finetune-data.js';
import { world } from './finetune-fixtures/moraegot/scenes.js';

function response(
  content: string,
  finishReason: ChatResponse['finishReason'] = 'stop',
): ChatResponse {
  return {
    content,
    finishReason,
    model: '시험 모델',
    options: { model: '시험 모델' },
    latencyMs: 1,
  };
}

function candidate(
  target: string,
  raw = target,
  finishReason: ChatResponse['finishReason'] = 'stop',
) {
  return { target, response: response(raw, finishReason) };
}

describe('후보 고르기', () => {
  it('다듬은 후보도 받아들이고, 다음 턴에는 다듬지 않은 첫 후보를 쓴다', () => {
    const trimmed = candidate('다 닫았당께요.', '문옥순: 다 닫았당께요.');
    const first = candidate('그라제, 저기 앉으셔요.');
    const second = candidate('다 닫았당께요.');
    const drafts = [
      trimmed,
      candidate('다 닫았당께요.', '다 닫았당께요.', 'length'),
      candidate('*웃는당께요*'),
      candidate('도움이 필요하당께요?'),
      first,
      candidate('알겠어요.'),
      second,
    ];
    expect(chooseCandidates(drafts, { marker: /당께요|그라제/, earlier: [] })).toEqual({
      accepted: [trimmed, first, second],
      selected: first,
      rejected: [['종료:length'], ['빈 대사'], ['service'], ['말투']],
    });
  });

  it('다듬은 후보만 통과하면 그 후보로 이어 간다', () => {
    const trimmed = candidate('다 닫았당께요.', '문옥순: 다 닫았당께요.');
    expect(chooseCandidates([trimmed], { earlier: [] }).selected).toBe(trimmed);
  });

  it('모두 탈락하면 진행할 후보가 없다', () => {
    expect(chooseCandidates([candidate('')], { earlier: [] })).toEqual({
      accepted: [],
      selected: undefined,
      rejected: [['빈 대사']],
    });
  });
});

it('학습 예시에 실제 메시지 순서와 내용, 정리된 대사와 모델을 기록한다', () => {
  const messages: ChatMessage[] = [
    { role: 'system', content: '인물 설정\n말투 규칙' },
    { role: 'assistant', content: '지난 대사' },
    { role: 'user', content: '끝 문구\n(속으로 떠올린다: 확인한 사실)' },
  ];
  const context = { world: '모래곶', scene: '시험 장면', speaker: '문옥순' };
  const example = buildExample(messages, candidate('여기랑께요.', '문옥순: 여기랑께요.'), context);
  expect(JSON.parse(JSON.stringify(example))).toEqual({
    messages,
    target: '여기랑께요.',
    meta: { ...context, model: '시험 모델', raw_changed: true },
  });
  expect(example.messages).not.toBe(messages);
});

describe('학습 장면 실행', () => {
  it('사실 확인은 한 번만 하고, 대사 요청을 그대로 반복한 뒤 다듬지 않은 첫 통과 후보만 대화에 넣는다', async () => {
    const requests: ChatRequest[] = [];
    const outputs = [
      '모름',
      '문옥순: 그라제, 바구니는 저기 둬요.',
      '바구니는 문턱 안에 두시랑께요.',
      '그라제, 의자부터 빼 드려요.',
      '모름',
      '바구니는 문턱 안에 두시랑께요.',
      '그라제, 바람 좀 쐬고 와요.',
      '문옥순: 거긴 차가운디 앉으실랑께요?',
    ];
    const provider: LLMProvider = {
      name: '시험 공급자',
      listModels: async () => [],
      chat: async (request) => {
        requests.push(request);
        const output = outputs[requests.length - 1];
        if (output === undefined) throw new Error('예상 밖의 호출');
        return response(output);
      },
    };
    const result = await runScene(
      world,
      {
        id: 'test',
        title: '빈 의자',
        setting: '다방',
        npcs: ['mun-oksun'],
        user: '손님',
        lines: ['잠시 쉬어도 돼요?', '바깥은 아직 춥네요.'],
      },
      provider,
      { ...loadNpcConfig({}), temperature: 0.8 },
      3,
    );
    expect(requests).toHaveLength(8);
    expect(requests[0]).toMatchObject({ temperature: 0, maxTokens: 100 });
    expect(requests[4]).toMatchObject({ temperature: 0, maxTokens: 100 });
    expect(requests.slice(1, 4)).toEqual(Array(3).fill(requests[1]));
    expect(requests.slice(5)).toEqual(Array(3).fill(requests[5]));
    expect(result.stoppedAt).toBeUndefined();
    expect(result.examples.map(({ target }) => target)).toEqual([
      '그라제, 바구니는 저기 둬요.',
      outputs[2],
      outputs[3],
      outputs[6],
      '거긴 차가운디 앉으실랑께요?',
    ]);
    expect(result.examples.map(({ meta }) => meta.raw_changed)).toEqual([
      true,
      false,
      false,
      false,
      true,
    ]);
    expect(result.examples[0]?.messages).toEqual(requests[1]?.messages);
    expect(result.examples[3]?.messages).toEqual(requests[5]?.messages);
    const history = result.examples[3]?.messages.map(({ content }) => content).join('\n');
    expect(history).toContain('바구니는 문턱 안에 두시랑께요.');
    expect(history).toContain('속으로 확인한다');
    expect(history).not.toContain('의자부터 빼 드려요.');
  });

  it('통과 후보가 없으면 다음 턴을 생성하지 않는다', async () => {
    let calls = 0;
    const provider: LLMProvider = {
      name: '시험 공급자',
      listModels: async () => [],
      chat: async () => {
        calls++;
        return response('도움이 필요하당께요?');
      },
    };
    const scene = world.scenes.find((item) => item.id === 'broken-music');
    if (!scene) throw new Error('시험 장면이 없습니다.');
    expect(await runScene(world, scene, provider, loadNpcConfig({}), 3)).toEqual({
      examples: [],
      stoppedAt: 1,
      reasons: [['service'], ['service'], ['service']],
    });
    expect(calls).toBe(3);
  });
});
