import { describe, expect, it } from 'vitest';
import { MemoryStore } from '../store/memory.js';
import { FakeAppBridge } from './fake.js';
import { syncAppMessages } from './sync.js';

const profile = {
  name: '미나',
  summary: '정비공',
  region: '에스타시온',
  affiliations: [],
  personality: '수다',
  speechStyle: '빠르게',
  background: '술집',
};

async function setup() {
  const store = new MemoryStore();
  const bridge = new FakeAppBridge();
  const version = await store.savePersonaVersion('mina', profile);
  await store.linkAppCharacter(version.persona_id, 'char-미나');
  bridge.characters.push({ id: 'char-미나', name: '미나' });
  const created = await store.createRoom('정비고');
  const room = await store.linkAppRoom(created.id, 'app-room');
  return { store, bridge, room, version };
}

describe('syncAppMessages', () => {
  it('사람 대사·나레이션·NPC 대사를 참여자별로 복사하고 위치를 옮긴다', async () => {
    const { store, bridge, room, version } = await setup();
    bridge.addHumanMessage('미나, 있어?');
    bridge.addHumanMessage('정비고 불이 깜빡인다.', '', 'narration');
    bridge.addHumanMessage('입장', '엘르', 'member_joined');
    await bridge.sendLine('app-room', 'char-미나', '왔어요?', 'c1');
    bridge.addHumanMessage('응.');

    const result = await syncAppMessages(store, bridge, room);
    expect(result).toEqual({ copied: 4, lastSequence: 5n });
    const messages = await store.listMessages(room.id);
    expect(messages.map((row) => row.content)).toEqual([
      '미나, 있어?',
      '정비고 불이 깜빡인다.',
      '왔어요?',
      '응.',
    ]);
    const participants = await store.listParticipants(room.id);
    expect(participants.map((row) => row.persona_id ?? row.user_name)).toEqual([
      '엘르',
      '나레이션',
      version.persona_id,
    ]);
    expect(messages[0]!.participant_id).toBe(messages[3]!.participant_id);
    expect((await store.getRoom(room.id))?.last_synced_sequence).toBe(5n);
  });

  it('이름을 못 읽는 캐릭터는 "이름 모를 인물"로 두고, 나중에 읽히면 이름을 고친다', async () => {
    const { store, bridge, room } = await setup();
    // 방 캐릭터 목록에 없는 사람 캐릭터는 앱 RLS 때문에 이름이 비어 온다.
    bridge.addHumanMessage('누구 없어?').character_name = null;
    await syncAppMessages(store, bridge, room);
    expect((await store.listParticipants(room.id)).map((row) => row.user_name)).toEqual([
      '이름 모를 인물',
    ]);
    bridge.addHumanMessage('나야.');
    await syncAppMessages(store, bridge, (await store.getRoom(room.id))!);
    const participants = await store.listParticipants(room.id);
    expect(participants.map((row) => row.user_name)).toEqual(['엘르']);
    const messages = await store.listMessages(room.id);
    expect(messages[0]!.participant_id).toBe(messages[1]!.participant_id);
  });

  it('이미 복사한 메시지는 건너뛰고 다시 부르면 새 것만 복사한다', async () => {
    const { store, bridge, room } = await setup();
    bridge.addHumanMessage('하나');
    await syncAppMessages(store, bridge, room);
    bridge.addHumanMessage('둘');
    const fresh = (await store.getRoom(room.id))!;
    expect(await syncAppMessages(store, bridge, fresh)).toEqual({ copied: 1, lastSequence: 2n });
    expect(await syncAppMessages(store, bridge, (await store.getRoom(room.id))!)).toEqual({
      copied: 0,
      lastSequence: 2n,
    });
  });

  it('여러 쪽으로 나눠 읽는다', async () => {
    const { store, bridge, room } = await setup();
    for (let i = 0; i < 5; i += 1) bridge.addHumanMessage(`줄 ${i}`);
    expect(await syncAppMessages(store, bridge, room, 2)).toEqual({ copied: 5, lastSequence: 5n });
  });

  it('앱 방에 연결되지 않은 방은 거부한다', async () => {
    const { store, bridge } = await setup();
    const plain = await store.createRoom('연결 안 됨');
    await expect(syncAppMessages(store, bridge, plain)).rejects.toThrow('연결되지 않은');
  });
});
