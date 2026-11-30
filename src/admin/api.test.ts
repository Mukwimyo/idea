import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NewMemory } from '../memory/types.js';
import { MemoryStore } from '../store/memory.js';
import { handleAdminApi } from './api.js';

const profile = {
  name: '해진',
  summary: '지도 제작자',
  region: '루미',
  affiliations: ['상회'],
  personality: '차분하다',
  speechStyle: '짧게 답한다',
  background: '산에서 자랐다',
};

async function seed() {
  let now = Date.UTC(2026, 10, 30);
  const store = new MemoryStore(() => new Date(now++));
  const previous = await store.savePersonaVersion('hejin', profile);
  const oldestRoom = await store.createRoom('등대', '안개가 낀 아침');
  const npc = await store.addParticipant(oldestRoom.id, {
    persona_id: previous.persona_id,
    user_name: null,
  });
  const user = await store.addParticipant(oldestRoom.id, { persona_id: null, user_name: '손님' });
  const hejin = await store.savePersonaVersion('hejin', {
    ...profile,
    name: '해린',
    relationships: [
      { slug: 'sorin', description: '함께 일한다' },
      { slug: 'unknown', description: '소문으로 들었다' },
    ],
  });
  await store.savePersonaVersion('sorin', {
    ...profile,
    name: '소린',
    relationships: [{ slug: 'hejin', description: '지도를 부탁했다' }],
  });
  const archived = await store.savePersonaVersion('archived', profile);
  // MemoryStore에는 인물을 보관하는 메서드가 없다.
  const personas = await store.listPersonas();
  vi.spyOn(store, 'listPersonas').mockResolvedValue(
    personas.map((persona) =>
      persona.id === archived.persona_id
        ? { ...persona, archived_at: archived.created_at }
        : persona,
    ),
  );

  const newestRoom = await store.createRoom('부두');
  const newestNpc = await store.addParticipant(newestRoom.id, {
    persona_id: hejin.persona_id,
    user_name: null,
  });
  const unrelatedRoom = await store.createRoom('광장');
  const first = await store.addMessage({
    room_id: oldestRoom.id,
    participant_id: npc.id,
    content: '지도가 필요하세요?',
  });
  const second = await store.addMessage({
    room_id: oldestRoom.id,
    participant_id: user.id,
    content: '네, 한 장 주세요.',
  });
  const left = await store.leaveParticipant(oldestRoom.id, npc.id);
  const memory: NewMemory = {
    kind: 'episode',
    content: '손님에게 길을 알려 줬다.',
    importance: 4,
    about: ['손님'],
    first_message_id: first.id,
    last_message_id: second.id,
    embedding: null,
    embedding_model: null,
    model: 'test',
    prompt_format: 'm1',
  };
  const [old, hidden] = await store.saveMemories({
    roomId: oldestRoom.id,
    personaId: hejin.persona_id,
    expectedLastMessageId: null,
    newLastMessageId: second.id,
    memories: [memory, { ...memory, content: '보관됨' }],
  });
  const latest = await store.addMessage({
    room_id: newestRoom.id,
    participant_id: newestNpc.id,
    content: '부두에 도착했어요.',
  });
  const [recent] = await store.saveMemories({
    roomId: newestRoom.id,
    personaId: hejin.persona_id,
    expectedLastMessageId: null,
    newLastMessageId: latest.id,
    memories: [
      {
        ...memory,
        content: '부두로 갔다.',
        first_message_id: latest.id,
        last_message_id: latest.id,
      },
    ],
  });
  await store.archiveMemory(hidden!.id);

  const request = (path: string, method = 'GET') =>
    handleAdminApi(store, method, new URL(path, 'http://127.0.0.1:5174'));
  return {
    store,
    request,
    hejin,
    oldestRoom,
    newestRoom,
    unrelatedRoom,
    first,
    second,
    left,
    user,
    old,
    recent,
  };
}

describe('관리자 API', () => {
  let fixture: Awaited<ReturnType<typeof seed>>;
  beforeEach(async () => {
    fixture = await seed();
  });

  it('현재 인물의 목록과 양방향 관계, 최근 대화방과 보관하지 않은 기억을 반환한다', async () => {
    const { request, hejin, oldestRoom, newestRoom, old, recent } = fixture;
    const { summary, region, affiliations } = profile;
    expect(await request('/api/personas')).toEqual({
      status: 200,
      body: [
        { slug: 'hejin', name: '해린', summary, region, affiliations, version: 2 },
        { slug: 'sorin', name: '소린', summary, region, affiliations, version: 1 },
      ],
    });
    expect(await request('/api/personas/hejin')).toEqual({
      status: 200,
      body: {
        ...hejin.profile,
        slug: 'hejin',
        version: 2,
        updated_at: hejin.created_at,
        relationships: [
          { slug: 'sorin', name: '소린', description: '함께 일한다' },
          { slug: 'unknown', name: null, description: '소문으로 들었다' },
        ],
        received_relationships: [{ slug: 'sorin', name: '소린', description: '지도를 부탁했다' }],
        rooms: [newestRoom, oldestRoom],
        memories: [recent!, old!].map(({ content, about, room_id, created_at }) => ({
          content,
          about,
          room_id,
          created_at,
        })),
      },
    });
  });

  it('관계도의 없는 대상을 표시한다', async () => {
    expect(await fixture.request('/api/relations')).toEqual({
      status: 200,
      body: {
        nodes: [
          { slug: 'hejin', name: '해린' },
          { slug: 'sorin', name: '소린' },
        ],
        edges: [
          { from: 'hejin', to: 'sorin', description: '함께 일한다' },
          { from: 'hejin', to: 'unknown', description: '소문으로 들었다', missing: true },
          { from: 'sorin', to: 'hejin', description: '지도를 부탁했다' },
        ],
      },
    });
  });

  it('최근 대화방과 퇴장한 참여자의 정보도 반환한다', async () => {
    const { request, oldestRoom, newestRoom, unrelatedRoom, left, user } = fixture;
    expect(await request('/api/rooms')).toEqual({
      status: 200,
      body: [
        { ...unrelatedRoom, participants: [] },
        { ...newestRoom, participants: ['해린'] },
        { ...oldestRoom, participants: ['해린', '손님'] },
      ],
    });
    expect(await request(`/api/rooms/${oldestRoom.id}`)).toEqual({
      status: 200,
      body: {
        ...oldestRoom,
        participants: [
          { name: '해린', slug: 'hejin', joined_at: left.joined_at, left_at: left.left_at },
          { name: '손님', joined_at: user.joined_at, left_at: null },
        ],
      },
    });
  });

  it('발화 ID를 문자열로 반환하고 after로 새 발화만 조회한다', async () => {
    const { request, oldestRoom, first, second } = fixture;
    const path = `/api/rooms/${oldestRoom.id}/messages`;
    const last = {
      id: second.id.toString(),
      speaker: '손님',
      content: second.content,
      created_at: second.created_at,
    };
    expect(await request(path)).toEqual({
      status: 200,
      body: [
        {
          id: first.id.toString(),
          speaker: '해린',
          slug: 'hejin',
          content: first.content,
          created_at: first.created_at,
        },
        last,
      ],
    });
    expect(await request(`${path}?after=${first.id}`)).toEqual({ status: 200, body: [last] });
    expect(await request(`${path}?after=9007199254740993`)).toEqual({ status: 200, body: [] });
  });

  it.each(['', '1.5', '1e3', '0x2', '2%0A'])(
    '정수가 아닌 커서 %s에 400을 반환한다',
    async (after) => {
      const { request, oldestRoom } = fixture;
      expect(await request(`/api/rooms/${oldestRoom.id}/messages?after=${after}`)).toEqual({
        status: 400,
        body: { error: 'after에는 정수를 입력해야 합니다.' },
      });
    },
  );

  it.each([
    '/api/unknown',
    '/api/personas/unknown',
    '/api/personas/archived',
    '/api/rooms/unknown',
    '/api/rooms/00000000-0000-0000-0000-000000000000/messages',
  ])('%s을 찾을 수 없으면 404를 반환한다', async (path) => {
    expect(await fixture.request(path)).toMatchObject({
      status: 404,
      body: { error: expect.any(String) },
    });
  });

  it('GET 외의 메서드에 405를 반환한다', async () => {
    expect(await fixture.request('/api/personas', 'POST')).toEqual({
      status: 405,
      body: { error: 'GET 요청만 지원합니다.' },
    });
  });

  it('저장소 오류의 원문을 응답에 포함하지 않는다', async () => {
    vi.spyOn(fixture.store, 'listRooms').mockRejectedValue(new Error('내부 정보'));
    expect(await fixture.request('/api/rooms')).toEqual({
      status: 500,
      body: { error: '관리자 API 요청을 처리할 수 없습니다.' },
    });
  });
});
