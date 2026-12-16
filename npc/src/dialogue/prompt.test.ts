import { beforeEach, describe, expect, it } from 'vitest';
import type { MemoryCandidate } from '../memory/retrieve.js';
import type { PersonaProfile } from '../persona/types.js';
import { MemoryStore } from '../store/memory.js';
import type { Message } from '../store/types.js';
import { buildPrompt } from './prompt.js';
import type { PromptInput } from './prompt.js';

const profile: PersonaProfile = {
  name: '해진',
  summary: '지도 제작자',
  region: '항구',
  affiliations: ['상회'],
  personality: '조용하다',
  speechStyle: '짧게 답한다',
  background: '산에서 자랐다',
};

let input: PromptInput;
let known: Awaited<ReturnType<MemoryStore['addKnowledgeItem']>>;

beforeEach(async () => {
  const store = new MemoryStore();
  const room = await store.createRoom('바닷길', '등대 아래에 있다.');
  const hejin = await store.savePersonaVersion('hejin', profile);
  const mora = await store.savePersonaVersion('mora', { ...profile, name: '모라' });
  const gone = await store.savePersonaVersion('gone', { ...profile, name: '떠난 사람' });
  const self = await store.addParticipant(room.id, {
    persona_id: hejin.persona_id,
    user_name: null,
  });
  const friend = await store.addParticipant(room.id, {
    persona_id: mora.persona_id,
    user_name: null,
  });
  const user = await store.addParticipant(room.id, { persona_id: null, user_name: '손님' });
  const left = await store.addParticipant(room.id, {
    persona_id: gone.persona_id,
    user_name: null,
  });
  known = await store.addKnowledgeItem({
    title: '부두',
    content: '문이 닫혔다.',
    kind: 'fact',
    visibility: 'public',
  });
  await store.addMessage({ room_id: room.id, participant_id: self.id, content: ' 먼저 왔어. ' });
  await store.addMessage({ room_id: room.id, participant_id: friend.id, content: '안녕.' });
  await store.addMessage({ room_id: room.id, participant_id: left.id, content: '갈게.' });
  await store.addMessage({ room_id: room.id, participant_id: user.id, content: '출발할까?' });
  await store.addMessage({ room_id: room.id, participant_id: self.id, content: '*끄덕인다*' });
  await store.leaveParticipant(room.id, left.id);
  const participants = await store.listParticipants(room.id);
  const speaker = participants.find((participant) => participant.persona_id === hejin.persona_id);
  if (!speaker?.persona) throw new Error('테스트 NPC가 없습니다.');
  input = {
    speaker,
    room,
    participants,
    knowledge: [],
    history: await store.listMessages(room.id),
    limits: { historyCharBudget: 4000, historyMaxMessages: 30 },
  };
});

describe('buildPrompt', () => {
  it('기억을 오래된 순으로 표시하고 같은 시각과 입력이면 동일한 v6을 만든다', () => {
    const now = new Date('2026-11-30T12:00:00Z');
    const event = (id: string, created_at: string): MemoryCandidate => ({
      id,
      source: 'event',
      created_at,
      content: id,
      importance: 3,
      about: [],
    });
    const populated = {
      ...input,
      knowledge: [known],
      memory: {
        now,
        items: [
          event('귀환', now.toISOString()),
          event('출발', '2026-10-30T12:00:00Z'),
          event('계약', '2026-11-29T12:00:00Z'),
          event('항해', '2026-11-26T12:00:00Z'),
        ],
      },
    };
    const result = buildPrompt(populated);
    const system = result.messages[0].content;
    expect(system).toContain(
      '[아는 것] - 부두: 문이 닫혔다.\n[기억] (지금은 11월 30일. 지난 대화에서 기억하는 것. 오래된 순)\n- 출발 (오래전 대화에서)\n- 항해 (4일 전 대화에서)\n- 계약 (어제 대화에서)\n- 귀환 (오늘 대화에서)\n[지금 상황]',
    );
    expect(system).toContain(
      '- [기억]은 지난 일이다. 지금 일어나는 것처럼 말하지 않고, 필요할 때만 자연스럽게 꺼낸다\n- 이미 나온 사실이나 같은 표현을 되풀이하지 않는다.',
    );
    expect(result.memoryIds).toEqual([]);
    expect(buildPrompt(structuredClone(populated))).toEqual(result);
    expect(
      buildPrompt({ ...populated, memory: { now, items: [] } }).messages[0].content,
    ).not.toContain('\n[기억]');
  });

  it('서울 자정을 넘으면 기억은 어제가 되고 기억 날짜에서 가장 가까운 해를 추정한다', () => {
    const now = new Date('2026-12-31T15:00:00Z');
    const event: MemoryCandidate = {
      id: 'event',
      source: 'event',
      created_at: '2026-12-31T14:59:59Z',
      content: '12월 30일, 12월 31일, 1월 1일, 1월 2일, 1월 3일, 1월 4일에 약속했다.',
      importance: 3,
      about: [],
    };
    const oldEvent = {
      ...event,
      id: 'old-event',
      created_at: '2026-01-01T00:00:00Z',
      content: '1월 1일에 만났다.',
    };
    const result = buildPrompt({ ...input, memory: { now, items: [event, oldEvent] } });
    expect(result.messages[0].content).toContain(
      '[기억] (지금은 1월 1일. 지난 대화에서 기억하는 것. 오래된 순)',
    );
    expect(result.messages[0].content).toContain('- 1월 1일에 만났다. (오래전 대화에서)');
    expect(result.messages[0].content).toContain(
      '- 그제(12월 30일), 어제(12월 31일), 오늘(1월 1일), 내일(1월 2일), 모레(1월 3일), 1월 4일에 약속했다. (어제 대화에서)',
    );
  });

  it('빈 선택 항목은 생략하고 함께 있는 사람의 관계를 설명한다', () => {
    const system = buildPrompt(input).messages[0].content;
    expect(system).not.toContain('[관심사]');
    expect(system).not.toContain('[말투 예시]');
    expect(system).not.toContain('[아는 것] -');
    expect(system).toContain(
      '[함께 있는 사람] (— 뒤는 해진의 속마음이다. 그대로 입 밖에 내지 않는다)\n모라 — 처음 보는 사람\n손님 — 처음 보는 사람',
    );
    expect(system).not.toContain('떠난 사람');

    const speaker = structuredClone(input.speaker);
    Object.assign(speaker.persona.version.profile, {
      interests: ['별자리', '항해'],
      exampleLines: ['어디 가?', '이리 와.'],
      relationships: [{ slug: 'mora', description: '옛 친구' }],
    });
    const populated = buildPrompt({ ...input, speaker, knowledge: [known] }).messages[0].content;
    expect(populated).toContain(
      '[관심사] 별자리, 항해\n[말투 예시] (말투만 참고한다. 그대로 따라 하지 않는다)\n- 어디 가?\n- 이리 와.',
    );
    expect(populated).toContain('[아는 것] - 부두: 문이 닫혔다.');
    expect(populated).toContain('그대로 입 밖에 내지 않는다)\n모라 — 옛 친구');
    expect(populated).toContain('[지금 상황] 등대 아래에 있다.');
  });

  it('시작과 이어 말하기를 넣고 연속 사용자 메시지를 합친다', () => {
    const result = buildPrompt(input);
    expect(result.prompt_format).toBe('v10');
    expect(result.messages.slice(1)).toEqual([
      {
        role: 'user',
        content: '(장면이 시작된다. 먼저 해진의 차례다. [지금 상황]에 맞게 말을 꺼낸다)',
      },
      { role: 'assistant', content: ' 먼저 왔어. ' },
      { role: 'user', content: '모라: 안녕.\n떠난 사람: 갈게.\n손님: 출발할까?' },
      { role: 'assistant', content: '*끄덕인다*' },
      {
        role: 'user',
        content:
          '(이어서 말한다. 1~2문장으로 짧게. 앞에서 한 말을 되풀이하지 말고 대화를 한 걸음 진전시킨다. 자리에 없는 사람을 새로 끌어들이지 않는다)',
      },
    ]);
    expect(result.historyMessageIds).toEqual([1n, 2n, 3n, 4n, 5n]);
  });

  it('직전 발화가 다른 NPC면 진전 지시를 붙이고, 사용자면 붙이지 않는다', () => {
    const [first, second, third, fourth] = input.history;
    if (!first || !second || !third || !fourth) throw new Error('테스트 발화가 없습니다.');
    const afterNpc = buildPrompt({ ...input, history: [first, second] }).messages.at(-1);
    expect(afterNpc?.content).toBe(
      '모라: 안녕.\n(이어서 말한다. 1~2문장으로 짧게. 앞에서 한 말을 되풀이하지 말고 대화를 한 걸음 진전시킨다. 자리에 없는 사람을 새로 끌어들이지 않는다)',
    );
    const afterUser = buildPrompt({
      ...input,
      history: [first, second, third, fourth],
    }).messages.at(-1);
    expect(afterUser?.content).toBe('모라: 안녕.\n떠난 사람: 갈게.\n손님: 출발할까?');
  });

  it('사실 짚기 문구는 다른 사람의 말 뒤에만 붙이고 v10f로 표시한다 (D-018-C)', () => {
    const [first, second, third, fourth] = input.history;
    if (!first || !second || !third || !fourth) throw new Error('테스트 발화가 없습니다.');
    const factCue = '(속으로 떠올린다: 관문은 닫혔다.)';
    const afterUser = buildPrompt({ ...input, factCue, history: [first, second, third, fourth] });
    expect(afterUser.prompt_format).toBe('v10f');
    expect(afterUser.messages.at(-1)?.content).toBe(
      `모라: 안녕.\n떠난 사람: 갈게.\n손님: 출발할까?\n${factCue}`,
    );
    const afterSelf = buildPrompt({ ...input, factCue }).messages.at(-1);
    expect(afterSelf?.content).not.toContain(factCue);
  });

  it('자리에 없는 아는 사람을 [아는 사람]으로 넣는다', () => {
    const system = buildPrompt({
      ...input,
      acquaintances: [{ name: '유리', description: '옛 동료' }],
    }).messages[0].content;
    expect(system).toContain(
      '[아는 사람] (지금 자리에 없다. — 뒤는 해진의 속마음이다)\n유리 — 옛 동료\n[규칙]',
    );
    expect(buildPrompt(input).messages[0].content).not.toContain('[아는 사람]');
  });

  it('빈 히스토리에는 시작 메시지 하나를 넣는다', () => {
    const result = buildPrompt({ ...input, history: [] });
    expect(result.messages.slice(1)).toEqual([
      {
        role: 'user',
        content: '(장면이 시작된다. 먼저 해진의 차례다. [지금 상황]에 맞게 말을 꺼낸다)',
      },
    ]);
    expect(result.historyMessageIds).toEqual([]);
  });

  it('재참여한 인물의 이전 발화도 assistant로 변환한다', () => {
    const former = { ...input.speaker, left_at: '2026-11-30T12:00:00Z' };
    const speaker = { ...input.speaker, id: 'rejoined' };
    const result = buildPrompt({
      ...input,
      speaker,
      participants: [...input.participants.filter(({ id }) => id !== former.id), former, speaker],
      history: input.history.slice(0, 1),
    });
    expect(result.messages[2]).toEqual({ role: 'assistant', content: ' 먼저 왔어. ' });
    expect(result.historyMessageIds).toEqual([1n]);
  });

  it('최신 발화부터 두 한도를 적용하고 입력은 그대로 유지한다', () => {
    const history = Object.freeze(input.history.toReversed());
    const exact = '손님: 출발할까?'.length + '*끄덕인다*'.length;
    const limited = {
      ...input,
      history,
      limits: { historyCharBudget: exact, historyMaxMessages: 30 },
    };
    expect(buildPrompt(limited).historyMessageIds).toEqual([4n, 5n]);
    expect(
      buildPrompt({ ...limited, limits: { historyCharBudget: exact, historyMaxMessages: 1 } })
        .historyMessageIds,
    ).toEqual([5n]);
    expect(
      buildPrompt({ ...limited, limits: { historyCharBudget: 1, historyMaxMessages: 30 } })
        .historyMessageIds,
    ).toEqual([]);
    expect(buildPrompt(limited)).toEqual(buildPrompt({ ...limited, history: input.history }));
    expect(history.map(({ id }: Message) => id)).toEqual([5n, 4n, 3n, 2n, 1n]);
  });

  it('연속 사용자 발화 사이의 줄바꿈을 글자 수 한도에 포함한다', () => {
    const history = input.history.slice(1, 4);
    const length = '떠난 사람: 갈게.\n손님: 출발할까?'.length;
    const limited = {
      ...input,
      history,
      limits: { historyCharBudget: length, historyMaxMessages: 30 },
    };
    expect(buildPrompt(limited).historyMessageIds).toEqual([3n, 4n]);
    expect(
      buildPrompt({ ...limited, limits: { ...limited.limits, historyCharBudget: length - 1 } })
        .historyMessageIds,
    ).toEqual([4n]);
  });
});
