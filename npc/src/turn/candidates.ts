import { randomUUID } from 'node:crypto';
import { uuidV5 } from '../app-bridge/ids.js';
import type { TurnRunner } from './runner.js';
import { prepareCandidates } from './service.js';
import type { PreparedCandidates, PreparedTurn, TurnDeps, TurnResult } from './service.js';

/** 이전 묶음까지 합쳐 인물마다 보관하는 묶음 수. */
const KEEP_SETS = 5;
const MAX_LINES = 6;
const MAX_LINE_CHARS = 500;

/** 고른 기록 한 줄 (D-032 5). NPC 후보와 지시만 남기고 사람의 대화는 넣지 않는다. */
export interface PickRecord {
  at: string;
  room_id: string;
  persona_id: string;
  set_id: string;
  prompt_version: string;
  model: string;
  /** picked: 골랐다. skipped: 고르지 않고 다시 만들었다. */
  outcome: 'picked' | 'skipped';
  note: string | null;
  candidates: { stance: string; lines: string[] }[];
  index: number | null;
  /** 고쳐서 올렸으면 고친 줄. */
  edited_lines: string[] | null;
  /** 올릴 때 이미 낡은 후보였는지. 확인하지 못했으면 null. */
  stale: boolean | null;
}

export interface CandidateSetView {
  id: string;
  created_at: string;
  note: string | null;
  candidates: { stance: string; lines: string[]; scene_note: string | null }[];
}

export interface CandidateView {
  state: 'empty' | 'generating' | 'ready' | 'failed';
  error: string | null;
  /** 새 묶음부터. */
  sets: CandidateSetView[];
  /** 이미 올린 후보. 있으면 새로 만들기 전에는 더 고를 수 없다. */
  used: { set_id: string; index: number } | null;
  /** 가장 새 묶음을 만든 뒤 대화가 더 진행됐는지. */
  stale: boolean;
}

export interface PickStats {
  sets: number;
  picked: number;
  edited: number;
}

interface CandidateSet {
  id: string;
  createdAt: string;
  note: string | null;
  prepared: PreparedCandidates;
  skipped: boolean;
}

interface Entry {
  generating: boolean;
  error: string | null;
  sets: CandidateSet[];
  used: { set_id: string; index: number } | null;
}

export class CandidateError extends Error {}

/** 고친 줄을 다듬고 확인한다. */
export function cleanLines(lines: string[]): string[] {
  const cleaned = lines.map((line) => line.trim()).filter(Boolean);
  if (cleaned.length === 0) throw new CandidateError('올릴 대사가 비어 있습니다.');
  if (cleaned.length > MAX_LINES) {
    throw new CandidateError(`한 번에 ${MAX_LINES}줄까지 올릴 수 있습니다.`);
  }
  if (cleaned.some((line) => [...line].length > MAX_LINE_CHARS)) {
    throw new CandidateError(`한 줄은 ${MAX_LINE_CHARS}자까지 쓸 수 있습니다.`);
  }
  return cleaned;
}

export function summarizePicks(records: PickRecord[]): PickStats {
  const picked = records.filter((row) => row.outcome === 'picked');
  return {
    sets: records.length,
    picked: picked.length,
    edited: picked.filter((row) => row.edited_lines !== null).length,
  };
}

/**
 * 대사 후보를 만들고, 보관하고, 고른 것을 올린다 (D-032).
 * 후보는 메모리에만 두므로 서버를 다시 켜면 사라진다.
 */
export class CandidateDesk {
  readonly #deps: TurnDeps;
  readonly #runner: TurnRunner;
  readonly #entries = new Map<string, Entry>();
  readonly #busyRooms = new Set<string>();
  readonly #records: PickRecord[];
  readonly #onRecord: (record: PickRecord) => void;

  constructor(
    deps: TurnDeps,
    runner: TurnRunner,
    options: { records?: PickRecord[]; onRecord?: (record: PickRecord) => void } = {},
  ) {
    this.#deps = deps;
    this.#runner = runner;
    this.#records = [...(options.records ?? [])];
    this.#onRecord = options.onRecord ?? (() => {});
  }

  stats(): PickStats {
    return summarizePicks(this.#records);
  }

  async view(roomId: string, personaId: string): Promise<CandidateView> {
    const entry = this.#entry(roomId, personaId);
    const latest = entry.sets[0];
    return {
      state: entry.generating ? 'generating' : entry.error ? 'failed' : latest ? 'ready' : 'empty',
      error: entry.error,
      sets: entry.sets.map((set) => ({
        id: set.id,
        created_at: set.createdAt,
        note: set.note,
        candidates: set.prepared.candidates.map(({ stance, prepared }) => ({
          stance,
          lines: prepared.lines,
          scene_note: prepared.sceneNote,
        })),
      })),
      used: entry.used,
      stale:
        latest !== undefined && !entry.used && !entry.generating
          ? ((await this.#isStale(latest)) ?? false)
          : false,
    };
  }

  /** 새 묶음을 만든다. 시작할 수 없으면 바로 오류를 던진다. */
  generate(roomId: string, personaId: string, note?: string): Promise<void> {
    if (this.#busyRooms.has(roomId)) {
      throw new CandidateError('이 방의 후보를 이미 만들고 있습니다.');
    }
    if (this.#runner.busy(roomId)) {
      throw new CandidateError('대사를 올리는 중입니다. 끝난 뒤에 다시 만들어 주세요.');
    }
    const entry = this.#entry(roomId, personaId);
    const latest = entry.sets[0];
    if (entry.used) {
      entry.sets = [];
      entry.used = null;
    } else if (latest && !latest.skipped) {
      latest.skipped = true;
      this.#record(latest, personaId, { outcome: 'skipped' });
    }
    entry.generating = true;
    entry.error = null;
    this.#busyRooms.add(roomId);
    return this.#generate(roomId, personaId, entry, note?.trim() || null);
  }

  async #generate(roomId: string, personaId: string, entry: Entry, note: string | null) {
    try {
      const avoid = entry.sets
        .slice(0, 2)
        .flatMap((set) => set.prepared.candidates.map((row) => row.prepared.lines));
      const prepared = await prepareCandidates(this.#deps, {
        roomId,
        personaId,
        ...(note ? { note } : {}),
        ...(avoid.length > 0 ? { avoid } : {}),
      });
      entry.sets.unshift({
        id: randomUUID(),
        createdAt: this.#now(),
        note,
        prepared,
        skipped: false,
      });
      entry.sets.length = Math.min(entry.sets.length, KEEP_SETS);
    } catch (error) {
      entry.error = error instanceof Error ? error.message : String(error);
    } finally {
      entry.generating = false;
      this.#busyRooms.delete(roomId);
    }
  }

  /**
   * 고른 후보를 올리기 시작한다. 올리기가 끝나면 풀리는 약속을 담아 돌려준다.
   * 한 줄도 올리지 못했으면 다시 고를 수 있게 되돌린다.
   */
  pick(
    roomId: string,
    personaId: string,
    choice: { setId: string; index: number; lines?: string[] },
  ): { finished: Promise<TurnResult> } {
    const entry = this.#entry(roomId, personaId);
    if (this.#busyRooms.has(roomId)) {
      throw new CandidateError('후보를 만드는 중입니다. 끝난 뒤에 골라 주세요.');
    }
    if (entry.used) throw new CandidateError('이미 고른 후보입니다. 새로 만들어 주세요.');
    const set = entry.sets.find((row) => row.id === choice.setId);
    const original = set?.prepared.candidates[choice.index]?.prepared;
    if (!set || !original) throw new CandidateError('후보를 찾을 수 없습니다. 새로 만들어 주세요.');

    const lines = cleanLines(choice.lines ?? original.lines);
    const edited = lines.join('\n') !== original.lines.join('\n');
    // 응답을 못 받아 같은 내용을 다시 올려도 앱에 겹치지 않도록 내용에서 turnId를 정한다.
    const prepared: PreparedTurn = {
      ...original,
      lines,
      ...(edited ? { turnId: uuidV5(`${original.turnId}:${lines.join('\n')}`) } : {}),
    };
    // 낡았는지는 우리 줄이 올라가기 전에 확인해야 한다.
    const staleCheck = this.#isStale(set);
    entry.used = { set_id: set.id, index: choice.index };
    let postedLines = 0;
    let posting: Promise<TurnResult>;
    try {
      posting = this.#runner.post(roomId, prepared, () => {
        postedLines += 1;
      });
    } catch (error) {
      entry.used = null;
      throw error;
    }
    // 멈추거나 실패해도 한 줄이라도 올라갔으면 고른 것으로 남긴다.
    const finished = posting.finally(async () => {
      if (postedLines === 0) {
        entry.used = null;
        return;
      }
      this.#record(set, personaId, {
        outcome: 'picked',
        index: choice.index,
        edited_lines: edited ? lines : null,
        stale: await staleCheck,
      });
    });
    return { finished };
  }

  #entry(roomId: string, personaId: string): Entry {
    const key = `${roomId}:${personaId}`;
    let entry = this.#entries.get(key);
    if (!entry) {
      entry = { generating: false, error: null, sets: [], used: null };
      this.#entries.set(key, entry);
    }
    return entry;
  }

  async #isStale(set: CandidateSet): Promise<boolean | null> {
    const { room } = set.prepared.candidates[0]!.prepared;
    try {
      const newer = await this.#deps.bridge.listMessagesAfter(
        room.app_room_id!,
        set.prepared.baseSequence,
        1,
      );
      return newer.length > 0;
    } catch {
      return null;
    }
  }

  #now(): string {
    return (this.#deps.now ?? (() => new Date()))().toISOString();
  }

  #record(
    set: CandidateSet,
    personaId: string,
    result: Pick<PickRecord, 'outcome'> &
      Partial<Pick<PickRecord, 'index' | 'edited_lines' | 'stale'>>,
  ) {
    const first = set.prepared.candidates[0]!.prepared;
    const record: PickRecord = {
      at: this.#now(),
      room_id: first.room.id,
      persona_id: personaId,
      set_id: set.id,
      prompt_version: first.generation.prompt_version ?? '',
      model: first.generation.model,
      note: set.note,
      candidates: set.prepared.candidates.map(({ stance, prepared }) => ({
        stance,
        lines: prepared.lines,
      })),
      index: null,
      edited_lines: null,
      stale: null,
      ...result,
    };
    this.#records.push(record);
    this.#onRecord(record);
  }
}
