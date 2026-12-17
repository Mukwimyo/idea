import { describe, expect, it } from 'vitest';
import { FakeAppBridge, FakeClock } from '../app-bridge/fake.js';
import { defaultPacing } from '../app-bridge/pacing.js';
import type { ChatRequest, ChatResponse, LLMProvider } from '../llm/types.js';
import { MemoryStore } from '../store/memory.js';
import type { TurnConfig } from '../turn/config.js';
import { TurnRunner } from '../turn/runner.js';
import { defaultAutoConfig } from './config.js';
import type { AutoConfig } from './config.js';
import { AutoWatcher } from './watcher.js';
import type { TimingRecord } from './watcher.js';

const turnConfig: TurnConfig = {
  apiKey: 'k',
  modelExtra: 'h',
  modelMajor: 's',
  effort: 'low',
  maxTokens: 100,
  timeoutMs: 1000,
  historyMessages: 40,
  knowledgeChars: 1000,
};

class FakeLLM implements LLMProvider {
  readonly name = 'fake';
  calls = 0;
  /** 생성 중에 할 일 (예: 사람이 새 메시지를 보냄). */
  during: (() => void) | undefined;
  async chat(request: ChatRequest): Promise<ChatResponse> {
    this.calls += 1;
    this.during?.();
    return {
      content: '{"lines":["왔어?"],"scene_note":"메모"}',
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

const profile = (name: string, aliases: string[] = []) => ({
  name,
  summary: '정비공',
  region: '에스타시온',
  affiliations: [],
  personality: '수다',
  speechStyle: '빠르게',
  background: '술집',
  aliases,
});

async function setup(options: { showTyping?: boolean; config?: Partial<AutoConfig> } = {}) {
  const store = new MemoryStore();
  const bridge = new FakeAppBridge();
  bridge.rooms[0]!.show_typing_indicator = options.showTyping ?? true;
  const clock = new FakeClock();
  const llm = new FakeLLM();
  const room = await store.createRoom('정비고');
  await store.linkAppRoom(room.id, 'app-room');
  const personas: Record<string, string> = {};
  for (const [slug, name, aliases] of [
    ['mina', '미나', ['미나쨩']],
    ['baru', '바루', []],
  ] as const) {
    const version = await store.savePersonaVersion(slug, profile(name, [...aliases]));
    const character = await bridge.createCharacter(name);
    await store.linkAppCharacter(version.persona_id, character.id);
    await store.addParticipant(
      room.id,
      { persona_id: version.persona_id, user_name: null },
      { app_user_id: 'bot', app_character_id: character.id },
    );
    personas[slug] = version.persona_id;
  }
  const runner = new TurnRunner(
    {
      store,
      bridge,
      llm,
      config: turnConfig,
      pacing: defaultPacing,
      clock,
      random: () => 0.1,
      now: () => clock.now(),
    },
    { minGapMs: 0, linesPerMinute: 100 },
    () => clock.now().getTime(),
  );
  const timings: TimingRecord[] = [];
  const config = { ...defaultAutoConfig, ...options.config };
  const watcher = new AutoWatcher({
    store,
    bridge,
    runner,
    config,
    clock,
    onTiming: (record) => timings.push(record),
  });
  const settle = async () => {
    for (let i = 0; i < 50 && runner.busy(room.id); i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    // 차례가 끝난 뒤 watcher의 finally까지 돈다.
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  const npcLines = () => bridge.messages.filter((row) => row.user_id === 'bot');
  return {
    store,
    bridge,
    clock,
    llm,
    runner,
    watcher,
    roomId: room.id,
    settle,
    npcLines,
    timings,
    personas,
  };
}

describe('자동 차례 (D-028)', () => {
  it('켜기 전 메시지는 답하지 않고, 사람이 말한 뒤 20초 조용하면 차례를 부른다', async () => {
    const { bridge, clock, watcher, roomId, settle, npcLines } = await setup();
    bridge.addHumanMessage('예전 말');
    await watcher.enable(roomId);
    await watcher.tick(roomId);
    expect(watcher.status(roomId).state).toEqual({ phase: 'idle' });

    bridge.addHumanMessage('파도가 세네');
    await watcher.tick(roomId);
    expect(watcher.status(roomId).state).toMatchObject({ phase: 'quiet', called: false });
    await clock.sleep(19_000);
    await watcher.tick(roomId);
    expect(watcher.status(roomId).state).toMatchObject({ phase: 'quiet', remaining_ms: 1000 });
    expect(npcLines()).toHaveLength(0);

    await clock.sleep(1_000);
    await watcher.tick(roomId);
    await settle();
    expect(npcLines().map((row) => row.content)).toEqual(['왔어?']);
    await watcher.tick(roomId);
    expect(watcher.status(roomId)).toMatchObject({ state: { phase: 'idle' }, turns_last_hour: 1 });
  });

  it('이름·다른 이름을 부르거나 물음표로 끝나면 8초 만에 부르고, 불린 NPC가 말한다', async () => {
    const { bridge, clock, watcher, roomId, settle, npcLines } = await setup();
    await watcher.enable(roomId);
    bridge.addHumanMessage('바루 거기 있어');
    await watcher.tick(roomId);
    expect(watcher.status(roomId).state).toMatchObject({ phase: 'quiet', called: true });
    await clock.sleep(8_000);
    await watcher.tick(roomId);
    await settle();
    expect(npcLines().at(-1)?.character_id).toBe('char-바루');

    bridge.addHumanMessage('미나쨩도 왔네');
    await watcher.tick(roomId);
    await clock.sleep(8_000);
    await watcher.tick(roomId);
    await settle();
    expect(npcLines().at(-1)?.character_id).toBe('char-미나');

    // 이름 없이 물음표: 빠르게 부르고, 최근에 말한 NPC(미나)가 받는다.
    bridge.addHumanMessage('그래서 어떻게 됐어?');
    await watcher.tick(roomId);
    expect(watcher.status(roomId).state).toMatchObject({ phase: 'quiet', called: true });
    await clock.sleep(8_000);
    await watcher.tick(roomId);
    await settle();
    expect(npcLines().at(-1)?.character_id).toBe('char-미나');
  });

  it('입력 중에는 기다리고, 입력이 끝난 때부터 조용한 시간을 잰다. 다시 입력하기까지 쉰 시간을 기록한다', async () => {
    const { bridge, clock, watcher, roomId, npcLines, timings } = await setup();
    await watcher.enable(roomId);
    bridge.addHumanMessage('음');
    await watcher.tick(roomId);
    await clock.sleep(5_000);
    let typing = true;
    bridge.humanTyping = () => typing;
    await watcher.tick(roomId);
    expect(watcher.status(roomId).state).toEqual({ phase: 'typing' });
    expect(timings).toEqual([expect.objectContaining({ quiet_ms: 5_000, called: false })]);

    await clock.sleep(30_000);
    await watcher.tick(roomId);
    expect(watcher.status(roomId).state).toEqual({ phase: 'typing' });
    typing = false;
    await clock.sleep(10_000);
    await watcher.tick(roomId);
    // 마지막으로 입력 중을 본 뒤 10초: 20초 기준에서 10초 남음
    expect(watcher.status(roomId).state).toMatchObject({ phase: 'quiet', remaining_ms: 10_000 });
    expect(npcLines()).toHaveLength(0);
  });

  it('준비하는 사이 새 메시지가 오면 버리고, 다시 조용해지면 새로 준비한다', async () => {
    const { bridge, clock, llm, runner, watcher, roomId, settle, npcLines } = await setup();
    await watcher.enable(roomId);
    bridge.addHumanMessage('미나?');
    await watcher.tick(roomId);
    await clock.sleep(8_000);
    llm.during = () => {
      bridge.addHumanMessage('아 잠깐');
      llm.during = undefined;
    };
    await watcher.tick(roomId);
    await settle();
    expect(runner.status(roomId)).toMatchObject({ state: 'discarded' });
    expect(npcLines()).toHaveLength(0);

    await watcher.tick(roomId);
    expect(watcher.status(roomId).state).toMatchObject({ phase: 'quiet', called: true });
    await clock.sleep(8_000);
    await watcher.tick(roomId);
    await settle();
    expect(llm.calls).toBe(2);
    expect(npcLines()).toHaveLength(1);
  });

  it('준비가 끝났는데 계속 입력 중이면 기다리다 버린다', async () => {
    const { bridge, clock, llm, runner, watcher, roomId, settle, npcLines } = await setup();
    await watcher.enable(roomId);
    bridge.addHumanMessage('미나?');
    await watcher.tick(roomId);
    await clock.sleep(8_000);
    llm.during = () => {
      bridge.humanTyping = () => true;
    };
    await watcher.tick(roomId);
    await settle();
    expect(runner.status(roomId)).toMatchObject({
      state: 'discarded',
      reason: '사람이 계속 입력하고 있습니다.',
    });
    expect(npcLines()).toHaveLength(0);
  });

  it('입력이 끝나길 기다리는 사이 멈춤을 누르면 올리지 않고 버린다', async () => {
    const { bridge, clock, llm, runner, watcher, roomId, settle, npcLines } = await setup();
    await watcher.enable(roomId);
    bridge.addHumanMessage('미나?');
    await watcher.tick(roomId);
    await clock.sleep(8_000);
    let typingChecks = 0;
    llm.during = () => {
      bridge.humanTyping = () => {
        typingChecks += 1;
        // 기다리는 중 관리자가 멈추고, 그 뒤 사람이 입력을 끝낸다.
        if (typingChecks === 1) runner.stop(roomId);
        return typingChecks === 1;
      };
    };
    await watcher.tick(roomId);
    await settle();
    expect(runner.status(roomId)).toMatchObject({ state: 'discarded', reason: '관리자가 멈춤' });
    expect(npcLines()).toHaveLength(0);
  });

  it('입력 중 표시가 꺼진 방은 입력 상태를 보지 않고 30초(불리면 15초)를 기다린다', async () => {
    const { bridge, watcher, roomId } = await setup({ showTyping: false });
    await watcher.enable(roomId);
    bridge.humanTyping = () => true;
    bridge.addHumanMessage('파도가 세네');
    await watcher.tick(roomId);
    expect(watcher.status(roomId).state).toMatchObject({ phase: 'quiet', remaining_ms: 30_000 });
    bridge.addHumanMessage('미나?');
    await watcher.tick(roomId);
    expect(watcher.status(roomId).state).toMatchObject({ phase: 'quiet', remaining_ms: 15_000 });
  });

  it('시간당 상한에 걸리면 부르지 않고, 전체 멈춤은 모든 방을 끈다', async () => {
    const { bridge, clock, watcher, roomId, settle, npcLines } = await setup({
      config: { turnsPerHour: 1 },
    });
    await watcher.enable(roomId);
    for (const line of ['미나?', '미나??']) {
      bridge.addHumanMessage(line);
      await watcher.tick(roomId);
      await clock.sleep(8_000);
      await watcher.tick(roomId);
      await settle();
    }
    expect(npcLines()).toHaveLength(1);
    expect(watcher.status(roomId).state).toMatchObject({ phase: 'limited' });

    expect(watcher.stopAll()).toBe(1);
    expect(watcher.status(roomId)).toMatchObject({ on: false, state: { phase: 'off' } });
  });

  it('앱 방에 연결되지 않은 방은 켤 수 없다', async () => {
    const { store, watcher } = await setup();
    const other = await store.createRoom('혼자');
    await expect(watcher.enable(other.id)).rejects.toThrow('앱 방에 연결되지 않은');
  });
});
