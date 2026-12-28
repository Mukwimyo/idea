import { describe, expect, it } from 'vitest';
import { FakeAppBridge, FakeClock } from '../app-bridge/fake.js';
import { defaultPacing } from '../app-bridge/pacing.js';
import type { ChatRequest, ChatResponse, LLMProvider } from '../llm/types.js';
import { MemoryStore } from '../store/memory.js';
import { CandidateDesk, cleanLines } from './candidates.js';
import type { PickRecord } from './candidates.js';
import { pickCandidateLineCounts } from './lines.js';
import { parseCandidatesOutput } from './parse.js';
import { TurnRunner } from './runner.js';
import type { TurnDeps } from './service.js';

class FakeLLM implements LLMProvider {
  readonly name = 'fake';
  readonly requests: ChatRequest[] = [];
  constructor(private readonly replies: string[]) {}
  async chat(request: ChatRequest): Promise<ChatResponse> {
    this.requests.push(request);
    return {
      content: this.replies.shift() ?? '없음',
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

const reply = (...candidates: [string, string[]][]) =>
  JSON.stringify({
    candidates: candidates.map(([stance, lines]) => ({
      stance,
      lines,
      scene_note: `${stance} 속마음`,
      state_suggestion: null,
    })),
  });

const three = reply(
  ['밀어내기', ['됐어.', '네가 신경 쓸 일 아니야.']],
  ['받아주기', ['잠이 안 와서.']],
  ['화제 돌리기', ['밥은 먹었어?']],
);

async function setup(replies: string[], linesPerMinute = 20) {
  const store = new MemoryStore();
  const bridge = new FakeAppBridge();
  const llm = new FakeLLM(replies);
  const clock = new FakeClock();
  const version = await store.savePersonaVersion('mina', {
    name: '미나',
    summary: '정비공',
    region: '에스타시온',
    affiliations: [],
    personality: '무뚝뚝',
    speechStyle: '짧게',
    background: '정비고 야간 담당',
  });
  const character = await bridge.createCharacter('미나');
  await store.linkAppCharacter(version.persona_id, character.id);
  const room = await store.createRoom('정비고');
  await store.linkAppRoom(room.id, 'app-room');
  await store.addParticipant(
    room.id,
    { persona_id: version.persona_id, user_name: null },
    { app_user_id: 'bot', app_character_id: character.id },
  );
  bridge.addHumanMessage('어제 어디 있었어?');
  const deps: TurnDeps = {
    store,
    bridge,
    llm,
    config: {
      apiKey: 'k',
      modelExtra: 'extra',
      modelMajor: 'major',
      modelPick: 'pick',
      effort: 'low',
      maxTokens: 4000,
      timeoutMs: 1000,
      historyMessages: 40,
      knowledgeChars: 1500,
    },
    pacing: defaultPacing,
    clock,
    random: () => 0.5,
    now: () => clock.now(),
  };
  const records: PickRecord[] = [];
  const runner = new TurnRunner(deps, { minGapMs: 3000, linesPerMinute }, () =>
    clock.now().getTime(),
  );
  const desk = new CandidateDesk(deps, runner, { onRecord: (record) => records.push(record) });
  const personaId = version.persona_id;
  const contents = () => bridge.messages.map((row) => row.content);
  return {
    store,
    bridge,
    llm,
    clock,
    deps,
    runner,
    desk,
    records,
    roomId: room.id,
    personaId,
    contents,
  };
}

describe('대사 후보', () => {
  it('한 번 불러 후보를 만들고, 고를 때까지 앱에 올리지 않는다', async () => {
    const { desk, llm, roomId, personaId, contents } = await setup([three]);
    expect((await desk.view(roomId, personaId)).state).toBe('empty');
    const generating = desk.generate(roomId, personaId, ' 더 차갑게 ');
    expect((await desk.view(roomId, personaId)).state).toBe('generating');
    expect(() => desk.generate(roomId, personaId)).toThrow('이미 만들고');
    await generating;

    const view = await desk.view(roomId, personaId);
    expect(view).toMatchObject({ state: 'ready', used: null, stale: false });
    expect(view.sets[0]!.candidates.map((row) => [row.stance, row.lines])).toEqual([
      ['밀어내기', ['됐어.', '네가 신경 쓸 일 아니야.']],
      ['받아주기', ['잠이 안 와서.']],
      ['화제 돌리기', ['밥은 먹었어?']],
    ]);
    expect(llm.requests).toHaveLength(1);
    expect(llm.requests[0]!.model).toBe('pick');
    const { messages } = llm.requests[0]!;
    expect(messages[0]!.content).toContain('후보를 3개 쓴다');
    expect(messages[0]!.content).toContain('후보 3은 1줄');
    expect(messages[1]!.content).toContain('더 차갑게');
    expect(contents()).toEqual(['어제 어디 있었어?']);
  });

  it('고르면 첫 줄은 바로, 나머지는 입력 중 표시와 함께 올리고 생성 기록을 저장한다', async () => {
    const { desk, store, bridge, clock, records, roomId, personaId, contents } = await setup([
      three,
    ]);
    await desk.generate(roomId, personaId);
    const setId = (await desk.view(roomId, personaId)).sets[0]!.id;
    // 고른 후보는 사람이 입력 중이어도 끝까지 올린다.
    bridge.humanTyping = () => true;
    let firstLineAt = -1;
    const before = clock.now().getTime();
    const send = bridge.sendLine.bind(bridge);
    bridge.sendLine = async (...args) => {
      if (firstLineAt < 0) firstLineAt = clock.now().getTime();
      return send(...args);
    };
    await desk.pick(roomId, personaId, { setId, index: 0 }).finished;
    expect(firstLineAt).toBe(before);
    expect(contents()).toEqual(['어제 어디 있었어?', '됐어.', '네가 신경 쓸 일 아니야.']);
    expect(bridge.typingLog.filter(Boolean).length).toBeGreaterThan(0);

    const message = (await store.listMessages(roomId)).find((row) => row.content === '됐어.')!;
    expect(await store.getGeneration(message.id)).toMatchObject({
      prompt_version: 'pick-v2',
      scene_note: '밀어내기 속마음',
    });
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      outcome: 'picked',
      index: 0,
      edited_lines: null,
      stale: false,
    });
    expect(JSON.stringify(records)).not.toContain('어제 어디');
    expect((await desk.view(roomId, personaId)).used).toEqual({ set_id: setId, index: 0 });
    expect(() => desk.pick(roomId, personaId, { setId, index: 1 })).toThrow('이미 고른');
  });

  it('후보마다 정한 줄 수만큼 칸을 그려 준다', async () => {
    const { desk, llm, roomId, personaId } = await setup([three]);
    await desk.generate(roomId, personaId);
    const { content } = llm.requests[0]!.messages[0]!;
    expect(content).toContain('후보 1은 2줄, 후보 2은 2줄, 후보 3은 1줄');
    expect(content.match(/"lines": \["줄", "줄"\]/g)).toHaveLength(2);
    expect(content.match(/"lines": \["줄"\]/g)).toHaveLength(1);
  });

  it('다시 만들 때 이미 보여 준 줄이 든 후보는 버린다', async () => {
    const again = reply(
      ['밀어내기', ['됐어.', '들어가.']],
      ['농담', ['야간 수당이라도 줄래?']],
      ['침묵', ['......']],
    );
    const { desk, llm, roomId, personaId } = await setup([three, again]);
    await desk.generate(roomId, personaId);
    await desk.generate(roomId, personaId);
    const latest = (await desk.view(roomId, personaId)).sets[0]!;
    expect(latest.candidates.map((row) => row.stance)).toEqual(['농담', '침묵']);
    expect(llm.requests).toHaveLength(2);
    expect(llm.requests[1]!.messages[1]!.content).toContain('내용도 태도도 다르게');
  });

  it('마지막 말이 자기 말이면 답을 지어내지 말고 이어 말하게 한다', async () => {
    const { desk, llm, roomId, personaId } = await setup([three, three]);
    await desk.generate(roomId, personaId);
    const setId = (await desk.view(roomId, personaId)).sets[0]!.id;
    await desk.pick(roomId, personaId, { setId, index: 0 }).finished;
    await desk.generate(roomId, personaId);
    const [first, second] = llm.requests.map((request) => request.messages[1]!.content);
    expect(first).toContain('마지막 말에 반응하는 후보');
    expect(second).toContain('상대는 아직 답하지 않았다');
    expect(second).not.toContain('마지막 말에 반응하는 후보');
  });

  it('고쳐서 올리면 고친 줄을 기록하고, 다음에는 새 묶음부터 시작한다', async () => {
    const { desk, records, roomId, personaId, contents } = await setup([three, three]);
    await desk.generate(roomId, personaId);
    const setId = (await desk.view(roomId, personaId)).sets[0]!.id;
    await desk.pick(roomId, personaId, { setId, index: 1, lines: [' 잠이 안 와. ', '', '너는?'] })
      .finished;
    expect(contents().slice(1)).toEqual(['잠이 안 와.', '너는?']);
    expect(records[0]).toMatchObject({ index: 1, edited_lines: ['잠이 안 와.', '너는?'] });
    expect(desk.stats()).toEqual({ sets: 1, picked: 1, edited: 1 });
    await desk.generate(roomId, personaId);
    const view = await desk.view(roomId, personaId);
    expect(view.used).toBeNull();
    expect(view.sets).toHaveLength(1);
  });

  it('고르지 않고 다시 만들면 건너뜀으로 남기고, 이전 후보를 피하게 하며 계속 고를 수 있다', async () => {
    const other = reply(['비꼬기', ['걱정했어?']], ['털어놓기', ['배관이 샜어.']]);
    const { desk, llm, records, roomId, personaId, contents } = await setup([three, other]);
    await desk.generate(roomId, personaId);
    await desk.generate(roomId, personaId);
    expect(records.map((row) => row.outcome)).toEqual(['skipped']);
    expect(llm.requests[1]!.messages[1]!.content).toContain('됐어. / 네가 신경 쓸 일 아니야.');
    const view = await desk.view(roomId, personaId);
    expect(view.sets).toHaveLength(2);
    await desk.pick(roomId, personaId, { setId: view.sets[1]!.id, index: 2 }).finished;
    expect(contents().at(-1)).toBe('밥은 먹었어?');
  });

  it('만든 뒤 대화가 더 진행되면 낡았다고 알리고 기록한다', async () => {
    const { desk, bridge, records, roomId, personaId } = await setup([three]);
    await desk.generate(roomId, personaId);
    bridge.addHumanMessage('아니다, 됐어');
    const view = await desk.view(roomId, personaId);
    expect(view.stale).toBe(true);
    await desk.pick(roomId, personaId, { setId: view.sets[0]!.id, index: 2 }).finished;
    expect(records[0]!.stale).toBe(true);
  });

  it('문제 있는 후보는 통째로 버리고, 둘보다 적을 때만 한 번 더 부른다', async () => {
    const oneBad = reply(['가', ['엘르: 응?', '왜.']], ['나', ['응.']], ['다', ['아니.']]);
    const first = await setup([oneBad]);
    await first.desk.generate(first.roomId, first.personaId);
    expect(first.llm.requests).toHaveLength(1);
    expect((await first.desk.view(first.roomId, first.personaId)).sets[0]!.candidates).toHaveLength(
      2,
    );

    const twoBad = reply(['가', ['엘르: 응?']], ['나', ['응.']], ['다', ['응.']]);
    const second = await setup([twoBad, reply(['라', ['글쎄.']], ['마', ['몰라.']])]);
    await second.desk.generate(second.roomId, second.personaId);
    expect(second.llm.requests).toHaveLength(2);
    expect(
      (await second.desk.view(second.roomId, second.personaId)).sets[0]!.candidates.map(
        (row) => row.lines[0],
      ),
    ).toEqual(['응.', '글쎄.', '몰라.']);
  });

  it('생성 실패는 상태로 알리고 다시 만들 수 있다', async () => {
    const { desk, roomId, personaId } = await setup(['그냥 말', '그냥 말', three]);
    await desk.generate(roomId, personaId);
    expect(await desk.view(roomId, personaId)).toMatchObject({ state: 'failed', sets: [] });
    await desk.generate(roomId, personaId);
    expect((await desk.view(roomId, personaId)).state).toBe('ready');
  });

  it('한 줄도 못 올렸으면 다시 고를 수 있고, 일부가 올라갔으면 다시 올리지 못하게 한다', async () => {
    const { desk, bridge, roomId, personaId, contents } = await setup([three]);
    await desk.generate(roomId, personaId);
    const setId = (await desk.view(roomId, personaId)).sets[0]!.id;
    const send = bridge.sendLine.bind(bridge);
    let allowed = 0;
    bridge.sendLine = async (...args) => {
      if (allowed <= 0) throw new Error('연결 끊김');
      allowed -= 1;
      return send(...args);
    };
    await expect(desk.pick(roomId, personaId, { setId, index: 0 }).finished).rejects.toThrow(
      '연결',
    );
    expect((await desk.view(roomId, personaId)).used).toBeNull();
    allowed = 1;
    await expect(desk.pick(roomId, personaId, { setId, index: 0 }).finished).rejects.toThrow(
      '연결',
    );
    expect(contents().slice(1)).toEqual(['됐어.']);
    expect((await desk.view(roomId, personaId)).used).toEqual({ set_id: setId, index: 0 });
  });

  it('분당 줄 수를 넘으면 자르지 않고 거절한다', async () => {
    const { desk, roomId, personaId, contents } = await setup([three], 1);
    await desk.generate(roomId, personaId);
    const setId = (await desk.view(roomId, personaId)).sets[0]!.id;
    expect(() => desk.pick(roomId, personaId, { setId, index: 0 })).toThrow('1분 동안');
    await desk.pick(roomId, personaId, { setId, index: 1 }).finished;
    expect(contents().at(-1)).toBe('잠이 안 와서.');
  });

  it('올리는 도중 멈추면 남은 줄을 올리지 않는다', async () => {
    const { desk, bridge, runner, roomId, personaId, contents } = await setup([three]);
    await desk.generate(roomId, personaId);
    const setId = (await desk.view(roomId, personaId)).sets[0]!.id;
    const send = bridge.sendLine.bind(bridge);
    bridge.sendLine = async (...args) => {
      runner.stop(roomId);
      return send(...args);
    };
    await desk.pick(roomId, personaId, { setId, index: 0 }).finished;
    expect(contents().slice(1)).toEqual(['됐어.']);
  });

  it('줄 수를 섞고, 출력과 고친 줄을 확인한다', () => {
    expect(pickCandidateLineCounts(3, 3, () => 0.1)).toEqual([1, 1, 2]);
    expect(pickCandidateLineCounts(3, 3, () => 0.5)).toEqual([2, 2, 1]);
    expect(parseCandidatesOutput('{"candidates":[{"lines":"틀림"},{"lines":["네"]}]}')).toEqual([
      { stance: '', lines: ['네'], sceneNote: null, stateSuggestion: null },
    ]);
    expect(() => parseCandidatesOutput('{"candidates":[]}')).toThrow('후보가 없습니다');
    expect(() => cleanLines([' ', ''])).toThrow('비어');
    expect(() => cleanLines(Array(7).fill('네'))).toThrow('6줄');
    expect(() => cleanLines(['가'.repeat(501)])).toThrow('500자');
  });
});
