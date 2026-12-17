import { describe, expect, it } from 'vitest';
import type { AppMessage } from '../app-bridge/types.js';
import { defaultAutoConfig, loadAutoConfig } from './config.js';
import { isCalled, isHumanLine, pickAutoSpeaker, quietThreshold } from './decide.js';

const message = (content: string, extra: Partial<AppMessage> = {}): AppMessage => ({
  id: content,
  room_id: 'r',
  user_id: 'human',
  character_id: 'c',
  character_name: '엘르',
  type: 'chat',
  content,
  sequence_no: 1n,
  created_at: '',
  ...extra,
});

const cast = [
  { personaId: 'mina', names: ['미나', '미나쨩'] },
  { personaId: 'baru', names: ['바루'] },
];

describe('자동 차례 판단', () => {
  it('사람의 대사·나레이션만 센다', () => {
    expect(isHumanLine(message('안녕'), 'bot')).toBe(true);
    expect(isHumanLine(message('불이 꺼진다', { type: 'narration' }), 'bot')).toBe(true);
    expect(isHumanLine(message('왔어?', { user_id: 'bot' }), 'bot')).toBe(false);
    expect(isHumanLine(message('입장', { type: 'member_joined' }), 'bot')).toBe(false);
    expect(isHumanLine(message('  '), 'bot')).toBe(false);
  });

  it('이름·다른 이름이 묶음 어디에든 있거나 마지막 말이 물음표로 끝나면 불린 것으로 본다', () => {
    expect(isCalled([], cast)).toBe(false);
    expect(isCalled([message('바루 있어'), message('응')], cast)).toBe(true);
    expect(isCalled([message('그래서？ ')], cast)).toBe(true);
    expect(isCalled([message('뭐야?'), message('아니다')], cast)).toBe(false);
    expect(isCalled([message('파도가 세네')], cast)).toBe(false);
  });

  it('조용함 기준은 불림·입력 신호 여부로 정한다', () => {
    expect(quietThreshold(defaultAutoConfig, true, true)).toBe(8000);
    expect(quietThreshold(defaultAutoConfig, false, true)).toBe(20000);
    expect(quietThreshold(defaultAutoConfig, true, false)).toBe(15000);
    expect(quietThreshold(defaultAutoConfig, false, false)).toBe(30000);
  });

  it('마지막으로 불린 NPC → 최근에 말한 NPC → 기본 순서로 고른다', () => {
    expect(pickAutoSpeaker([message('미나랑 바루')], cast, undefined)).toBe('baru');
    expect(pickAutoSpeaker([message('바루'), message('미나쨩!')], cast, undefined)).toBe('mina');
    expect(pickAutoSpeaker([message('그래서')], cast, 'baru')).toBe('baru');
    expect(pickAutoSpeaker([message('그래서')], cast, 'left')).toBeUndefined();
    expect(pickAutoSpeaker([message('그래서')], cast, undefined)).toBeUndefined();
  });

  it('설정 값은 환경 변수로 바꾸고 잘못된 값은 거부한다', () => {
    expect(loadAutoConfig({})).toEqual(defaultAutoConfig);
    expect(loadAutoConfig({ NPC_AUTO_QUIET_CALLED_MS: '5000' }).quietCalledMs).toBe(5000);
    expect(() => loadAutoConfig({ NPC_AUTO_TURNS_PER_HOUR: '0' })).toThrow();
  });
});
