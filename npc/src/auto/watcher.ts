import type { Clock } from '../app-bridge/poster.js';
import { realClock } from '../app-bridge/poster.js';
import type { AppBridge, AppMessage } from '../app-bridge/types.js';
import type { NpcStore } from '../store/types.js';
import type { TurnRunner } from '../turn/runner.js';
import type { AutoConfig } from './config.js';
import { isCalled, isHumanLine, pickAutoSpeaker, quietThreshold } from './decide.js';
import type { CastName } from './decide.js';

/** 사람이 조용해졌다가 다시 입력을 시작하기까지 (D-028 3). 시간 값만 남긴다. */
export interface TimingRecord {
  at: string;
  quiet_ms: number;
  called: boolean;
}

export type AutoPhase =
  | { phase: 'off' }
  | { phase: 'idle' }
  | { phase: 'typing' }
  | { phase: 'quiet'; remaining_ms: number; called: boolean }
  | { phase: 'turn' }
  | { phase: 'limited'; reason: string }
  | { phase: 'error'; reason: string };

export interface AutoStatus {
  on: boolean;
  state: AutoPhase;
  turns_last_hour: number;
  last_error: string | null;
}

export interface TimingStats {
  count: number;
  p50: number | null;
  p75: number | null;
  p90: number | null;
  /** 조용함 기준보다 짧게 쉬고 다시 입력한 비율 = 끼어들 뻔한 비율. */
  early_called: number | null;
  early_other: number | null;
}

interface RoomState {
  roomId: string;
  appRoomId: string;
  cursor: bigint;
  pending: AppMessage[];
  lastHumanAt: number | null;
  lastTypingAt: number | null;
  typing: boolean;
  showTyping: boolean;
  roomCheckedAt: number;
  turnTimes: number[];
  inFlight: boolean;
  state: AutoPhase;
  lastError: string | null;
}

export interface AutoWatcherDeps {
  store: NpcStore;
  bridge: AppBridge;
  runner: TurnRunner;
  config: AutoConfig;
  clock?: Clock;
  timings?: TimingRecord[];
  onTiming?: (record: TimingRecord) => void;
}

const HOUR = 3_600_000;
const ROOM_REFRESH_MS = 10_000;

function percentile(sorted: number[], ratio: number): number | null {
  if (sorted.length === 0) return null;
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * ratio))]!;
}

/**
 * 자동 차례 (D-028): 켜진 방을 읽어 사람이 말하고 조용해지면 차례를 부른다.
 * 켜짐 상태는 저장하지 않는다(서버를 다시 켜면 모두 꺼짐).
 */
export class AutoWatcher {
  readonly #deps: AutoWatcherDeps;
  readonly #clock: Clock;
  readonly #rooms = new Map<string, RoomState>();
  readonly #timings: TimingRecord[];
  #running = false;

  constructor(deps: AutoWatcherDeps) {
    this.#deps = deps;
    this.#clock = deps.clock ?? realClock;
    this.#timings = [...(deps.timings ?? [])];
  }

  /** 켠 뒤 들어온 사람 메시지부터 답한다 (D-028 6). */
  async enable(roomId: string): Promise<AutoStatus> {
    const existing = this.#rooms.get(roomId);
    if (existing) return this.status(roomId);
    const room = await this.#deps.store.getRoom(roomId);
    if (!room) throw new Error('대화방을 찾을 수 없습니다.');
    if (!room.app_room_id) throw new Error('앱 방에 연결되지 않은 대화방입니다.');
    const appRoom = await this.#deps.bridge.getRoom(room.app_room_id);
    if (!appRoom) throw new Error('봇이 이 앱 방의 멤버가 아닙니다.');
    const latest = await this.#deps.bridge.listRecentMessages(room.app_room_id, 1);
    this.#rooms.set(roomId, {
      roomId,
      appRoomId: room.app_room_id,
      cursor: latest.at(-1)?.sequence_no ?? 0n,
      pending: [],
      lastHumanAt: null,
      lastTypingAt: null,
      typing: false,
      showTyping: appRoom.show_typing_indicator,
      roomCheckedAt: this.#now(),
      turnTimes: [],
      inFlight: false,
      state: { phase: 'idle' },
      lastError: null,
    });
    return this.status(roomId);
  }

  disable(roomId: string): AutoStatus {
    this.#rooms.delete(roomId);
    return this.status(roomId);
  }

  /** 모든 방의 자동 차례를 끄고 진행 중인 차례를 멈춘다 (D-028 6 전체 멈춤). */
  stopAll(): number {
    const count = this.#rooms.size;
    for (const roomId of this.#rooms.keys()) this.#deps.runner.stop(roomId);
    this.#rooms.clear();
    return count;
  }

  enabledRooms(): string[] {
    return [...this.#rooms.keys()];
  }

  status(roomId: string): AutoStatus {
    const room = this.#rooms.get(roomId);
    if (!room) return { on: false, state: { phase: 'off' }, turns_last_hour: 0, last_error: null };
    const now = this.#now();
    return {
      on: true,
      state: room.state,
      turns_last_hour: room.turnTimes.filter((time) => now - time < HOUR).length,
      last_error: room.lastError,
    };
  }

  stats(): TimingStats {
    const sorted = this.#timings.map((row) => row.quiet_ms).sort((a, b) => a - b);
    const early = (called: boolean, limit: number) => {
      const rows = this.#timings.filter((row) => row.called === called);
      return rows.length === 0
        ? null
        : rows.filter((row) => row.quiet_ms < limit).length / rows.length;
    };
    return {
      count: sorted.length,
      p50: percentile(sorted, 0.5),
      p75: percentile(sorted, 0.75),
      p90: percentile(sorted, 0.9),
      early_called: early(true, this.#deps.config.quietCalledMs),
      early_other: early(false, this.#deps.config.quietOtherMs),
    };
  }

  /** 켜진 방을 config.pollMs마다 읽는다. stop()까지 돈다. */
  async run(): Promise<void> {
    if (this.#running) return;
    this.#running = true;
    while (this.#running) {
      for (const roomId of [...this.#rooms.keys()]) await this.tick(roomId);
      await this.#clock.sleep(this.#deps.config.pollMs);
    }
  }

  stop(): void {
    this.#running = false;
  }

  /** 한 방을 한 번 읽고 판단한다. 시험에서는 직접 부른다. */
  async tick(roomId: string): Promise<void> {
    const room = this.#rooms.get(roomId);
    if (!room || room.inFlight) return;
    try {
      await this.#step(room);
    } catch (error) {
      room.state = {
        phase: 'error',
        reason: error instanceof Error ? error.message : String(error),
      };
    }
  }

  #now(): number {
    return this.#clock.now().getTime();
  }

  async #step(room: RoomState): Promise<void> {
    const { bridge, config, runner } = this.#deps;
    const now = this.#now();
    const fresh = await bridge.listMessagesAfter(room.appRoomId, room.cursor, 200);
    for (const message of fresh) {
      room.cursor = message.sequence_no;
      if (message.user_id === bridge.botUserId) {
        // NPC가 말했다(자동이든 수동이든): 그 앞의 사람 말에는 답한 것으로 본다.
        room.pending = [];
      } else if (isHumanLine(message, bridge.botUserId)) {
        room.pending.push(message);
        room.lastHumanAt = now;
      }
    }

    if (now - room.roomCheckedAt >= ROOM_REFRESH_MS) {
      const appRoom = await bridge.getRoom(room.appRoomId);
      if (!appRoom) throw new Error('봇이 이 앱 방의 멤버가 아닙니다.');
      room.showTyping = appRoom.show_typing_indicator;
      room.roomCheckedAt = now;
    }

    const cast = await this.#castNames(room.roomId);
    const called = isCalled(room.pending, cast);
    const quietStart = Math.max(room.lastHumanAt ?? 0, room.lastTypingAt ?? 0);
    const typing = room.showTyping
      ? await bridge.othersTyping(room.appRoomId, new Date(now))
      : false;
    if (typing) {
      if (!room.typing && room.pending.length > 0 && quietStart > 0) {
        this.#record({ at: new Date(now).toISOString(), quiet_ms: now - quietStart, called });
      }
      room.typing = true;
      room.lastTypingAt = now;
      room.state = { phase: 'typing' };
      return;
    }
    room.typing = false;

    if (room.pending.length === 0) {
      room.state = { phase: 'idle' };
      return;
    }
    const remaining = quietThreshold(config, called, room.showTyping) - (now - quietStart);
    if (remaining > 0) {
      room.state = { phase: 'quiet', remaining_ms: remaining, called };
      return;
    }
    room.turnTimes = room.turnTimes.filter((time) => now - time < HOUR);
    if (room.turnTimes.length >= config.turnsPerHour) {
      room.state = { phase: 'limited', reason: '한 시간 자동 차례 상한에 걸렸습니다.' };
      return;
    }
    if (runner.busy(room.roomId)) {
      room.state = { phase: 'turn' };
      return;
    }

    const personaId = pickAutoSpeaker(room.pending, cast, await this.#lastNpcSpeaker(room.roomId));
    let turn;
    try {
      turn = runner.start(room.roomId, {
        ...(personaId ? { personaId } : {}),
        beforePost: async (prepared) => this.#beforePost(room, prepared.room.last_synced_sequence),
      });
    } catch (error) {
      room.state = {
        phase: 'limited',
        reason: error instanceof Error ? error.message : String(error),
      };
      return;
    }
    room.inFlight = true;
    room.turnTimes.push(now);
    room.state = { phase: 'turn' };
    turn
      .then(() => {
        room.lastError = null;
      })
      .catch((error: unknown) => {
        // 같은 말에 실패를 되풀이하지 않도록 다음 사람 말을 기다린다.
        room.pending = [];
        room.lastError = error instanceof Error ? error.message : String(error);
      })
      .finally(() => {
        room.inFlight = false;
      });
  }

  /** 준비 중 새 사람 말이 왔으면 버리고, 입력 중이면 기다린다 (D-028 4). */
  async #beforePost(room: RoomState, preparedSequence: bigint): Promise<string | null> {
    const { bridge, config } = this.#deps;
    let waited = 0;
    for (;;) {
      const newer = await bridge.listMessagesAfter(room.appRoomId, preparedSequence, 50);
      if (newer.some((message) => isHumanLine(message, bridge.botUserId))) {
        return '준비하는 사이 새 메시지가 왔습니다.';
      }
      if (!room.showTyping || !(await bridge.othersTyping(room.appRoomId, this.#clock.now()))) {
        return null;
      }
      if (waited >= config.maxTypingWaitMs) return '사람이 계속 입력하고 있습니다.';
      await this.#clock.sleep(config.pollMs);
      waited += config.pollMs;
    }
  }

  #record(record: TimingRecord): void {
    this.#timings.push(record);
    this.#deps.onTiming?.(record);
  }

  async #castNames(roomId: string): Promise<CastName[]> {
    const participants = await this.#deps.store.listParticipants(roomId);
    return participants.flatMap((row) =>
      row.persona && row.left_at === null
        ? [
            {
              personaId: row.persona_id!,
              names: [
                row.persona.version.profile.name,
                ...(row.persona.version.profile.aliases ?? []),
              ],
            },
          ]
        : [],
    );
  }

  async #lastNpcSpeaker(roomId: string): Promise<string | undefined> {
    const participants = await this.#deps.store.listParticipants(roomId);
    const npcByParticipant = new Map(
      participants.flatMap((row) => (row.persona_id ? [[row.id, row.persona_id] as const] : [])),
    );
    const messages = await this.#deps.store.listMessages(roomId);
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const personaId = npcByParticipant.get(messages[index]!.participant_id);
      if (personaId) return personaId;
    }
    return undefined;
  }
}
