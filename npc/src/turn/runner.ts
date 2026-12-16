import { executeTurn, prepareTurn } from './service.js';
import type { PreparedTurn, TurnDeps, TurnResult } from './service.js';

export interface RunnerLimits {
  /** 한 방에서 차례 사이 최소 간격. */
  minGapMs: number;
  /** 1분에 올릴 수 있는 줄 수 (방마다). */
  linesPerMinute: number;
}

export const defaultLimits: RunnerLimits = { minGapMs: 3000, linesPerMinute: 20 };

export type TurnStatus =
  | { state: 'idle' }
  | { state: 'preparing'; startedAt: string }
  | { state: 'posting'; startedAt: string; prepared: PreparedTurn }
  | { state: 'done'; finishedAt: string; result: TurnResult }
  | { state: 'failed'; finishedAt: string; error: string };

/**
 * 관리자 페이지의 "차례 생성"을 처리한다 (D-026 5 과다 호출 제한).
 * 한 방에 동시에 한 차례만, 차례 사이 최소 간격, 분당 줄 수 상한.
 */
export class TurnRunner {
  readonly #deps: TurnDeps;
  readonly #limits: RunnerLimits;
  readonly #now: () => number;
  readonly #status = new Map<string, TurnStatus>();
  readonly #lastFinished = new Map<string, number>();
  readonly #postedAt = new Map<string, number[]>();
  readonly #cancel = new Set<string>();

  constructor(deps: TurnDeps, limits: RunnerLimits = defaultLimits, now = () => Date.now()) {
    this.#deps = deps;
    this.#limits = limits;
    this.#now = now;
  }

  status(roomId: string): TurnStatus {
    return this.#status.get(roomId) ?? { state: 'idle' };
  }

  /** 남은 줄을 멈춘다. 진행 중인 차례가 없으면 false. */
  stop(roomId: string): boolean {
    const state = this.status(roomId).state;
    if (state !== 'preparing' && state !== 'posting') return false;
    this.#cancel.add(roomId);
    return true;
  }

  /** 차례를 시작하고 끝날 때까지 기다리는 약속을 돌려준다. 시작할 수 없으면 바로 오류를 던진다. */
  start(roomId: string, personaId?: string): Promise<TurnResult> {
    const state = this.status(roomId).state;
    if (state === 'preparing' || state === 'posting') {
      throw new Error('이 방에서 이미 차례가 진행 중입니다.');
    }
    const now = this.#now();
    const last = this.#lastFinished.get(roomId);
    if (last !== undefined && now - last < this.#limits.minGapMs) {
      throw new Error('차례 사이에 잠시 기다려 주세요.');
    }
    const recent = (this.#postedAt.get(roomId) ?? []).filter((time) => now - time < 60_000);
    this.#postedAt.set(roomId, recent);
    if (recent.length >= this.#limits.linesPerMinute) {
      throw new Error('1분 동안 올릴 수 있는 줄 수를 넘었습니다. 잠시 뒤에 다시 시도해 주세요.');
    }
    this.#cancel.delete(roomId);
    this.#status.set(roomId, { state: 'preparing', startedAt: new Date(now).toISOString() });
    return this.#run(roomId, personaId);
  }

  async #run(roomId: string, personaId?: string): Promise<TurnResult> {
    try {
      const prepared = await prepareTurn(this.#deps, {
        roomId,
        ...(personaId ? { personaId } : {}),
      });
      const budget = this.#limits.linesPerMinute - (this.#postedAt.get(roomId)?.length ?? 0);
      if (prepared.lines.length > budget) prepared.lines = prepared.lines.slice(0, budget);
      this.#status.set(roomId, {
        state: 'posting',
        startedAt: new Date(this.#now()).toISOString(),
        prepared,
      });
      const result = await executeTurn(this.#deps, prepared, {
        cancelled: () => this.#cancel.has(roomId),
      });
      const posted = this.#postedAt.get(roomId) ?? [];
      for (let i = 0; i < result.post.posted.length; i += 1) posted.push(this.#now());
      this.#postedAt.set(roomId, posted);
      this.#status.set(roomId, {
        state: 'done',
        finishedAt: new Date(this.#now()).toISOString(),
        result,
      });
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.#status.set(roomId, {
        state: 'failed',
        finishedAt: new Date(this.#now()).toISOString(),
        error: message,
      });
      throw error;
    } finally {
      this.#lastFinished.set(roomId, this.#now());
      this.#cancel.delete(roomId);
    }
  }
}
