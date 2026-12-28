import { executeTurn, prepareTurn } from './service.js';
import type { PreparedTurn, TurnDeps, TurnResult } from './service.js';

export interface RunnerLimits {
  /** 한 방에서 차례 사이 최소 간격. */
  minGapMs: number;
  /** 1분에 올릴 수 있는 줄 수 (방마다). */
  linesPerMinute: number;
}

export const defaultLimits: RunnerLimits = { minGapMs: 3000, linesPerMinute: 20 };

/** 준비가 끝난 뒤 올리기 직전에 부른다. 이유 문자열을 돌려주면 올리지 않고 버린다 (D-028 4). */
export type BeforePost = (prepared: PreparedTurn) => Promise<string | null>;

export interface StartOptions {
  personaId?: string;
  beforePost?: BeforePost;
}

/** 준비한 차례를 올리지 않고 버렸을 때 start()의 약속이 돌려주는 값. */
export interface DiscardedTurn {
  discarded: string;
}

export type TurnStatus =
  | { state: 'idle' }
  | { state: 'preparing'; startedAt: string }
  | { state: 'posting'; startedAt: string; prepared: PreparedTurn }
  | { state: 'done'; finishedAt: string; result: TurnResult }
  | { state: 'discarded'; finishedAt: string; reason: string }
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

  busy(roomId: string): boolean {
    const state = this.status(roomId).state;
    return state === 'preparing' || state === 'posting';
  }

  /** 차례를 시작하고 끝날 때까지 기다리는 약속을 돌려준다. 시작할 수 없으면 바로 오류를 던진다. */
  start(roomId: string, personaId?: string): Promise<TurnResult>;
  start(roomId: string, options: StartOptions): Promise<TurnResult | DiscardedTurn>;
  start(roomId: string, arg?: string | StartOptions): Promise<TurnResult | DiscardedTurn> {
    const options: StartOptions = typeof arg === 'string' ? { personaId: arg } : (arg ?? {});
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
    return this.#run(roomId, options);
  }

  /**
   * 사람이 고른 후보를 올린다 (D-032). 사람이 누른 것이라 차례 사이 간격은 보지 않고,
   * 분당 줄 수를 넘으면 자르지 않고 거절한다.
   */
  post(roomId: string, prepared: PreparedTurn, onLine?: () => void): Promise<TurnResult> {
    if (this.busy(roomId)) throw new Error('이 방에서 이미 차례가 진행 중입니다.');
    const now = this.#now();
    const recent = (this.#postedAt.get(roomId) ?? []).filter((time) => now - time < 60_000);
    this.#postedAt.set(roomId, recent);
    if (recent.length + prepared.lines.length > this.#limits.linesPerMinute) {
      throw new Error('1분 동안 올릴 수 있는 줄 수를 넘었습니다. 잠시 뒤에 다시 시도해 주세요.');
    }
    this.#cancel.delete(roomId);
    this.#status.set(roomId, {
      state: 'posting',
      startedAt: new Date(now).toISOString(),
      prepared,
    });
    return this.#settle(roomId, () =>
      this.#execute(roomId, prepared, { picked: true, ...(onLine ? { onLine } : {}) }),
    );
  }

  #run(roomId: string, options: StartOptions): Promise<TurnResult | DiscardedTurn> {
    return this.#settle(roomId, () => this.#prepareAndExecute(roomId, options));
  }

  async #prepareAndExecute(
    roomId: string,
    options: StartOptions,
  ): Promise<TurnResult | DiscardedTurn> {
    const prepared = await prepareTurn(this.#deps, {
      roomId,
      ...(options.personaId ? { personaId: options.personaId } : {}),
    });
    const reason = this.#cancel.has(roomId)
      ? null
      : ((await options.beforePost?.(prepared)) ?? null);
    // beforePost가 기다리는 사이 멈춤을 눌렀을 수 있으므로 다시 본다.
    const discard = this.#cancel.has(roomId) ? '관리자가 멈춤' : reason;
    if (discard) {
      this.#status.set(roomId, {
        state: 'discarded',
        finishedAt: new Date(this.#now()).toISOString(),
        reason: discard,
      });
      return { discarded: discard };
    }
    const budget = this.#limits.linesPerMinute - (this.#postedAt.get(roomId)?.length ?? 0);
    if (prepared.lines.length > budget) prepared.lines = prepared.lines.slice(0, budget);
    this.#status.set(roomId, {
      state: 'posting',
      startedAt: new Date(this.#now()).toISOString(),
      prepared,
    });
    return this.#execute(roomId, prepared);
  }

  async #execute(
    roomId: string,
    prepared: PreparedTurn,
    options: { picked?: boolean; onLine?: () => void } = {},
  ): Promise<TurnResult> {
    const result = await executeTurn(this.#deps, prepared, {
      cancelled: () => this.#cancel.has(roomId),
      ...options,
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
  }

  /** 실패를 상태로 남기고, 끝난 시각과 멈춤 표시를 정리한다. */
  async #settle<T>(roomId: string, work: () => Promise<T>): Promise<T> {
    try {
      return await work();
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
