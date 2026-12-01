import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { loadNpcConfig } from '../config.js';
import type { NewMemory } from '../memory/types.js';
import type { ChatResponse, LLMProvider } from '../llm/types.js';
import { MemoryStore } from '../store/memory.js';
import { buildPrompt } from './prompt.js';
import { DialogueError, RoomService } from './room-service.js';
import { chooseSpeaker } from './speaker.js';

const now = () => new Date('2026-11-30T12:00:00Z');
const config = loadNpcConfig({
  NPC_STORE: 'memory',
  DIALOGUE_HISTORY_MESSAGES: '1',
  DIALOGUE_FACT_CHECK: 'false',
});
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
const memory: NewMemory = {
  kind: 'episode',
  content: '지도 약속',
  importance: 5,
  about: ['손님'],
  first_message_id: 1n,
  last_message_id: 1n,
  embedding: null,
  embedding_model: null,
  model: 'summary-model',
  prompt_format: 'm1',
};

function reply(content: string, changes: Partial<ChatResponse> = {}): ChatResponse {
  return {
    content,
    model: 'resolved-model',
    options: { model: 'requested-model', temperature: 0.5, maxTokens: 300 },
    finishReason: 'stop',
    usage: { promptTokens: 35, completionTokens: 7 },
    latencyMs: 10.7,
    ...changes,
  };
}

async function setup() {
  const store = new MemoryStore(now);
  const chat = vi.fn<LLMProvider['chat']>();
  const provider: LLMProvider = { name: 'fake-model', chat, listModels: async () => [] };
  const service = new RoomService(store, provider, config, now);
  const version = await store.savePersonaVersion('hejin', profile);
  const room = await store.createRoom('항구', '등대 아래');
  const npc = await store.addParticipant(room.id, {
    persona_id: version.persona_id,
    user_name: null,
  });
  const user = await store.addParticipant(room.id, { persona_id: null, user_name: '손님' });
  return { store, chat, provider, service, version, room, npc, user };
}

describe('RoomService', () => {
  it('실제 프롬프트 히스토리와 겹치지 않는 기억만 넣고 기억 행 ID를 저장한다', async () => {
    const { store, chat, service, version, room, user } = await setup();
    const earlier = await store.addMessage({
      room_id: room.id,
      participant_id: user.id,
      content: '지도 약속',
    });
    const latest = await store.addMessage({
      room_id: room.id,
      participant_id: user.id,
      content: '지도 약속',
    });
    const [kept, , archived] = await store.saveMemories({
      roomId: room.id,
      personaId: version.persona_id,
      expectedLastMessageId: null,
      newLastMessageId: latest.id,
      memories: [
        { ...memory, first_message_id: earlier.id, last_message_id: earlier.id },
        {
          ...memory,
          content: '지도 약속 겹침',
          first_message_id: latest.id,
          last_message_id: latest.id,
        },
        { ...memory, content: '지도 약속 보관됨' },
      ],
    });
    if (!kept || !archived) throw new Error('테스트 기억이 없습니다.');
    await store.archiveMemory(archived.id);
    await store.addKnowledgeItem({
      title: '지도 약속',
      content: '지난 행사',
      kind: 'event',
      visibility: 'public',
      ends_at: now().toISOString(),
    });
    chat.mockResolvedValue(reply('지도를 준비했어.'));
    const result = await service.runTurn(room.id);
    expect(result.generation.history_message_ids).toEqual([latest.id]);
    expect(result.generation.memory_ids).toEqual([kept.id]);
    expect(result.memoryCount).toBe(2);
    expect(result.snapshot.content).toContain(
      '[기억] (지금은 11월 30일. 지난 대화에서 기억하는 것. 오래된 순)',
    );
    expect(result.snapshot.content).toContain('- 지도 약속: 지난 행사 (오늘 대화에서)');
    expect(result.snapshot.content).toContain('- 지도 약속 (오늘 대화에서)\n');
    expect(result.snapshot.content).not.toContain('지도 약속 겹침');
    expect(result.snapshot.content).not.toContain('지도 약속 보관됨');
    expect((await store.getGeneration(result.message.id))?.memory_ids).toEqual([kept.id]);
  });

  it('턴을 먼저 저장한 뒤 기준에 도달한 기억을 요약한다', async () => {
    const { store, chat, service, version, room, user } = await setup();
    const onMemorySummary = vi.fn();
    for (let i = 0; i < 11; i++) {
      await store.addMessage({ room_id: room.id, participant_id: user.id, content: '지도 약속' });
    }
    chat
      .mockResolvedValueOnce(reply('지도를 가져올게.'))
      .mockImplementationOnce(async (request) => {
        expect(onMemorySummary).toHaveBeenCalledTimes(1);
        const latest = (await store.listMessages(room.id)).at(-1);
        expect(await store.getGeneration(latest?.id ?? 0n)).toMatchObject({ prompt_format: 'v10' });
        expect(request.messages[1]?.content).toContain('해진: 지도를 가져올게.');
        return reply('손님 | 해진은 지도를 가져오기로 했다.');
      });
    const result = await service.runTurn(room.id, { onMemorySummary });
    expect(chat).toHaveBeenCalledTimes(2);
    expect(await store.getMemoryProgress(room.id, version.persona_id)).toMatchObject({
      last_message_id: result.message.id,
    });

    const nextRoom = await store.createRoom('등대', '지도를 가져오기로 했다');
    await store.addParticipant(nextRoom.id, { persona_id: version.persona_id, user_name: null });
    chat.mockResolvedValueOnce(reply('약속한 지도야.'));
    onMemorySummary.mockClear();
    const next = await service.runTurn(nextRoom.id, { onMemorySummary });
    expect(onMemorySummary).not.toHaveBeenCalled();
    const earlier = (await store.listMemories(version.persona_id))[0];
    expect(next.generation.memory_ids).toEqual([earlier?.id]);
    expect(next.snapshot.content).toContain('- 해진은 지도를 가져오기로 했다. (오늘 대화에서)');
  });

  it('요약에 실패해도 저장한 턴을 반환하고 다음 턴에 다시 요약한다', async () => {
    const { store, chat, service, version, room, user } = await setup();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      for (let i = 0; i < 11; i++) {
        await store.addMessage({ room_id: room.id, participant_id: user.id, content: '지도 약속' });
      }
      chat
        .mockResolvedValueOnce(reply('지도를 가져올게.'))
        .mockRejectedValueOnce(new Error('요약 실패'));
      const first = await service.runTurn(room.id);
      expect(await store.getGeneration(first.message.id)).toEqual(first.generation);
      expect(await store.getMemoryProgress(room.id, version.persona_id)).toBeUndefined();
      expect(warn).toHaveBeenCalledWith('발화는 저장했지만 기억 요약에 실패했습니다:', '요약 실패');

      chat.mockResolvedValueOnce(reply('내일 올게.')).mockResolvedValueOnce(reply('없음'));
      const second = await service.runTurn(room.id);
      expect(await store.getMemoryProgress(room.id, version.persona_id)).toMatchObject({
        last_message_id: second.message.id,
      });
    } finally {
      warn.mockRestore();
    }
  });

  it('기억 옵션이 꺼지면 검색과 요약 없이 v6 턴을 저장한다', async () => {
    const { store, chat, provider, room, user } = await setup();
    const disabled = new RoomService(
      store,
      provider,
      loadNpcConfig({ MEMORY_ENABLED: 'false', DIALOGUE_FACT_CHECK: 'false' }),
      now,
    );
    const readMemories = vi.spyOn(store, 'listMemories');
    const readProgress = vi.spyOn(store, 'getMemoryProgress');
    for (let i = 0; i < 11; i++) {
      await store.addMessage({ room_id: room.id, participant_id: user.id, content: '지도 약속' });
    }
    chat.mockResolvedValue(reply('지도를 가져올게.'));
    const result = await disabled.runTurn(room.id);
    expect(result.generation).toMatchObject({ prompt_format: 'v10', memory_ids: [] });
    expect(result.snapshot.content).not.toContain('\n[기억]');
    expect(chat).toHaveBeenCalledTimes(1);
    expect(readMemories).not.toHaveBeenCalled();
    expect(readProgress).not.toHaveBeenCalled();
  });

  it('발화, 생성 로그, SHA-256 스냅샷과 복수 평가를 저장한다', async () => {
    const { store, chat, service, version, room, user, npc } = await setup();
    await store.addMessage({ room_id: room.id, participant_id: user.id, content: '잘 들려?' });
    const last = await store.addMessage({
      room_id: room.id,
      participant_id: user.id,
      content: '안녕, 지도 선생.',
    });
    const raw = '지도 선생: *끄덕인다* 잘 들려.\n손님: 좋네.';
    chat.mockResolvedValueOnce(reply(raw)).mockResolvedValueOnce(reply('이어서 말할게.'));

    const first = await service.runTurn(room.id, {
      model: 'requested-model',
      rating: { verdict: 'good', reason: '상황에 맞는다.' },
    });
    const second = await service.runTurn(room.id, { speaker: 'hejin' });
    const laterRating = await service.rateMessage({ message_id: first.message.id, verdict: 'bad' });

    expect(first.message).toMatchObject({ content: '*끄덕인다* 잘 들려.', participant_id: npc.id });
    expect(first.generation).toMatchObject({
      message_id: first.message.id,
      persona_version_id: version.id,
      prompt_snapshot_id: first.snapshot.id,
      history_message_ids: [last.id],
      prompt_format: 'v10',
      provider: 'fake-model',
      model: 'resolved-model',
      options: { model: 'requested-model', temperature: 0.5, maxTokens: 300 },
      finish_reason: 'stop',
      usage: { promptTokens: 35, completionTokens: 7 },
      latency_ms: 11,
      raw_content: raw,
    });
    expect(first.snapshot.sha256).toBe(
      createHash('sha256').update(first.snapshot.content).digest('hex'),
    );
    expect(second.snapshot).toEqual(first.snapshot);
    expect(second.generation).toMatchObject({
      raw_content: null,
      history_message_ids: [first.message.id],
    });
    expect(second.rating).toBeNull();
    expect(first.rating).toMatchObject({
      message_id: first.message.id,
      verdict: 'good',
      reason: '상황에 맞는다.',
    });
    expect(await store.getGeneration(first.message.id)).toEqual(first.generation);
    expect(await store.getPromptSnapshot(first.generation.prompt_snapshot_id)).toEqual(
      first.snapshot,
    );
    expect(await store.listRatings(first.message.id)).toEqual([first.rating, laterRating]);
    expect((await store.listMessages(room.id)).slice(-2)).toEqual([first.message, second.message]);
    expect(chat).toHaveBeenNthCalledWith(1, {
      model: 'requested-model',
      temperature: 0.5,
      maxTokens: 300,
      messages: [
        { role: 'system', content: first.snapshot.content },
        { role: 'user', content: '손님: 안녕, 지도 선생.' },
      ],
    });

    const participants = await store.listParticipants(room.id);
    const speaker = chooseSpeaker(participants, [], npc.id);
    if (!speaker) throw new Error('테스트 NPC가 없습니다.');
    const history = (await store.listMessages(room.id)).filter((message) =>
      second.generation.history_message_ids.includes(message.id),
    );
    const rebuilt = buildPrompt({
      speaker,
      participants,
      history,
      room,
      knowledge: [],
      limits: config,
    });
    rebuilt.messages[0] = { role: 'system', content: second.snapshot.content };
    expect(chat.mock.calls[1]?.[0].messages).toEqual(rebuilt.messages);
  });

  it('자리에 없는 관계 인물만 현재 이름으로 [아는 사람]에 넣는다', async () => {
    const { store, chat, service, room } = await setup();
    await store.savePersonaVersion('hejin', {
      ...profile,
      relationships: [
        { slug: 'yuri', description: '옛 동료' },
        { slug: 'mora', description: '같이 있는 친구' },
        { slug: 'ghost', description: '없는 사람' },
      ],
    });
    await store.savePersonaVersion('yuri', { ...profile, name: '유리' });
    const mora = await store.savePersonaVersion('mora', { ...profile, name: '모라' });
    await store.addParticipant(room.id, { persona_id: mora.persona_id, user_name: null });
    chat.mockResolvedValue(reply('그래.'));
    const turn = await service.runTurn(room.id, { speaker: 'hejin' });
    expect(turn.snapshot.content).toContain(
      '[아는 사람] (지금 자리에 없다. — 뒤는 해진의 속마음이다)\n유리 — 옛 동료\n[규칙]',
    );
    expect(turn.snapshot.content).not.toContain('없는 사람');
    expect(turn.snapshot.content).toContain('모라 — 같이 있는 친구');
  });

  it('현재 인물 버전과 생성 시각에 맞는 지식만 스냅샷에 사용한다', async () => {
    const { store, chat, service, version, room } = await setup();
    const secret = {
      title: '봉인',
      content: '숨긴 지도',
      kind: 'event',
      visibility: 'private',
    } as const;
    await store.addKnowledgeItem({ ...secret, scope: ['hejin'], starts_at: now().toISOString() });
    await store.addKnowledgeItem({ ...secret, title: '다른 인물의 비밀', scope: ['mora'] });
    await store.addKnowledgeItem({
      ...secret,
      title: '지난 소문',
      scope: ['hejin'],
      ends_at: now().toISOString(),
    });
    chat.mockResolvedValue(reply('지도를 찾았어.'));
    const first = await service.runTurn(room.id);
    const next = await store.savePersonaVersion('hejin', { ...profile, name: '해린' });
    const second = await service.runTurn(room.id);

    expect(first.snapshot.content).toContain('[아는 것] - 봉인 (나만 아는 비밀): 숨긴 지도');
    expect(first.snapshot.content).not.toContain('다른 인물의 비밀');
    expect(first.snapshot.content).not.toContain('지난 소문');
    expect(first.generation.persona_version_id).toBe(version.id);
    expect(second.generation.persona_version_id).toBe(next.id);
    expect(second.snapshot.id).not.toBe(first.snapshot.id);
    expect((await store.getPersonaVersion(first.generation.persona_version_id))?.profile.name).toBe(
      '해진',
    );
  });

  it('다듬은 결과가 비면 한 번 재생성하고 실제 저장한 응답의 로그만 남긴다', async () => {
    const { store, chat, service, room } = await setup();
    chat
      .mockResolvedValueOnce(reply('해진:\n손님: 여보세요?'))
      .mockResolvedValueOnce(reply('해진: 다시 왔어.', { finishReason: 'length', latencyMs: 4.2 }));
    const result = await service.runTurn(room.id);
    expect(chat).toHaveBeenCalledTimes(2);
    expect(chat.mock.calls[1]).toEqual(chat.mock.calls[0]);
    expect(await store.listMessages(room.id)).toEqual([result.message]);
    expect(result.message.content).toBe('다시 왔어.');
    expect(result.generation).toMatchObject({
      raw_content: '해진: 다시 왔어.',
      finish_reason: 'length',
      latency_ms: 4,
    });
  });

  it('두 번 모두 비면 empty_response 오류를 내고 발화를 남기지 않는다', async () => {
    const { store, chat, service, room } = await setup();
    chat.mockResolvedValue(reply('  '));
    const turn = service.runTurn(room.id);
    await expect(turn).rejects.toThrow(DialogueError);
    await expect(turn).rejects.toMatchObject({ kind: 'empty_response' });
    expect(chat).toHaveBeenCalledTimes(2);
    expect(await store.listMessages(room.id)).toEqual([]);
    expect(await store.getGeneration(1n)).toBeUndefined();
    expect(await store.listRatings(1n)).toEqual([]);
  });

  it('공급자 오류는 재생성 없이 전파한다', async () => {
    const { store, chat, service, room } = await setup();
    const error = new Error('가짜 공급자 연결 실패');
    chat.mockRejectedValue(error);
    await expect(service.runTurn(room.id)).rejects.toBe(error);
    expect(chat).toHaveBeenCalledTimes(1);
    expect(await store.listMessages(room.id)).toEqual([]);
  });

  it('생성 도중 새 발화가 들어오면 이전 히스토리로 만든 턴을 저장하지 않는다', async () => {
    const { store, chat, service, room, user } = await setup();
    chat.mockImplementationOnce(async () => {
      await store.addMessage({ room_id: room.id, participant_id: user.id, content: '잠깐!' });
      return reply('안녕.');
    });
    await expect(service.runTurn(room.id)).rejects.toThrow('생성 중 새 발화');
    expect((await store.listMessages(room.id)).map(({ content }) => content)).toEqual(['잠깐!']);
    expect(await store.getGeneration(2n)).toBeUndefined();
  });

  it('사실 짚기: 겹치는 지식은 호출 없이, 없으면 확인 호출 결과로 문구를 붙인다 (D-018-C)', async () => {
    const { store, chat, provider, room, user } = await setup();
    const service = new RoomService(
      store,
      provider,
      loadNpcConfig({ NPC_STORE: 'memory', MEMORY_ENABLED: 'false' }),
      now,
    );
    await store.addKnowledgeItem({
      title: '동쪽 잔교 보수',
      content: '새벽 물품은 서쪽 잔교에서 받는다.',
      kind: 'fact',
      visibility: 'public',
      scope: [],
    });
    await store.addMessage({
      room_id: room.id,
      participant_id: user.id,
      content: '동쪽 잔교에서 받으면 되죠?',
    });
    chat.mockResolvedValueOnce(reply('서쪽입니다.'));
    const first = await service.runTurn(room.id);
    expect(chat).toHaveBeenCalledTimes(1);
    expect(first.generation.prompt_format).toBe('v10f');
    expect(chat.mock.calls[0]?.[0].messages.at(-1)?.content).toContain(
      '(속으로 떠올린다: 새벽 물품은 서쪽 잔교에서 받는다. 상대의 말이 이와 다르면',
    );

    await store.addMessage({
      room_id: room.id,
      participant_id: user.id,
      content: '용 잡는 법 알아요?',
    });
    chat.mockResolvedValueOnce(reply('모름')).mockResolvedValueOnce(reply('모르겠소.'));
    const second = await service.runTurn(room.id);
    expect(chat).toHaveBeenCalledTimes(3);
    expect(chat.mock.calls[1]?.[0]).toMatchObject({ temperature: 0, maxTokens: 100 });
    expect(chat.mock.calls[2]?.[0].messages.at(-1)?.content).toContain('(속으로 확인한다:');
    expect(second.message.content).toBe('모르겠소.');
  });
});
