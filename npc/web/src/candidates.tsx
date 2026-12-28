import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { getApi, postApi } from './api.js';
import type { CandidateSet, CandidateView, CastMember, PickStats, TurnSummary } from './api.js';
import { ErrorLine, useAction } from './shared.js';

/** 후보를 누른 뒤 올리기까지 되돌릴 수 있는 시간. */
const UNDO_MS = 1500;

interface Choice {
  setId: string;
  index: number;
  lines: string[];
  edited: boolean;
}

function CandidateCard({
  candidate,
  disabled,
  used,
  onPick,
}: {
  candidate: CandidateSet['candidates'][number];
  disabled: boolean;
  used: boolean;
  onPick: (lines: string[], edited: boolean) => void;
}) {
  const [draft, setDraft] = useState<string>();
  const stance = candidate.stance || '후보';

  if (draft !== undefined) {
    const lines = draft
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    return (
      <li className="candidate editing">
        <label className="stacked">
          {stance} · 줄을 바꾸면 말풍선이 나뉩니다
          <textarea
            rows={Math.max(3, draft.split('\n').length)}
            value={draft}
            autoFocus
            onChange={(event) => setDraft(event.currentTarget.value)}
          />
        </label>
        <div className="inline-form">
          <button
            type="button"
            disabled={disabled || lines.length === 0}
            onClick={() => {
              onPick(lines, true);
              setDraft(undefined);
            }}
          >
            고친 대사 올리기
          </button>
          <button type="button" className="secondary" onClick={() => setDraft(undefined)}>
            취소
          </button>
        </div>
      </li>
    );
  }
  return (
    <li className="candidate" data-used={used || undefined}>
      <button
        type="button"
        className="candidate-pick"
        disabled={disabled}
        onClick={() => onPick(candidate.lines, false)}
      >
        <span className="muted">
          {stance}
          {used && ' · 올림'}
        </span>
        {candidate.lines.map((line, index) => (
          <span key={index}>{line}</span>
        ))}
      </button>
      <button
        type="button"
        className="secondary"
        disabled={disabled}
        aria-label={`${stance} 후보 고치기`}
        onClick={() => setDraft(candidate.lines.join('\n'))}
      >
        고치기
      </button>
    </li>
  );
}

/** NPC 대사 후보를 만들고 골라 올린다 (D-032 시험판). */
export function CandidatePanel({
  roomId,
  cast,
  turn,
  onTurnChange,
}: {
  roomId: string;
  cast: CastMember[];
  turn: TurnSummary | null;
  onTurnChange: () => void;
}) {
  const [slug, setSlug] = useState<string>();
  const [view, setView] = useState<CandidateView>();
  const [stats, setStats] = useState<PickStats>();
  const [note, setNote] = useState('');
  const [pending, setPending] = useState<Choice>();
  const { error, busy, run } = useAction();
  const undoTimer = useRef<number>(undefined);
  const member = cast.find((row) => row.slug === slug);
  const posting = turn?.state === 'posting' || turn?.state === 'preparing';

  const load = useCallback(
    async (target: string, signal: AbortSignal) => {
      const next = await getApi<CandidateView>(
        `rooms/${roomId}/candidates?persona_slug=${encodeURIComponent(target)}`,
        signal,
      );
      if (!signal.aborted) setView(next);
    },
    [roomId],
  );

  // 만드는 동안은 1초, 후보를 보는 동안은 3초마다 상태(낡았는지)를 다시 읽는다.
  const state = view?.state;
  useEffect(() => {
    if (!slug) return;
    const controller = new AbortController();
    const timer = window.setInterval(
      () => {
        if (!document.hidden) load(slug, controller.signal).catch(() => {});
      },
      state === 'generating' ? 1000 : 3000,
    );
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [slug, state, load]);

  // 새 묶음이 나오거나 하나를 올리면 기록이 바뀐다.
  const usedSet = view?.used?.set_id;
  const newestSet = view?.sets[0]?.id;
  useEffect(() => {
    const controller = new AbortController();
    getApi<PickStats>('candidates/stats', controller.signal)
      .then(setStats)
      .catch(() => {});
    return () => controller.abort();
  }, [usedSet, newestSet, posting]);

  useEffect(() => () => window.clearTimeout(undoTimer.current), []);

  async function generate(target: string, withNote = '') {
    await run(async () => {
      setView(
        await postApi<CandidateView>(`rooms/${roomId}/candidates`, {
          persona_slug: target,
          note: withNote.trim() || undefined,
        }),
      );
      setNote('');
    });
  }

  async function open(target: string) {
    if (target === slug) return;
    setSlug(target);
    setView(undefined);
    await run(async () => {
      const current = await getApi<CandidateView>(
        `rooms/${roomId}/candidates?persona_slug=${encodeURIComponent(target)}`,
        new AbortController().signal,
      );
      setView(current);
      if (current.state === 'empty' || current.used) await generate(target);
    });
  }

  function choose(choice: Choice) {
    if (!slug) return;
    setPending(choice);
    undoTimer.current = window.setTimeout(() => {
      setPending(undefined);
      void run(async () => {
        setView(
          await postApi<CandidateView>(`rooms/${roomId}/candidates/pick`, {
            persona_slug: slug,
            set_id: choice.setId,
            index: choice.index,
            ...(choice.edited ? { lines: choice.lines } : {}),
          }),
        );
        onTurnChange();
      });
    }, UNDO_MS);
  }

  function undo() {
    window.clearTimeout(undoTimer.current);
    setPending(undefined);
  }

  const generating = state === 'generating';
  const locked = busy || generating || posting || pending !== undefined;
  const [latest, ...older] = view?.sets ?? [];
  const cards = (set: CandidateSet) => (
    <ul className="candidates">
      {set.candidates.map((candidate, index) => (
        <CandidateCard
          key={`${set.id}:${index}`}
          candidate={candidate}
          disabled={locked || Boolean(view?.used)}
          used={view?.used?.set_id === set.id && view.used.index === index}
          onPick={(lines, edited) => choose({ setId: set.id, index, lines, edited })}
        />
      ))}
    </ul>
  );

  return (
    <section className="panel">
      <h2>대사 후보</h2>
      <p className="muted">
        인물을 누르면 후보를 만듭니다. 마음에 드는 후보를 누르면 앱 방에 올라갑니다.
      </p>
      <div className="inline-form">
        {cast.map((row) => (
          <button
            key={row.slug}
            type="button"
            className={row.slug === slug ? undefined : 'secondary'}
            aria-pressed={row.slug === slug}
            disabled={busy || pending !== undefined}
            onClick={() => void open(row.slug)}
          >
            {row.name}
          </button>
        ))}
      </div>

      {member && (
        <>
          {generating && <p role="status">{member.name}의 대사를 떠올리는 중…</p>}
          {view?.state === 'failed' && <ErrorLine error={view.error ?? undefined} />}
          {view?.stale && !generating && (
            <p role="status" className="notice">
              후보를 만든 뒤 대화가 더 진행됐습니다. 다시 만드는 게 좋습니다.
            </p>
          )}
          {latest && !generating && (
            <div className={view?.stale ? 'stale' : undefined}>{cards(latest)}</div>
          )}
          {pending && (
            <p role="status" className="notice candidate-undo">
              {member.name}의 대사를 올립니다.
              <button type="button" className="secondary" onClick={undo}>
                취소
              </button>
            </p>
          )}
          {turn?.state === 'posting' && (
            <p role="status" className="notice candidate-undo">
              {turn.speaker}의 대사를 올리는 중입니다.
              <button
                type="button"
                className="secondary"
                onClick={() =>
                  void run(() => postApi(`rooms/${roomId}/turn/stop`)).then(onTurnChange)
                }
              >
                멈춤
              </button>
            </p>
          )}
          <form
            className="inline-form"
            onSubmit={(event: FormEvent) => {
              event.preventDefault();
              if (slug) void generate(slug, note);
            }}
          >
            <label className="grow">
              이번 후보에만 줄 지시 (선택)
              <input
                value={note}
                maxLength={500}
                placeholder="예: 더 차갑게"
                onChange={(event) => setNote(event.currentTarget.value)}
              />
            </label>
            <button type="submit" disabled={locked}>
              {latest ? '다시 만들기' : '만들기'}
            </button>
          </form>
          {older.length > 0 && !generating && (
            <details>
              <summary>이전 후보 {older.length}묶음</summary>
              {older.map((set) => (
                <div key={set.id}>{cards(set)}</div>
              ))}
            </details>
          )}
        </>
      )}
      <ErrorLine error={error} />
      {stats && stats.sets > 0 && (
        <p className="muted">
          지금까지 {stats.sets}묶음 중 {stats.picked}묶음에서 골랐고, 그중 {stats.edited}번은 고쳐서
          올렸습니다.
        </p>
      )}
    </section>
  );
}
