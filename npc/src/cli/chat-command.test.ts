import { describe, expect, it } from 'vitest';
import { parseChatCommand } from './chat-command.js';
import type { ChatCommand } from './chat-command.js';

describe('대화 명령 해석', () => {
  it.each<[string, ChatCommand]>([
    ['   ', { kind: 'empty' }],
    [' 안녕하세요. ', { kind: 'message', content: '안녕하세요.' }],
    ['/next', { kind: 'next', count: 1 }],
    ['/next 10', { kind: 'next', count: 10 }],
    ['/who  윤 해온', { kind: 'who', name: '윤 해온' }],
    ['/leave 등대지기', { kind: 'leave', name: '등대지기' }],
    ['/memory 윤 해온', { kind: 'memory', name: '윤 해온' }],
    ['/remember', { kind: 'remember' }],
    ['/join yun-haeon', { kind: 'join', slug: 'yun-haeon' }],
    ['/quit', { kind: 'quit' }],
    [
      '/rate good 말투가  자연스러움',
      { kind: 'rate', verdict: 'good', reason: '말투가  자연스러움' },
    ],
    [
      '/rate 9007199254740993 bad 말투가 어색함',
      {
        kind: 'rate',
        id: 9007199254740993n,
        verdict: 'bad',
        reason: '말투가 어색함',
      },
    ],
  ])('%s', (line, expected) => {
    expect(parseChatCommand(line)).toEqual(expected);
  });

  it.each([
    '/next 0',
    '/next 11',
    '/next 1.5',
    '/next 1 2',
    '/who',
    '/leave',
    '/memory',
    '/remember 지금',
    '/join a b',
    '/rate good',
    '/rate 3 maybe 사유',
    '/rate 0 good 사유',
    '/rate 9223372036854775808 good 사유',
    '/quit 지금',
    '/unknown',
  ])('%s 오류', (line) => {
    expect(() => parseChatCommand(line)).toThrow(/[가-힣]/);
  });
});
