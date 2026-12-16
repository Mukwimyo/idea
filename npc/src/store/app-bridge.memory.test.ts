import { describe, expect, it } from 'vitest';
import { MemoryStore } from './memory.js';
import type { GeneratedTurn } from './types.js';

const profile = {
  name: '미나',
  summary: '정비공',
  region: '에스타시온',
  affiliations: ['정비부'],
  personality: '수다스럽다',
  speechStyle: '빠르게 말한다',
  background: '술집에서 자랐다',
};

async function setup() {
  const store = new MemoryStore();
  const version = await store.savePersonaVersion('mina', profile);
  const room = await store.createRoom('정비고');
  const user = await store.addParticipant(
    room.id,
    { persona_id: null, user_name: '엘르' },
    { app_user_id: 'app-user', app_character_id: 'app-elle' },
  );
  const npc = await store.addParticipant(room.id, {
    persona_id: version.persona_id,
    user_name: null,
  });
  return { store, version, room, user, npc };
}

function turn(
  roomId: string,
  participantId: string,
  versionId: string,
  appMessageId: string,
): GeneratedTurn {
  return {
    message: {
      room_id: roomId,
      participant_id: participantId,
      content: '(공구를 내려놓으며) 왔어요?',
      app_message_id: appMessageId,
      app_sequence_no: 12n,
    },
    snapshot: { content: 'turn-v1 프롬프트', sha256: 'b'.repeat(64) },
    generation: {
      persona_version_id: versionId,
      history_message_ids: [],
      memory_ids: [],
      prompt_format: 'turn',
      provider: 'anthropic',
      model: 'claude-haiku-5-5',
      options: { model: 'claude-haiku-5-5' },
      finish_reason: 'stop',
      usage: null,
      latency_ms: 5,
      raw_content: null,
      prompt_version: 'turn-v1',
      scene_note: '측정표 이야기를 꺼낼 기회를 본다',
      planned_lines: 2,
    },
    expectedLastMessageId: null,
  };
}

describe('MemoryStore D-026', () => {
  it('세계관 그룹을 만들고 인물·지식·방에 붙이고 뗀다', async () => {
    const { store, version, room } = await setup();
    const world = await store.createWorld({ slug: 'idea', name: '이데아' });
    expect(world).toMatchObject({ description: '', wiki_source: null });
    await expect(store.createWorld({ slug: 'idea', name: '중복' })).rejects.toThrow('이미');
    await expect(store.createWorld({ slug: '이데아', name: 'x' })).rejects.toThrow('slug');

    expect(await store.updateWorld(world.id, { description: '정사' })).toMatchObject({
      name: '이데아',
      description: '정사',
    });
    expect((await store.setPersonaWorld(version.persona_id, world.id)).world_id).toBe(world.id);
    const item = await store.addKnowledgeItem({
      title: '정비부',
      content: '지하 3층',
      kind: 'fact',
      visibility: 'public',
      world_id: world.id,
    });
    expect(item.world_id).toBe(world.id);
    expect((await store.setKnowledgeWorld(item.id, null)).world_id).toBeNull();
    expect((await store.setRoomWorld(room.id, world.id)).world_id).toBe(world.id);
    await expect(store.setRoomWorld(room.id, 'missing')).rejects.toThrow('세계관을 찾을 수');
    expect(await store.listWorlds()).toHaveLength(1);
  });

  it('앱 방은 한 대화방에만 연결되고 앱 방 ID로 찾는다', async () => {
    const { store, room } = await setup();
    const other = await store.createRoom('부두');
    expect(room.app_room_id).toBeNull();
    expect(room.last_synced_sequence).toBe(0n);
    expect((await store.updateRoomSetting(room.id, '아포칼립스')).setting).toBe('아포칼립스');
    await store.linkAppRoom(room.id, 'app-room');
    await expect(store.linkAppRoom(other.id, 'app-room')).rejects.toThrow('이미 다른 대화방');
    expect((await store.getRoomByAppRoomId('app-room'))?.id).toBe(room.id);
    await store.linkAppRoom(room.id, null);
    expect(await store.getRoomByAppRoomId('app-room')).toBeUndefined();
  });

  it('동기화 위치는 기대값이 맞을 때만 앞으로 옮긴다', async () => {
    const { store, room } = await setup();
    expect((await store.advanceSyncedSequence(room.id, 0n, 10n)).last_synced_sequence).toBe(10n);
    await expect(store.advanceSyncedSequence(room.id, 0n, 12n)).rejects.toThrow('먼저 동기화');
    await expect(store.advanceSyncedSequence(room.id, 10n, 10n)).rejects.toThrow('앞으로만');
  });

  it('참여자 앱 연결과 상태값을 저장하고 잘못된 상태값을 거부한다', async () => {
    const { store, room, user, npc } = await setup();
    expect(user).toMatchObject({
      app_user_id: 'app-user',
      app_character_id: 'app-elle',
      scene_state: {},
    });
    const updated = await store.updateSceneState(room.id, npc.id, { mood: '초조함', fatigue: 4 });
    expect(updated.scene_state).toEqual({ mood: '초조함', fatigue: 4 });
    await expect(store.updateSceneState(room.id, npc.id, { fatigue: 9 })).rejects.toThrow(
      'fatigue',
    );
  });

  it('앱 메시지를 한 번만 복사하고 앱 메시지 ID로 찾는다', async () => {
    const { store, room, user } = await setup();
    const copied = await store.addMessage({
      room_id: room.id,
      participant_id: user.id,
      content: '미나, 있어?',
      app_message_id: 'app-1',
      app_sequence_no: 11n,
    });
    expect(copied).toMatchObject({ app_sequence_no: 11n, generation_id: null, line_index: null });
    expect(await store.getMessageByAppMessageId('app-1')).toEqual(copied);
    await expect(
      store.addMessage({
        room_id: room.id,
        participant_id: user.id,
        content: '다시',
        app_message_id: 'app-1',
      }),
    ).rejects.toThrow('이미 복사한');
  });

  it('차례의 첫 줄을 생성 기록과 함께 저장하고 이어지는 줄을 묶는다', async () => {
    const { store, room, npc, version } = await setup();
    const saved = await store.saveGeneratedTurn(turn(room.id, npc.id, version.id, 'app-2'));
    expect(saved.generation).toMatchObject({
      prompt_version: 'turn-v1',
      scene_note: '측정표 이야기를 꺼낼 기회를 본다',
      planned_lines: 2,
    });
    expect(saved.message).toMatchObject({ generation_id: saved.generation.id, line_index: 0 });
    const second = await store.addMessage({
      room_id: room.id,
      participant_id: npc.id,
      content: '마침 잘 왔네요.',
      generation_id: saved.generation.id,
      line_index: 1,
    });
    expect((await store.listGenerationLines(saved.generation.id)).map((line) => line.id)).toEqual([
      saved.message.id,
      second.id,
    ]);
    await expect(
      store.addMessage({ room_id: room.id, participant_id: npc.id, content: 'x', line_index: 2 }),
    ).rejects.toThrow('생성 기록이 있어야');
    await expect(
      store.addMessage({
        room_id: room.id,
        participant_id: npc.id,
        content: 'x',
        generation_id: 'missing',
      }),
    ).rejects.toThrow('생성 기록을 찾을 수');
  });

  it('평가에 평가자와 원인을 남기고 잘못된 원인을 거부한다', async () => {
    const { store, room, npc, version } = await setup();
    const saved = await store.saveGeneratedTurn(turn(room.id, npc.id, version.id, 'app-3'));
    const rating = await store.addRating({
      message_id: saved.message.id,
      verdict: 'bad',
      reason: '되묻기로 끝남',
      rater: '엘르',
      cause: 'habit',
    });
    expect(rating).toMatchObject({ rater: '엘르', cause: 'habit' });
    const plain = await store.addRating({ message_id: saved.message.id, verdict: 'good' });
    expect(plain).toMatchObject({ rater: '', cause: null, reason: '' });
    await expect(
      store.addRating({
        message_id: saved.message.id,
        verdict: 'bad',
        cause: 'mood' as never,
      }),
    ).rejects.toThrow('평가 원인');
  });

  it('인물과 앱 캐릭터를 하나씩 연결한다', async () => {
    const { store, version } = await setup();
    const other = await store.savePersonaVersion('baru', { ...profile, name: '바루' });
    const link = await store.linkAppCharacter(version.persona_id, 'app-mina');
    expect(link).toMatchObject({ persona_id: version.persona_id, app_character_id: 'app-mina' });
    await expect(store.linkAppCharacter(other.persona_id, 'app-mina')).rejects.toThrow('다른 인물');
    await store.linkAppCharacter(version.persona_id, 'app-mina-2');
    expect(await store.listAppCharacters()).toEqual([
      expect.objectContaining({ app_character_id: 'app-mina-2', created_at: link.created_at }),
    ]);
  });

  it('지시를 저장하고 기본으로는 해결되지 않은 것만 보여 준다', async () => {
    const { store, room, version } = await setup();
    const first = await store.addDirective({
      room_id: room.id,
      persona_id: version.persona_id,
      author: '엘르',
      content: '아버지 이야기를 먼저 꺼내지 마',
    });
    const second = await store.addDirective({
      room_id: room.id,
      author: '친구',
      content: '곧 정전이 난다',
    });
    expect(second.persona_id).toBeNull();
    const resolved = await store.resolveDirective(first.id);
    expect(resolved.resolved_at).not.toBeNull();
    expect((await store.resolveDirective(first.id)).resolved_at).toBe(resolved.resolved_at);
    expect((await store.listDirectives(room.id)).map((row) => row.id)).toEqual([second.id]);
    expect(await store.listDirectives(room.id, { includeResolved: true })).toHaveLength(2);
    await expect(
      store.addDirective({ room_id: room.id, author: '', content: 'x' }),
    ).rejects.toThrow('지시한 사람');
  });
});
