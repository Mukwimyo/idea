import type { MessageId, Rating } from '../store/types.js';

export type ChatCommand =
  | { kind: 'empty' }
  | { kind: 'quit' }
  | { kind: 'remember' }
  | { kind: 'message'; content: string }
  | { kind: 'next'; count: number }
  | { kind: 'who'; name: string }
  | { kind: 'leave'; name: string }
  | { kind: 'memory'; name: string }
  | { kind: 'join'; slug: string }
  | { kind: 'rate'; id?: MessageId; verdict: Rating['verdict']; reason: string };

export function parseChatCommand(line: string): ChatCommand {
  const input = line.trim();
  if (!input) return { kind: 'empty' };
  if (!input.startsWith('/')) return { kind: 'message', content: input };
  const command = input.split(/\s+/, 1)[0] ?? '';
  const argument = input.slice(command.length).trim();
  switch (command) {
    case '/next': {
      if (!argument) return { kind: 'next', count: 1 };
      if (!/^(?:[1-9]|10)$/.test(argument)) throw new Error('/next 횟수는 1부터 10까지입니다.');
      return { kind: 'next', count: Number(argument) };
    }
    case '/who':
    case '/leave':
    case '/memory':
      if (!argument) throw new Error(`${command} 뒤에 이름을 입력해 주세요.`);
      if (command === '/who') return { kind: 'who', name: argument };
      if (command === '/leave') return { kind: 'leave', name: argument };
      return { kind: 'memory', name: argument };
    case '/join':
      if (!/^[a-z0-9][a-z0-9_-]*$/.test(argument)) {
        throw new Error('/join 뒤에 인물 slug를 입력해 주세요.');
      }
      return { kind: 'join', slug: argument };
    case '/rate': {
      const [, number, verdict, reason] = /^(?:(\d+)\s+)?(good|bad)\s+(.+)$/s.exec(argument) ?? [];
      if ((verdict !== 'good' && verdict !== 'bad') || !reason) {
        throw new Error('사용법은 /rate [번호] good|bad <사유> 입니다.');
      }
      if (!number) return { kind: 'rate', verdict, reason };
      const id = BigInt(number);
      if (id < 1n || id > 9_223_372_036_854_775_807n) {
        throw new Error('발화 번호가 유효한 범위를 벗어났습니다.');
      }
      return { kind: 'rate', id, verdict, reason };
    }
    case '/quit':
    case '/remember':
      if (argument) throw new Error(`${command}에는 인수를 입력하지 않습니다.`);
      return command === '/quit' ? { kind: 'quit' } : { kind: 'remember' };
    default:
      throw new Error('알 수 없는 대화 명령입니다.');
  }
}
