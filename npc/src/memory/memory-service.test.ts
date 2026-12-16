import { describe, expect, it, vi } from 'vitest';
import { loadNpcConfig } from '../config.js';
import { chooseSpeaker } from '../dialogue/speaker.js';
import type { EmbeddingProvider } from '../llm/embedding.js';
import type { ChatResponse, LLMProvider } from '../llm/types.js';
import { MemoryStore } from '../store/memory.js';
import { MemoryService } from './memory-service.js';
import { isSmallTalkOnly, parseSummary } from './summarize.js';

const profile = {
  name: '해진',
  aliases: ['지도 선생'],
  summary: '지도 제작자',
  region: '항구',
  affiliations: [],
  personality: '조용하다',
  speechStyle: '짧게 답한다',
  background: '산에서 자랐다',
};
const summary: ChatResponse = {
  content: '지도 선생, 손님 | 해진은 내일 손님에게 지도를 주겠다고 약속했다.',
  model: 'summary-chat',
  options: { model: 'summary-chat' },
  finishReason: 'stop',
  latencyMs: 4,
};

async function setup() {
  let time = Date.parse('2026-11-30T12:00:00Z');
  const now = () => new Date(time);
  const tick = () => {
    time += 1000;
  };
  const store = new MemoryStore(now);
  const chat = vi.fn<LLMProvider['chat']>().mockResolvedValue(summary);
  const provider: LLMProvider = { name: 'fake', chat, listModels: async () => [] };
  const embed = vi
    .fn<EmbeddingProvider['embed']>()
    .mockImplementation(async (texts) => texts.map(() => [1, 0]));
  const config = loadNpcConfig({}).memory;
  const service = new MemoryService(store, provider, config, { embed });
  const room = await store.createRoom('항구', '등대 아래');
  const { persona_id: personaId } = await store.savePersonaVersion('hejin', profile);
  const user = await store.addParticipant(room.id, { persona_id: null, user_name: '손님' });
  const join = () => store.addParticipant(room.id, { persona_id: personaId, user_name: null });
  const add = async (count: number, content = '지도 약속') => {
    const messages = [];
    for (let i = 0; i < count; i++) {
      tick();
      messages.push(await store.addMessage({ room_id: room.id, participant_id: user.id, content }));
    }
    return messages;
  };
  return { now, tick, store, chat, provider, embed, service, room, personaId, join, add };
}

describe('인사·맞장구 판정', () => {
  const greetings = ['안녕하세요.', '안녕하세요.', '그럼 이만 가볼게요.', '네. 안녕히 가세요.'].map(
    (content) => ({ content }),
  );

  it('평가의 인사 장면 네 발화를 인사로 판정한다', () => {
    expect(isSmallTalkOnly(greetings)).toBe(true);
  });

  it('인사 사이에 약속이 섞이면 인사로 판정하지 않는다', () => {
    expect(
      isSmallTalkOnly([
        ...greetings.slice(0, 2),
        { content: '일곱 시에 갈게요' },
        ...greetings.slice(2),
      ]),
    ).toBe(false);
  });

  it('문장부호와 기호뿐인 발화를 인사로 판정한다', () => {
    expect(isSmallTalkOnly([{ content: ' .,!?~…· 🎉 + ' }])).toBe(true);
  });

  it('빈 묶음을 인사로 판정한다', () => {
    expect(isSmallTalkOnly([])).toBe(true);
  });
});

describe('기억 요약', () => {
  it('유효한 줄만 받고 참여자 이름·별칭을 맞춘 뒤 최대 줄 수를 적용한다', async () => {
    const { store, room, join } = await setup();
    await join();
    const participants = await store.listParticipants(room.id);
    expect(
      parseSummary(
        [
          '구분 기호 없는 줄',
          '- 1. 지도 선생, 손님, 해진, 모르는 사람 | 약속했다.',
          '* 2) 3 | | 소식을 들었다.',
          '3 | 손님 | 최대 줄 수 초과',
        ].join('\r\n'),
        participants,
        2,
        new Date('2026-11-30T12:00:00Z'),
      ),
    ).toEqual({
      items: [
        { about: ['hejin', '손님'], content: '약속했다.' },
        { about: [], content: '소식을 들었다.' },
      ],
      malformed: false,
    });
    expect(parseSummary('4 | 손님 | 오류', participants, 5, new Date('2026-11-30'))).toEqual({
      items: [{ about: ['손님'], content: '오류' }],
      malformed: false,
    });
    expect(parseSummary('구분 | 손님 | 내용', participants, 5, new Date('2026-11-30'))).toEqual({
      items: [{ about: ['손님'], content: '내용' }],
      malformed: false,
    });
    expect(parseSummary('손님 |    \n잘못된 줄', participants, 5, new Date('2026-11-30'))).toEqual({
      items: [],
      malformed: true,
    });
  });

  it.each(['  없음\n', ' 없음. ', '. 없음... ', '요약 결과\n없음.\n', '- 없음.'])(
    '없음 응답을 인정한다 (%j)',
    (raw) => {
      expect(parseSummary(raw, [], 5, new Date('2026-11-30'))).toEqual({
        items: [],
        malformed: false,
      });
    },
  );

  it('서울의 마지막 발화 날짜로 상대 날짜를 보정한다', () => {
    const raw =
      '| 그저께, 그제, 어제, 오늘, 내일, 모레, 글피. 내일은, 오늘의, 모레까지 바꾸고 오늘날과 다음 주, 내일모레는 그대로.';
    const { items } = parseSummary(raw, [], 5, new Date('2026-12-30T15:00:00Z'));
    expect(items[0]?.content).toBe(
      '12월 29일, 12월 29일, 12월 30일, 12월 31일, 1월 1일, 1월 2일, 1월 3일. 1월 1일은, 12월 31일의, 1월 2일까지 바꾸고 오늘날과 다음 주, 내일모레는 그대로.',
    );
    expect(parseSummary('| 내일', [], 5, new Date('2026-11-30T14:59:59Z')).items[0]?.content).toBe(
      '12월 1일',
    );
  });

  it('참여한 발화 12개마다 설정과 상황을 요약하고 인물별 진행을 기록한다', async () => {
    const { store, room, personaId, join, add, tick, chat, embed, service } = await setup();
    await add(2, '참여하기 전에 한 말');
    tick();
    await join();
    const other = await store.savePersonaVersion('mora', { ...profile, name: '모라' });
    await store.addParticipant(room.id, { persona_id: other.persona_id, user_name: null });
    const first = (await add(11))[0];
    await service.afterTurn(room.id);
    expect(chat).not.toHaveBeenCalled();
    const [last] = await add(1);
    await service.afterTurn(room.id, { model: 'requested-model' });
    expect(chat).toHaveBeenCalledTimes(2);
    expect(chat.mock.calls[0]?.[0]).toMatchObject({ model: 'requested-model', temperature: 0.2 });
    const prompt = chat.mock.calls[0]?.[0].messages.map(({ content }) => content).join('\n');
    expect(prompt).toContain('[해진] 지도 제작자 / 성격: 조용하다\n[상황] 등대 아래\n[대화]');
    expect(prompt).not.toContain('[대화 날짜]');
    expect(prompt).toContain(
      '오늘·내일·모레·어제 같은 말은 대화에 나온 그대로 쓴다. 날짜로 바꾸지 않는다',
    );
    expect(prompt).toContain(
      '[예시 출력]\n다온, 유라 | 다온은 내일 원고를 가져와 유라와 함께 읽기로 했다.',
    );
    expect(prompt).toContain('손님: 지도 약속');
    expect(prompt).toContain('꼭 기억할 일만, 보통 0~3줄');
    expect(prompt).toContain('관련 인물 | 내용');
    expect(prompt).toContain('[예시 출력]\n없음');
    expect(prompt).not.toMatch(/최대|중요도/);
    expect(prompt).not.toContain('참여하기 전에 한 말');
    expect(chat.mock.calls[1]?.[0].messages[0]?.content).toContain('"모라"의 기억');
    expect(embed).toHaveBeenCalledTimes(2);
    expect(embed).toHaveBeenCalledWith(['해진은 12월 1일 손님에게 지도를 주겠다고 약속했다.']);
    expect(await store.listMemories(personaId)).toMatchObject([
      {
        kind: 'episode',
        first_message_id: first?.id,
        last_message_id: last?.id,
        embedding: [1, 0],
        embedding_model: 'bge-m3',
        content: '해진은 12월 1일 손님에게 지도를 주겠다고 약속했다.',
        importance: 3,
        prompt_format: 'm3',
        model: 'summary-chat',
      },
    ]);
    expect(await store.getMemoryProgress(room.id, other.persona_id)).toMatchObject({
      last_message_id: last?.id,
    });
    await service.afterTurn(room.id);
    expect(chat).toHaveBeenCalledTimes(2);
    const [next] = await add(12);
    await service.afterTurn(room.id);
    expect(chat).toHaveBeenCalledTimes(4);
    expect((await store.listMemories(personaId))[1]?.first_message_id).toBe(next?.id);
  });

  it('인사뿐인 묶음은 요약과 임베딩 없이 진행 위치만 저장한다', async () => {
    const { store, room, personaId, join, add, chat, embed, service } = await setup();
    const npc = await join();
    await add(11, '안녕하세요.');
    const last = await store.addMessage({
      room_id: room.id,
      participant_id: npc.id,
      content: '네. 안녕히 가세요.',
    });
    const onSummary = vi.fn();
    const saveMemories = vi.spyOn(store, 'saveMemories');

    await service.afterTurn(room.id, {}, onSummary);
    await service.afterTurn(room.id, {}, onSummary);

    expect(chat).not.toHaveBeenCalled();
    expect(embed).not.toHaveBeenCalled();
    expect(onSummary).not.toHaveBeenCalled();
    expect(saveMemories).toHaveBeenCalledExactlyOnceWith({
      roomId: room.id,
      personaId,
      expectedLastMessageId: null,
      newLastMessageId: last.id,
      memories: [],
    });
    expect(await store.listMemories(personaId)).toEqual([]);
    expect(await store.getMemoryProgress(room.id, personaId)).toMatchObject({
      last_message_id: last.id,
    });
  });

  it('나간 NPC의 남은 발화만 flush하고 최소 개수를 적용한다', async () => {
    const { store, room, personaId, join, add, tick, chat, service } = await setup();
    const npc = await join();
    await add(3);
    await service.flush(room.id, personaId);
    expect(chat).not.toHaveBeenCalled();
    const [last] = await add(1);
    tick();
    await store.leaveParticipant(room.id, npc.id);
    await add(12, '나간 다음에 한 말');
    await service.afterTurn(room.id);
    expect(chat).not.toHaveBeenCalled();
    await service.flush(room.id, personaId);
    const prompt = chat.mock.calls[0]?.[0].messages[1]?.content;
    expect(prompt).not.toContain('나간 다음에 한 말');
    expect(await store.getMemoryProgress(room.id, personaId)).toMatchObject({
      last_message_id: last?.id,
    });
    await service.flush(room.id);
    expect(chat).toHaveBeenCalledTimes(1);
  });

  it('한 요약에 최대 24개를 넣고 flush는 남은 발화까지 진행한다', async () => {
    const { store, room, personaId, join, add, chat, service } = await setup();
    await join();
    const history = await add(49);
    await service.flush(room.id);
    const counts = chat.mock.calls.map(
      ([request]) => request.messages[1]?.content.match(/손님: 지도 약속/g)?.length,
    );
    expect(counts).toEqual([24, 24, 1]);
    expect(await store.getMemoryProgress(room.id, personaId)).toMatchObject({
      last_message_id: history.at(-1)?.id,
    });
  });

  it.each(['없음', '잘못된 결과'])('기억이 0개여도 진행을 기록한다 (%s)', async (content) => {
    const { store, room, personaId, join, add, chat, embed, service } = await setup();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await join();
      const history = await add(12);
      chat.mockResolvedValue({ ...summary, content });
      await service.afterTurn(room.id);
      await service.afterTurn(room.id);
      expect(await store.listMemories(personaId)).toEqual([]);
      expect(await store.getMemoryProgress(room.id, personaId)).toMatchObject({
        last_message_id: history.at(-1)?.id,
      });
      expect(chat).toHaveBeenCalledTimes(1);
      expect(embed).not.toHaveBeenCalled();
      if (content === '없음') expect(warn).not.toHaveBeenCalled();
      else expect(warn).toHaveBeenCalledWith('기억 요약 형식 오류:', content);
    } finally {
      warn.mockRestore();
    }
  });

  it('동시 요약 중 한 번만 저장하고 진행이 같거나 뒤로 가는 요청은 거부한다', async () => {
    const { store, room, personaId, join, add, chat, service } = await setup();
    await join();
    await add(12);
    await Promise.all([service.afterTurn(room.id), service.afterTurn(room.id)]);
    expect(chat).toHaveBeenCalledTimes(2);
    expect(await store.listMemories(personaId)).toHaveLength(1);
    const save = { roomId: room.id, personaId, newLastMessageId: 12n, memories: [] };
    await expect(
      store.saveMemories({ ...save, expectedLastMessageId: null }),
    ).rejects.toMatchObject({ code: 'PNC08' });
    await expect(store.saveMemories({ ...save, expectedLastMessageId: 12n })).rejects.toMatchObject(
      { code: 'PNC09' },
    );
    expect(await store.getMemoryProgress(room.id, personaId)).toMatchObject({
      last_message_id: 12n,
    });
  });

  it('임베딩 저장과 검색이 실패해도 진행하고 bigram으로 회상한다', async () => {
    const { store, room, personaId, join, add, chat, embed, service, now } = await setup();
    await join();
    chat.mockResolvedValue({ ...summary, content: '손님 | 지도 약속\n| 등대 방문' });
    embed.mockRejectedValueOnce(new Error('임베딩 저장 요청 실패'));
    await add(12);
    await service.afterTurn(room.id);
    expect(await store.listMemories(personaId)).toMatchObject([
      { embedding: null, embedding_model: null },
      { embedding: null, embedding_model: null },
    ]);
    await add(12);
    await service.afterTurn(room.id);
    const participants = await store.listParticipants(room.id);
    const speaker = chooseSpeaker(participants, []);
    if (!speaker) throw new Error('테스트 인물이 없습니다.');
    const history = await add(1);
    embed.mockRejectedValueOnce(new Error('임베딩 검색 요청 실패'));
    const found = await service.selectForTurn({
      speaker,
      participants,
      room,
      history,
      oldestHistoryId: history[0]?.id,
      items: [],
      now: now(),
    });
    expect(embed).toHaveBeenLastCalledWith(['지도 약속']);
    expect(found.map(({ content }) => content)).toEqual(['지도 약속', '지도 약속']);
  });
});
