import { describe, expect, it } from 'vitest';
import { FakeAppBridge, FakeClock } from '../app-bridge/fake.js';
import { defaultPacing } from '../app-bridge/pacing.js';
import type { ChatRequest, ChatResponse, LLMProvider } from '../llm/types.js';
import { MemoryStore } from '../store/memory.js';
import { CandidateDesk } from '../turn/candidates.js';
import { TurnRunner } from '../turn/runner.js';
import type { TurnDeps } from '../turn/service.js';
import { defaultAutoConfig } from '../auto/config.js';
import { AutoWatcher } from '../auto/watcher.js';
import { handleControlApi } from './control.js';
import type { AdminContext } from './control.js';

const profile = {
  name: '미나',
  summary: '정비공',
  region: '에스타시온',
  affiliations: [],
  personality: '수다',
  speechStyle: '빠르게',
  background: '술집',
};

class FakeLLM implements LLMProvider {
  readonly name = 'fake';
  async chat(request: ChatRequest): Promise<ChatResponse> {
    return {
      content: request.messages[0]!.content.includes('"candidates"')
        ? '{"candidates":[{"stance":"반기기","lines":["왔어요?"]},{"stance":"투덜대기","lines":["늦었네."]}]}'
        : '{"lines":["왔어요?"],"scene_note":"메모"}',
      model: request.model ?? 'm',
      finishReason: 'stop',
      options: { model: request.model ?? 'm' },
      latencyMs: 1,
    };
  }
  async listModels() {
    return [];
  }
}

async function setup(features = true) {
  const store = new MemoryStore();
  await store.savePersonaVersion('mina', profile);
  await store.savePersonaVersion('baru', { ...profile, name: '바루' });
  const bridge = new FakeAppBridge();
  const clock = new FakeClock();
  const context: AdminContext = { store, defaultAuthor: '엘르' };
  if (features) {
    context.bridge = bridge;
    const deps: TurnDeps = {
      store,
      bridge,
      llm: new FakeLLM(),
      config: {
        apiKey: 'k',
        modelExtra: 'h',
        modelMajor: 's',
        effort: 'low',
        maxTokens: 100,
        timeoutMs: 100,
        historyMessages: 40,
        knowledgeChars: 1000,
      },
      pacing: defaultPacing,
      clock,
      random: () => 0.1,
    };
    context.runner = new TurnRunner(deps);
    context.candidates = new CandidateDesk(deps, context.runner);
    context.auto = new AutoWatcher({
      store,
      bridge,
      runner: context.runner,
      config: defaultAutoConfig,
      clock,
    });
  }
  const call = (method: string, path: string, body?: unknown) =>
    handleControlApi(context, method, new URL(`http://127.0.0.1${path}`), body);
  return { store, bridge, context, call };
}

describe('관리자 쓰기 API', () => {
  it('초대 코드로 봇을 입장시키고 NPC 방·봇 캐릭터·배치를 만든다', async () => {
    const { store, bridge, call } = await setup();
    const joined = await call('POST', '/api/app/rooms', {
      invite_code: ' abc123 ',
      persona_slug: 'mina',
    });
    expect(joined?.status).toBe(201);
    const room = joined!.body as { id: string; app_room_id: string };
    expect(room.app_room_id).toBe('app-abc123');
    expect(bridge.characters.map((row) => row.name)).toEqual(['미나']);
    expect(bridge.roomCharacters.get('app-abc123')).toEqual(['char-미나']);

    const added = await call('POST', `/api/rooms/${room.id}/cast`, { persona_slug: 'baru' });
    expect(added?.status).toBe(201);
    expect(bridge.roomCharacters.get('app-abc123')).toEqual(['char-미나', 'char-바루']);
    expect(
      (await call('POST', `/api/rooms/${room.id}/cast`, { persona_slug: 'baru' }))?.status,
    ).toBe(409);
    const participantId = (added!.body as { id: string }).id;
    await call('POST', `/api/rooms/${room.id}/cast/${participantId}`, {});
    expect(bridge.roomCharacters.get('app-abc123')).toEqual(['char-미나']);

    const list = await call('GET', '/api/app/rooms');
    expect(list?.body).toContainEqual(
      expect.objectContaining({ id: 'app-abc123', npc_room_id: room.id }),
    );

    // 같은 방에 다시 입장해도 방·배치를 새로 만들지 않는다.
    await call('POST', '/api/app/rooms', { invite_code: 'abc123', persona_slug: 'mina' });
    expect((await store.listRooms()).length).toBe(1);
    expect(bridge.characters).toHaveLength(2);
  });

  it('차례를 시작하고 진행 상황을 보여 주며, 올린 대사에 평가를 남긴다', async () => {
    const { store, bridge, call } = await setup();
    const room = (await call('POST', '/api/app/rooms', {
      invite_code: 'r1',
      persona_slug: 'mina',
    }))!.body as { id: string };
    bridge.messages.push({
      ...bridge.addHumanMessage('미나?'),
      room_id: 'app-r1',
    });
    bridge.messages.shift();
    const started = await call('POST', `/api/rooms/${room.id}/turn`, {});
    expect(started?.status).toBe(202);
    expect(started?.body).toMatchObject({ state: 'preparing' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    const control = await call('GET', `/api/rooms/${room.id}/control`);
    expect(control?.body).toMatchObject({
      turn: { state: 'done', speaker: '미나', lines: ['왔어요?'], scene_note: '메모', posted: 1 },
      cast: [expect.objectContaining({ slug: 'mina', name: '미나' })],
      features: { app: true, turn: true },
    });
    const npcLine = (await store.listMessages(room.id)).find((row) => row.content === '왔어요?')!;
    const rated = await call('POST', `/api/messages/${npcLine.id}/ratings`, {
      verdict: 'bad',
      reason: '되묻기',
      cause: 'habit',
    });
    expect(rated?.body).toMatchObject({ verdict: 'bad', rater: '엘르', cause: 'habit' });
    expect(
      (await call('POST', `/api/messages/${npcLine.id}/ratings`, { verdict: 'meh' }))?.status,
    ).toBe(400);
    expect((await call('GET', `/api/messages/${npcLine.id}/ratings`))?.body).toHaveLength(1);
  });

  it('지시·세계관·상태값·방 설정을 고친다', async () => {
    const { store, call } = await setup();
    const room = await store.createRoom('정비고');
    const world = (await call('POST', '/api/worlds', { slug: 'idea', name: '이데아' }))!.body as {
      id: string;
    };
    expect(
      (await call('POST', `/api/rooms/${room.id}/world`, { world_id: world.id }))?.body,
    ).toMatchObject({
      world_id: world.id,
    });
    expect(
      (await call('POST', '/api/personas/mina/world', { world_id: world.id }))?.body,
    ).toMatchObject({
      world_id: world.id,
    });
    expect(
      (await call('POST', `/api/rooms/${room.id}/setting`, { setting: '아포칼립스' }))?.body,
    ).toMatchObject({ setting: '아포칼립스' });
    const directive = (await call('POST', `/api/rooms/${room.id}/directives`, {
      content: '곧 정전',
      persona_slug: 'mina',
    }))!.body as { id: string; author: string };
    expect(directive.author).toBe('엘르');
    await call('POST', `/api/directives/${directive.id}/resolve`, {});
    expect((await call('GET', `/api/rooms/${room.id}/directives`))?.body).toEqual([]);
    expect((await call('GET', `/api/rooms/${room.id}/directives?all=1`))?.body).toHaveLength(1);

    const cast = (await call('POST', `/api/rooms/${room.id}/cast`, { persona_slug: 'mina' }))!
      .body as { id: string };
    expect(
      (
        await call('POST', `/api/rooms/${room.id}/scene-state`, {
          participant_id: cast.id,
          state: { fatigue: 9 },
        })
      )?.status,
    ).toBe(400);
    expect(
      (
        await call('POST', `/api/rooms/${room.id}/scene-state`, {
          participant_id: cast.id,
          state: { mood: '초조' },
        })
      )?.body,
    ).toMatchObject({ scene_state: { mood: '초조' } });
  });

  it('자동 차례를 켜고 끄며, 상태·기록·전체 멈춤을 알려 준다', async () => {
    const { call } = await setup();
    const room = (await call('POST', '/api/app/rooms', {
      invite_code: 'r2',
      persona_slug: 'mina',
    }))!.body as { id: string };
    expect((await call('POST', `/api/rooms/${room.id}/auto`, {}))?.status).toBe(400);
    expect((await call('POST', `/api/rooms/${room.id}/auto`, { on: true }))?.body).toMatchObject({
      on: true,
      state: { phase: 'idle' },
    });
    expect((await call('GET', `/api/rooms/${room.id}/control`))?.body).toMatchObject({
      auto: { on: true },
      features: { auto: true },
    });
    expect((await call('GET', '/api/auto/stats'))?.body).toMatchObject({ count: 0 });
    expect((await call('POST', '/api/auto/stop-all', {}))?.body).toEqual({ stopped: 1 });
    expect((await call('POST', `/api/rooms/${room.id}/auto`, { on: false }))?.body).toMatchObject({
      on: false,
    });
    const plain = (await call('POST', '/api/worlds', { slug: 'w', name: 'w' }))!.body as {
      id: string;
    };
    expect(plain.id).toBeDefined();
  });

  it('대사 후보를 만들고 골라 올리며, 잘못된 요청은 거절한다', async () => {
    const { bridge, call } = await setup();
    const room = (await call('POST', '/api/app/rooms', {
      invite_code: 'r3',
      persona_slug: 'mina',
    }))!.body as { id: string };
    const path = `/api/rooms/${room.id}/candidates`;
    const wait = () => new Promise((resolve) => setTimeout(resolve, 20));
    expect((await call('GET', path))?.status).toBe(400);
    expect((await call('POST', path, { persona_slug: 'baru' }))?.status).toBe(404);
    expect(await call('POST', path, { persona_slug: 'mina' })).toMatchObject({
      status: 202,
      body: { state: 'generating' },
    });
    await wait();
    const view = (await call('GET', `${path}?persona_slug=mina`))!.body as {
      state: string;
      sets: { id: string; candidates: { stance: string }[] }[];
    };
    expect(view.state).toBe('ready');
    expect(view.sets[0]!.candidates.map((row) => row.stance)).toEqual(['반기기', '투덜대기']);
    const choice = { persona_slug: 'mina', set_id: view.sets[0]!.id };
    expect((await call('POST', `${path}/pick`, choice))?.status).toBe(400);
    expect((await call('POST', `${path}/pick`, { ...choice, index: 9 }))?.status).toBe(400);
    expect((await call('POST', `${path}/pick`, { ...choice, index: 0, lines: 'x' }))?.status).toBe(
      400,
    );
    expect((await call('POST', `${path}/pick`, { ...choice, index: 1 }))?.status).toBe(202);
    await wait();
    expect(bridge.messages.map((row) => row.content)).toEqual(['늦었네.']);
    expect((await call('GET', '/api/candidates/stats'))?.body).toEqual({
      sets: 1,
      picked: 1,
      edited: 0,
    });
  });

  it('설정이 없으면 앱·차례 기능은 503으로 알리고, 모르는 경로는 넘긴다', async () => {
    const { store, call } = await setup(false);
    const room = await store.createRoom('정비고');
    expect((await call('GET', '/api/app/rooms'))?.status).toBe(503);
    expect((await call('POST', `/api/rooms/${room.id}/turn`, {}))?.status).toBe(503);
    expect((await call('POST', `/api/rooms/${room.id}/auto`, { on: true }))?.status).toBe(503);
    expect((await call('GET', `/api/rooms/${room.id}/candidates`))?.status).toBe(503);
    expect((await call('POST', '/api/rooms/not-a-uuid/turn', {}))?.status).toBe(404);
    expect(await call('GET', '/api/personas')).toBeUndefined();
    expect(await call('GET', `/api/rooms/${room.id}`)).toBeUndefined();
    expect((await call('POST', '/api/worlds', []))?.status).toBe(400);
  });
});
