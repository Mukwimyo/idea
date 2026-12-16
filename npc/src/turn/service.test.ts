import { describe, expect, it } from 'vitest';
import { FakeAppBridge, FakeClock } from '../app-bridge/fake.js';
import { defaultPacing } from '../app-bridge/pacing.js';
import type { ChatRequest, ChatResponse, LLMProvider } from '../llm/types.js';
import { MemoryStore } from '../store/memory.js';
import type { TurnConfig } from './config.js';
import { TurnRunner } from './runner.js';
import { executeTurn, prepareTurn } from './service.js';
import type { TurnDeps } from './service.js';

const config: TurnConfig = {
  apiKey: 'k',
  modelExtra: 'claude-haiku-5-5',
  modelMajor: 'claude-sonnet-5-5',
  effort: 'low',
  maxTokens: 4000,
  timeoutMs: 1000,
  historyMessages: 40,
  knowledgeChars: 1500,
};

class FakeLLM implements LLMProvider {
  readonly name = 'fake';
  readonly requests: ChatRequest[] = [];
  constructor(private readonly replies: string[]) {}
  async chat(request: ChatRequest): Promise<ChatResponse> {
    this.requests.push(request);
    const content = this.replies.shift() ?? '{"lines":["......"]}';
    return {
      content,
      model: request.model ?? 'm',
      finishReason: 'stop',
      options: { model: request.model ?? 'm' },
      latencyMs: 12.4,
    };
  }
  async listModels() {
    return [];
  }
}

const mina = {
  name: '미나',
  summary: '정비공',
  region: '에스타시온',
  affiliations: ['정비부'],
  personality: '수다',
  speechStyle: '빠르게',
  background: '술집',
  tier: 'extra' as const,
};

async function setup(replies: string[]) {
  const store = new MemoryStore();
  const bridge = new FakeAppBridge();
  const llm = new FakeLLM(replies);
  const world = await store.createWorld({ slug: 'idea', name: '이데아' });
  const version = await store.savePersonaVersion('mina', mina);
  await store.setPersonaWorld(version.persona_id, world.id);
  const character = await bridge.createCharacter('미나');
  await store.linkAppCharacter(version.persona_id, character.id);
  await store.addKnowledgeItem({
    title: '정비부',
    content: '지하 3층',
    kind: 'fact',
    visibility: 'public',
    world_id: world.id,
  });
  await store.addKnowledgeItem({
    title: '다른 세계',
    content: '섞이면 안 됨',
    kind: 'fact',
    visibility: 'public',
  });
  const created = await store.createRoom('정비고', '아포칼립스');
  await store.linkAppRoom(created.id, 'app-room');
  await store.setRoomWorld(created.id, world.id);
  await store.addParticipant(
    created.id,
    { persona_id: version.persona_id, user_name: null },
    { app_user_id: 'bot', app_character_id: character.id },
  );
  await store.addDirective({ room_id: created.id, author: '엘르', content: '곧 정전이 난다' });
  bridge.addHumanMessage('미나, 있어?');
  const clock = new FakeClock();
  const deps: TurnDeps = {
    store,
    bridge,
    llm,
    config,
    pacing: defaultPacing,
    clock,
    random: () => 0.5,
    now: () => clock.now(),
  };
  return { store, bridge, llm, deps, roomId: created.id, version };
}

describe('차례 서비스', () => {
  it('동기화하고 그룹 정사·지시를 넣어 생성한 뒤 올리고 줄마다 저장한다', async () => {
    const { store, bridge, llm, deps, roomId, version } = await setup([
      '{"lines":["(공구를 내려놓으며) 왔어요?","마침 잘 왔네요."],"scene_note":"측정표","state_suggestion":{"mood":"반가움"}}',
    ]);
    const prepared = await prepareTurn(deps, { roomId, promptVersion: 'turn-v1' });
    expect(prepared.plannedLines).toBe(2);
    expect(prepared.lines).toHaveLength(2);
    expect(prepared.stateSuggestion).toEqual({ mood: '반가움' });
    expect(llm.requests[0]).toMatchObject({ model: 'claude-haiku-5-5', reasoningEffort: 'low' });
    const user = llm.requests[0]!.messages[1]!.content;
    expect(user).toContain('지하 3층');
    expect(user).not.toContain('섞이면 안 됨');
    expect(user).toContain('곧 정전이 난다');
    expect(user).toContain('엘르: 미나, 있어?');

    const result = await executeTurn(deps, prepared);
    expect(result.post.stopped).toBeNull();
    expect(bridge.messages.map((row) => row.content)).toEqual([
      '미나, 있어?',
      '(공구를 내려놓으며) 왔어요?',
      '마침 잘 왔네요.',
    ]);
    const lines = await store.listGenerationLines(result.generationId!);
    expect(lines.map((row) => [row.content, row.line_index])).toEqual([
      ['(공구를 내려놓으며) 왔어요?', 0],
      ['마침 잘 왔네요.', 1],
    ]);
    const generation = await store.getGeneration(lines[0]!.id);
    expect(generation).toMatchObject({
      persona_version_id: version.id,
      prompt_version: 'turn-v1',
      scene_note: '측정표',
      planned_lines: 2,
      latency_ms: 12,
    });

    // 다음 차례: 올린 줄은 다시 복사하지 않고, 지난 연출 메모를 넘긴다.
    bridge.addHumanMessage('측정표?');
    await prepareTurn(deps, { roomId, promptVersion: 'turn-v1' });
    expect((await store.listMessages(roomId)).map((row) => row.content)).toEqual([
      '미나, 있어?',
      '(공구를 내려놓으며) 왔어요?',
      '마침 잘 왔네요.',
      '측정표?',
    ]);
    expect(llm.requests[1]!.messages[1]!.content).toContain('## 지난 차례의 연출 메모\n측정표');
  });

  it('기본은 turn-v2: 사람 대사 길이로 목표 글자 수를 주고 버전을 기록한다', async () => {
    const { llm, deps, roomId } = await setup([
      '{"lines":["(웃으며) 왔어요?","(앉으며) 앉아요."],"scene_note":"반가움"}',
      '{"lines":["왔어요?","앉아요."],"scene_note":"반가움"}',
    ]);
    const prepared = await prepareTurn(deps, { roomId });
    // '미나, 있어?' 6자 × 1.5 = 9 → 최소 20자
    expect(llm.requests[0]!.messages[1]!.content).toContain('줄마다 20자 안팎');
    expect(prepared.generation.prompt_version).toBe('turn-v2');
    // 행동 머리말이 많으면 한 번 더 생성한다.
    expect(prepared.attempts).toBe(2);
    expect(prepared.lines).toEqual(['왔어요?', '앉아요.']);
  });

  it('형식 문제가 있으면 한 번 더 생성하고, 그래도 걸리면 걸린 줄만 뺀다', async () => {
    const { llm, deps, roomId } = await setup([
      '{"lines":["엘르: 응?","왔어요?"]}',
      '{"lines":["엘르: 또?","네, 왔어요."]}',
    ]);
    const prepared = await prepareTurn(deps, { roomId });
    expect(llm.requests).toHaveLength(2);
    expect(llm.requests[1]!.messages[1]!.content).toContain('이전 출력의 문제: 엘르의 대사를 썼다');
    expect(prepared.attempts).toBe(2);
    expect(prepared.lines).toEqual(['네, 왔어요.']);
  });

  it('배치된 NPC나 앱 캐릭터가 없으면 알린다', async () => {
    const { store, deps } = await setup([]);
    const empty = await store.createRoom('빈 방');
    await store.linkAppRoom(empty.id, 'app-empty');
    await expect(prepareTurn(deps, { roomId: empty.id })).rejects.toThrow('배치된 NPC가 없습니다');
  });
});

describe('TurnRunner', () => {
  it('한 방에 한 차례만, 차례 사이 간격을 지키고 실패를 상태로 남긴다', async () => {
    const { deps, roomId } = await setup(['{"lines":["네."]}', '그냥 말', '그냥 말']);
    let now = 0;
    const runner = new TurnRunner(deps, { minGapMs: 3000, linesPerMinute: 20 }, () => now);
    const first = runner.start(roomId);
    expect(() => runner.start(roomId)).toThrow('이미 차례가 진행 중');
    await first;
    expect(runner.status(roomId).state).toBe('done');
    now += 1000;
    expect(() => runner.start(roomId)).toThrow('잠시 기다려');
    now += 5000;
    await expect(runner.start(roomId)).rejects.toThrow('JSON');
    expect(runner.status(roomId)).toMatchObject({ state: 'failed' });
    expect(runner.stop(roomId)).toBe(false);
  });

  it('분당 줄 수를 넘기지 않는다', async () => {
    const { deps, roomId } = await setup(['{"lines":["하나."]}', '{"lines":["둘."]}']);
    let now = 0;
    const runner = new TurnRunner(deps, { minGapMs: 0, linesPerMinute: 1 }, () => now);
    await runner.start(roomId);
    now += 10_000;
    expect(() => runner.start(roomId)).toThrow('1분 동안');
    now += 60_000;
    await runner.start(roomId);
  });
});
