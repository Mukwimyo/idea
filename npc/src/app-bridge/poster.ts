import { lineClientMessageId } from './ids.js';
import { lineGap, typingDuration } from './pacing.js';
import type { PacingConfig, Random } from './pacing.js';
import type { AppBridge, AppMessage, TypingTarget } from './types.js';

export interface Clock {
  now(): Date;
  sleep(ms: number): Promise<void>;
}

export const realClock: Clock = {
  now: () => new Date(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

export type StopReason = 'human_typing' | 'cancelled';

export interface PostResult {
  posted: { index: number; message: AppMessage }[];
  /** 멈췄으면 그 이유와 올리지 못한 첫 줄 번호. */
  stopped: { reason: StopReason; atIndex: number } | null;
}

export interface PostLinesInput {
  bridge: AppBridge;
  appRoomId: string;
  speaker: TypingTarget;
  /** 이 차례를 가리키는 고유 ID. 줄마다 client_message_id를 만든다. */
  turnId: string;
  lines: string[];
  showTyping: boolean;
  pacing: PacingConfig;
  clock?: Clock;
  random?: Random;
  /** true를 돌려주면 남은 줄을 멈춘다 (관리자 "멈춤"). */
  cancelled?: () => boolean;
  /** 사람이 고른 후보다 (D-032): 첫 줄은 바로 올리고, 사람이 입력해도 끝까지 올린다. */
  picked?: boolean;
  /** 한 줄을 올린 직후 부른다 (저장용). 실패하면 남은 줄을 멈추고 오류를 던진다. */
  onPosted?: (index: number, message: AppMessage) => Promise<void>;
}

/**
 * 준비한 줄을 D-024 규칙으로 올린다: 입력 중 표시 → 기다림 → 올림 → 간격.
 * 사람이 입력을 시작하면(D-021 결정 2) 표시를 끄고 남은 줄을 멈춘다.
 */
export async function postLines(input: PostLinesInput): Promise<PostResult> {
  const { bridge, appRoomId, speaker, lines, pacing } = input;
  const clock = input.clock ?? realClock;
  const random = input.random ?? Math.random;
  const posted: PostResult['posted'] = [];
  let typingOn = false;

  const stopCheck = async (): Promise<StopReason | null> => {
    if (input.cancelled?.()) return 'cancelled';
    if (!input.picked && (await bridge.othersTyping(appRoomId, clock.now()))) return 'human_typing';
    return null;
  };
  const typingOff = async () => {
    if (!typingOn) return;
    typingOn = false;
    await bridge.setTyping(appRoomId, null, null);
  };
  const typingOnNow = async () => {
    if (!input.showTyping) return;
    typingOn = true;
    await bridge.setTyping(
      appRoomId,
      speaker,
      new Date(clock.now().getTime() + pacing.typingTtlMs),
    );
  };

  try {
    for (let index = 0; index < lines.length; index += 1) {
      const content = lines[index]!;
      let reason = await stopCheck();
      if (reason) return { posted, stopped: { reason, atIndex: index } };

      const immediate = input.picked === true && index === 0;
      if (!immediate) await typingOnNow();
      // 입력 중 시간 동안 사람 입력을 살핀다. 표시는 typingRefreshMs마다 다시 켠다.
      let remaining = immediate ? 0 : typingDuration(content, pacing, random);
      let sinceRefresh = 0;
      while (remaining > 0) {
        const step = Math.min(pacing.pollMs, remaining);
        await clock.sleep(step);
        remaining -= step;
        sinceRefresh += step;
        reason = await stopCheck();
        if (reason) {
          await typingOff();
          return { posted, stopped: { reason, atIndex: index } };
        }
        if (sinceRefresh >= pacing.typingRefreshMs && remaining > 0) {
          sinceRefresh = 0;
          await typingOnNow();
        }
      }

      const message = await bridge.sendLine(
        appRoomId,
        speaker.characterId,
        content,
        lineClientMessageId(input.turnId, index),
      );
      posted.push({ index, message });
      await typingOff();
      await input.onPosted?.(index, message);
      if (index < lines.length - 1) await clock.sleep(lineGap(pacing, random));
    }
    return { posted, stopped: null };
  } finally {
    await typingOff().catch(() => {});
  }
}
