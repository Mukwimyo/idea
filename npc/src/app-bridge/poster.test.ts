import { describe, expect, it } from 'vitest';
import { FakeAppBridge, FakeClock } from './fake.js';
import { lineClientMessageId, uuidV5 } from './ids.js';
import { defaultPacing, lineGap, typingDuration } from './pacing.js';
import { postLines } from './poster.js';

const speaker = { characterId: 'char-미나', characterName: '미나' };

function setup() {
  const bridge = new FakeAppBridge();
  bridge.characters.push({ id: 'char-미나', name: '미나' });
  return { bridge, clock: new FakeClock() };
}

describe('pacing', () => {
  it('입력 중 시간은 글자 수에 비례하고 1.5~8초 안에 든다', () => {
    const mid = () => 0.5;
    expect(typingDuration('네.', defaultPacing, mid)).toBe(1500);
    expect(typingDuration('가'.repeat(20), defaultPacing, mid)).toBe(3200);
    expect(typingDuration('가'.repeat(200), defaultPacing, mid)).toBe(8000);
    expect(typingDuration('가'.repeat(20), defaultPacing, () => 0)).toBe(2560);
    expect(lineGap(defaultPacing, () => 0)).toBe(600);
    expect(lineGap(defaultPacing, () => 0.999999)).toBe(1500);
  });
});

describe('ids', () => {
  it('UUID v5는 같은 이름에 같은 값이고 형식이 맞다', () => {
    expect(uuidV5('a')).toBe(uuidV5('a'));
    expect(uuidV5('a')).not.toBe(uuidV5('b'));
    expect(lineClientMessageId('turn', 0)).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(uuidV5('www.example.com', '6ba7b810-9dad-11d1-80b4-00c04fd430c8')).toBe(
      '2ed6657d-e927-568b-95e1-2665a8aea6a2',
    );
  });
});

describe('postLines', () => {
  it('줄마다 입력 중 표시를 켜고 끄며 간격을 두고 올린다', async () => {
    const { bridge, clock } = setup();
    const saved: number[] = [];
    const result = await postLines({
      bridge,
      appRoomId: 'app-room',
      speaker,
      turnId: 't1',
      lines: ['(공구를 내려놓으며) 왔어요?', '마침 잘 왔네요.'],
      showTyping: true,
      pacing: defaultPacing,
      clock,
      random: () => 0.5,
      onPosted: async (index) => {
        saved.push(index);
      },
    });
    expect(result.stopped).toBeNull();
    expect(result.posted.map((row) => row.message.content)).toEqual([
      '(공구를 내려놓으며) 왔어요?',
      '마침 잘 왔네요.',
    ]);
    expect(saved).toEqual([0, 1]);
    expect(bridge.typingLog.map((row) => row?.characterName ?? null)).toEqual([
      '미나',
      null,
      '미나',
      null,
    ]);
    // 첫 줄 15자: 0.8 + 15×0.12 = 2.6초 → 0.5초씩 6번, 마지막 0.1초. 간격 1.05초.
    expect(clock.sleeps).toContain(1050);
  });

  it('긴 줄은 3초마다 입력 중 표시를 다시 켠다', async () => {
    const { bridge, clock } = setup();
    await postLines({
      bridge,
      appRoomId: 'app-room',
      speaker,
      turnId: 't2',
      lines: ['가'.repeat(60)],
      showTyping: true,
      pacing: defaultPacing,
      clock,
      random: () => 0.5,
    });
    // 8초 표시: 처음 켬 + 3초·6초에 다시 켬 + 끔
    expect(bridge.typingLog.filter((row) => row !== null)).toHaveLength(3);
    expect(bridge.typingLog.at(-1)).toBeNull();
  });

  it('사람이 입력을 시작하면 표시를 끄고 남은 줄을 멈춘다', async () => {
    const { bridge, clock } = setup();
    const start = clock.now().getTime();
    bridge.humanTyping = (now) => now.getTime() - start > 4000;
    const result = await postLines({
      bridge,
      appRoomId: 'app-room',
      speaker,
      turnId: 't3',
      lines: ['첫 줄이에요.', '두 번째 줄.', '세 번째 줄.'],
      showTyping: true,
      pacing: defaultPacing,
      clock,
      random: () => 0.5,
    });
    expect(result.posted).toHaveLength(1);
    expect(result.stopped).toEqual({ reason: 'human_typing', atIndex: 1 });
    expect(bridge.typingLog.at(-1)).toBeNull();
    expect(bridge.messages).toHaveLength(1);
  });

  it('사람이 이미 입력 중이면 아무것도 올리지 않는다', async () => {
    const { bridge, clock } = setup();
    bridge.humanTyping = () => true;
    const result = await postLines({
      bridge,
      appRoomId: 'app-room',
      speaker,
      turnId: 't4',
      lines: ['안녕.'],
      showTyping: true,
      pacing: defaultPacing,
      clock,
    });
    expect(result).toEqual({ posted: [], stopped: { reason: 'human_typing', atIndex: 0 } });
    expect(bridge.typingLog).toEqual([]);
  });

  it('입력 중 표시를 끈 방에서는 표시 없이 시간만 기다리고, 멈춤 요청을 따른다', async () => {
    const { bridge, clock } = setup();
    let stop = false;
    const result = await postLines({
      bridge,
      appRoomId: 'app-room',
      speaker,
      turnId: 't5',
      lines: ['하나.', '둘.'],
      showTyping: false,
      pacing: defaultPacing,
      clock,
      random: () => 0.5,
      cancelled: () => stop,
      onPosted: async () => {
        stop = true;
      },
    });
    expect(bridge.typingLog).toEqual([]);
    expect(result.stopped).toEqual({ reason: 'cancelled', atIndex: 1 });
    expect(clock.sleeps.reduce((a, b) => a + b, 0)).toBeGreaterThan(1500);
  });

  it('같은 차례를 다시 올려도 같은 client_message_id라 두 번 올라가지 않는다', async () => {
    const { bridge, clock } = setup();
    const input = {
      bridge,
      appRoomId: 'app-room',
      speaker,
      turnId: 't6',
      lines: ['한 번만.'],
      showTyping: true,
      pacing: defaultPacing,
      clock,
    };
    await postLines(input);
    await postLines(input);
    expect(bridge.messages).toHaveLength(1);
  });
});
