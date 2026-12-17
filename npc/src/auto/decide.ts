import type { AppMessage } from '../app-bridge/types.js';
import type { AutoConfig } from './config.js';

/** 자동 차례에서 말할 수 있는 NPC. */
export interface CastName {
  personaId: string;
  names: string[];
}

/** 사람의 대사·나레이션만 차례 판단에 쓴다 (D-028 2-2). */
export function isHumanLine(message: AppMessage, botUserId: string): boolean {
  return (
    message.user_id !== botUserId &&
    (message.type === 'chat' || message.type === 'narration') &&
    message.content.trim().length > 0
  );
}

function mentions(content: string, cast: CastName[]): { personaId: string; at: number }[] {
  return cast.flatMap((member) =>
    member.names
      .filter((name) => name.trim().length > 0)
      .map((name) => ({ personaId: member.personaId, at: content.lastIndexOf(name) }))
      .filter((hit) => hit.at >= 0),
  );
}

/** 사람 메시지 묶음에서 NPC를 불렀는지: 이름·다른 이름이 있거나 마지막 메시지가 물음표로 끝남. */
export function isCalled(pending: AppMessage[], cast: CastName[]): boolean {
  if (pending.length === 0) return false;
  if (/[?？]\s*$/.test(pending.at(-1)!.content)) return true;
  return pending.some((message) => mentions(message.content, cast).length > 0);
}

/** 조용히 기다릴 시간 (D-028 2-4). */
export function quietThreshold(config: AutoConfig, called: boolean, typingSignal: boolean): number {
  if (typingSignal) return called ? config.quietCalledMs : config.quietOtherMs;
  return called ? config.quietCalledBlindMs : config.quietOtherBlindMs;
}

/**
 * 말할 NPC (D-028 5): ① 묶음에서 마지막으로 이름이 불린 NPC ② 가장 최근에 말한 NPC.
 * 둘 다 없으면 undefined를 돌려주고 차례 서비스의 기본(가장 오래 말 안 한 NPC)에 맡긴다.
 */
export function pickAutoSpeaker(
  pending: AppMessage[],
  cast: CastName[],
  lastNpcSpeaker: string | undefined,
): string | undefined {
  for (let index = pending.length - 1; index >= 0; index -= 1) {
    const hits = mentions(pending[index]!.content, cast).sort((a, b) => b.at - a.at);
    if (hits[0]) return hits[0].personaId;
  }
  if (lastNpcSpeaker && cast.some((member) => member.personaId === lastNpcSpeaker)) {
    return lastNpcSpeaker;
  }
  return undefined;
}
