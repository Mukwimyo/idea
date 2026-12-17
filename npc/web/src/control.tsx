import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { getApi, postApi } from './api.js';
import type {
  AppRoomRow,
  AutoStatus,
  TimingStats,
  CastMember,
  Directive,
  PersonaCard,
  RoomControl as RoomControlData,
  TurnSummary,
  World,
} from './api.js';
import { roomPath, Timestamp } from './shared.js';

function useAction() {
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const run = useCallback(async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(undefined);
    try {
      await action();
      return true;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '요청을 처리할 수 없습니다.');
      return false;
    } finally {
      setBusy(false);
    }
  }, []);
  return { error, busy, run };
}

function ErrorLine({ error }: { error?: string | undefined }) {
  return error ? (
    <p role="alert" className="notice error">
      {error}
    </p>
  ) : null;
}

function usePersonas() {
  const [personas, setPersonas] = useState<PersonaCard[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    getApi<PersonaCard[]>('personas', controller.signal)
      .then(setPersonas)
      .catch(() => {});
    return () => controller.abort();
  }, []);
  return personas;
}

/** 대화방 목록 위: 봇이 들어간 앱 방과 초대 코드 입장 (D-026 6 "연결된 방"). */
export function AppRoomsPanel() {
  const personas = usePersonas();
  const [rooms, setRooms] = useState<AppRoomRow[]>();
  const [unavailable, setUnavailable] = useState<string>();
  const [inviteCode, setInviteCode] = useState('');
  const [slug, setSlug] = useState('');
  const { error, busy, run } = useAction();

  const load = useCallback(() => {
    const controller = new AbortController();
    getApi<AppRoomRow[]>('app/rooms', controller.signal)
      .then((rows) => {
        setRooms(rows);
        setUnavailable(undefined);
      })
      .catch((caught: unknown) =>
        setUnavailable(caught instanceof Error ? caught.message : '앱에 연결할 수 없습니다.'),
      );
    return () => controller.abort();
  }, []);
  useEffect(load, [load]);

  async function join(event: FormEvent) {
    event.preventDefault();
    const done = await run(() =>
      postApi('app/rooms', { invite_code: inviteCode, persona_slug: slug || personas[0]?.slug }),
    );
    if (done) {
      setInviteCode('');
      load();
    }
  }

  return (
    <section className="panel">
      <h2>역극 앱 연결</h2>
      {unavailable ? (
        <p className="muted">{unavailable}</p>
      ) : (
        <>
          {rooms && rooms.length > 0 ? (
            <ul className="plain-list">
              {rooms.map((room) => (
                <li key={room.id}>
                  {room.npc_room_id ? (
                    <a href={roomPath(room.npc_room_id)}>{room.name}</a>
                  ) : (
                    <strong>{room.name}</strong>
                  )}
                  {!room.show_typing_indicator && (
                    <span className="muted"> · 입력 중 표시 꺼짐</span>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">봇이 들어간 앱 방이 없습니다.</p>
          )}
          <form className="inline-form" onSubmit={join}>
            <label>
              초대 코드
              <input
                value={inviteCode}
                onChange={(event) => setInviteCode(event.currentTarget.value)}
                required
              />
            </label>
            <label>
              먼저 들어갈 인물
              <select value={slug} onChange={(event) => setSlug(event.currentTarget.value)}>
                {personas.map((persona) => (
                  <option key={persona.slug} value={persona.slug}>
                    {persona.name}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" disabled={busy || personas.length === 0}>
              봇 입장
            </button>
          </form>
          <ErrorLine error={error} />
        </>
      )}
    </section>
  );
}

function autoLabel(auto: AutoStatus): string {
  const state = auto.state;
  switch (state.phase) {
    case 'off':
      return '꺼짐';
    case 'idle':
      return '사람이 말하길 기다리는 중';
    case 'typing':
      return '사람이 입력 중이라 기다리는 중';
    case 'quiet':
      return `조용해지길 기다리는 중 · ${Math.ceil(state.remaining_ms / 1000)}초 남음${state.called ? ' (불림)' : ''}`;
    case 'turn':
      return '차례 진행 중';
    case 'limited':
    case 'error':
      return state.reason;
  }
}

function seconds(ms: number | null): string {
  return ms === null ? '-' : `${(ms / 1000).toFixed(1)}초`;
}

function percent(ratio: number | null): string {
  return ratio === null ? '-' : `${Math.round(ratio * 100)}%`;
}

/** 자동 차례 시간 기록 (D-028 3). */
function AutoStats() {
  const [stats, setStats] = useState<TimingStats>();
  useEffect(() => {
    const controller = new AbortController();
    getApi<TimingStats>('auto/stats', controller.signal)
      .then(setStats)
      .catch(() => {});
    return () => controller.abort();
  }, []);
  if (!stats || stats.count === 0) {
    return <p className="muted">아직 쉬었다가 다시 입력한 기록이 없습니다.</p>;
  }
  return (
    <p className="muted">
      쉬었다가 다시 입력하기까지 {stats.count}회 · 중앙값 {seconds(stats.p50)} · 75%{' '}
      {seconds(stats.p75)} · 90% {seconds(stats.p90)} · 끼어들 뻔한 비율: 불렀을 때{' '}
      {percent(stats.early_called)}, 그 밖 {percent(stats.early_other)}
    </p>
  );
}

const stopLabels: Record<string, string> = {
  human_typing: '사람이 입력을 시작해 멈춤',
  cancelled: '관리자가 멈춤',
};

function TurnStatus({ turn }: { turn: TurnSummary }) {
  if (turn.state === 'idle') return <p className="muted">아직 차례를 만들지 않았습니다.</p>;
  if (turn.state === 'preparing') return <p role="status">차례를 만드는 중…</p>;
  if (turn.state === 'discarded') {
    return <p className="muted">준비한 차례를 올리지 않고 버렸습니다: {turn.reason}</p>;
  }
  if (turn.state === 'failed') {
    return (
      <p role="alert" className="notice error">
        {turn.error}
      </p>
    );
  }
  return (
    <div className="turn-status">
      <p role="status">
        {turn.speaker} · {turn.state === 'posting' ? '올리는 중' : '끝남'} · {turn.planned_lines}줄
        계획
        {turn.attempts > 1 && ' · 다시 생성함'}
        {turn.prompt_version && ` · ${turn.prompt_version}`}
        {turn.stopped && ` · ${stopLabels[turn.stopped.reason] ?? turn.stopped.reason}`}
      </p>
      <ol className="turn-lines">
        {turn.lines.map((line, index) => (
          <li key={index}>{line}</li>
        ))}
      </ol>
      {turn.scene_note && (
        <p className="muted">
          <strong>연출 메모</strong> {turn.scene_note}
        </p>
      )}
      {turn.state_suggestion && (
        <p className="muted">
          <strong>상태 변화 제안</strong> {JSON.stringify(turn.state_suggestion)}
        </p>
      )}
      {turn.problems.length > 0 && (
        <p className="muted">
          <strong>형식 검사</strong> {turn.problems.map((problem) => problem.detail).join(', ')}
        </p>
      )}
    </div>
  );
}

function SceneStateEditor({
  roomId,
  member,
  onSaved,
}: {
  roomId: string;
  member: CastMember;
  onSaved: () => void;
}) {
  const [mood, setMood] = useState(member.scene_state.mood ?? '');
  const [fatigue, setFatigue] = useState(String(member.scene_state.fatigue ?? ''));
  const [reveal, setReveal] = useState(String(member.scene_state.reveal_stage ?? ''));
  const { error, busy, run } = useAction();

  async function save(event: FormEvent) {
    event.preventDefault();
    const state = {
      ...(mood.trim() ? { mood: mood.trim() } : {}),
      ...(fatigue ? { fatigue: Number(fatigue) } : {}),
      ...(reveal ? { reveal_stage: Number(reveal) } : {}),
    };
    if (
      await run(() =>
        postApi(`rooms/${roomId}/scene-state`, { participant_id: member.participant_id, state }),
      )
    ) {
      onSaved();
    }
  }

  return (
    <form className="inline-form" onSubmit={save}>
      <strong>{member.name}</strong>
      <label>
        기분
        <input value={mood} onChange={(event) => setMood(event.currentTarget.value)} />
      </label>
      <label>
        피로
        <select value={fatigue} onChange={(event) => setFatigue(event.currentTarget.value)}>
          <option value="">-</option>
          {[1, 2, 3, 4, 5].map((value) => (
            <option key={value}>{value}</option>
          ))}
        </select>
      </label>
      <label>
        속 공개
        <input
          type="number"
          min={0}
          value={reveal}
          onChange={(event) => setReveal(event.currentTarget.value)}
        />
      </label>
      <button type="submit" disabled={busy}>
        저장
      </button>
      <button
        type="button"
        className="secondary"
        disabled={busy}
        onClick={() =>
          void run(() => postApi(`rooms/${roomId}/cast/${member.participant_id}`)).then(
            (done) => done && onSaved(),
          )
        }
      >
        내보내기
      </button>
      <ErrorLine error={error} />
    </form>
  );
}

function Directives({ roomId, cast }: { roomId: string; cast: CastMember[] }) {
  const [items, setItems] = useState<Directive[]>([]);
  const [content, setContent] = useState('');
  const [slug, setSlug] = useState('');
  const { error, busy, run } = useAction();
  const load = useCallback(() => {
    const controller = new AbortController();
    getApi<Directive[]>(`rooms/${roomId}/directives`, controller.signal)
      .then(setItems)
      .catch(() => {});
    return () => controller.abort();
  }, [roomId]);
  useEffect(load, [load]);

  async function add(event: FormEvent) {
    event.preventDefault();
    if (
      await run(() =>
        postApi(`rooms/${roomId}/directives`, { content, persona_slug: slug || undefined }),
      )
    ) {
      setContent('');
      load();
    }
  }

  return (
    <section className="panel">
      <h2>연출 지시</h2>
      <p className="muted">채팅에 나오지 않습니다. NPC가 몇 차례 안에 자연스럽게 따릅니다.</p>
      {items.length > 0 && (
        <ul className="plain-list">
          {items.map((item) => (
            <li key={item.id}>
              {item.content}{' '}
              <span className="muted">
                · {item.author} · <Timestamp value={item.created_at} />
              </span>{' '}
              <button
                type="button"
                className="secondary"
                onClick={() => void run(() => postApi(`directives/${item.id}/resolve`)).then(load)}
              >
                해결
              </button>
            </li>
          ))}
        </ul>
      )}
      <form className="inline-form" onSubmit={add}>
        <label>
          대상
          <select value={slug} onChange={(event) => setSlug(event.currentTarget.value)}>
            <option value="">방 전체</option>
            {cast.map((member) => (
              <option key={member.slug} value={member.slug}>
                {member.name}
              </option>
            ))}
          </select>
        </label>
        <label className="grow">
          지시
          <input
            value={content}
            onChange={(event) => setContent(event.currentTarget.value)}
            required
          />
        </label>
        <button type="submit" disabled={busy}>
          추가
        </button>
      </form>
      <ErrorLine error={error} />
    </section>
  );
}

/** 대화방 화면의 진행 패널 (D-026 6 "배치·진행·지시"). */
export function RoomControl({ roomId }: { roomId: string }) {
  const personas = usePersonas();
  const [worlds, setWorlds] = useState<World[]>([]);
  const [data, setData] = useState<RoomControlData>();
  const [speaker, setSpeaker] = useState('');
  const [addSlug, setAddSlug] = useState('');
  const [setting, setSetting] = useState<string>();
  const { error, busy, run } = useAction();

  const load = useCallback(async () => {
    const controller = new AbortController();
    const next = await getApi<RoomControlData>(`rooms/${roomId}/control`, controller.signal);
    setData(next);
    setSetting((previous) => previous ?? next.room.setting);
  }, [roomId]);

  useEffect(() => {
    void load().catch(() => {});
    const controller = new AbortController();
    getApi<World[]>('worlds', controller.signal)
      .then(setWorlds)
      .catch(() => {});
    return () => controller.abort();
  }, [load]);

  // 차례가 진행 중이면 1초마다 상태를 다시 읽는다.
  const active = data?.turn?.state === 'preparing' || data?.turn?.state === 'posting';
  const watching = data?.auto?.on === true;
  useEffect(() => {
    if (!active && !watching) return;
    const timer = window.setInterval(() => void load().catch(() => {}), 1000);
    return () => window.clearInterval(timer);
  }, [active, watching, load]);

  if (!data) return null;
  const castSlugs = new Set(data.cast.map((member) => member.slug));

  return (
    <>
      <section className="panel">
        <div className="section-heading">
          <h2>진행</h2>
          <span className="status">
            {data.room.app_room_id ? '앱 방 연결됨' : '앱 방 연결 안 됨'}
          </span>
        </div>
        {!data.features.turn && (
          <p className="muted">
            차례 생성이 꺼져 있습니다. ANTHROPIC_API_KEY와 앱 연결 설정이 필요합니다.
          </p>
        )}
        <div className="inline-form">
          <label>
            말할 인물
            <select value={speaker} onChange={(event) => setSpeaker(event.currentTarget.value)}>
              <option value="">자동 (최근에 말 안 한 인물)</option>
              {data.cast.map((member) => (
                <option key={member.slug} value={member.slug}>
                  {member.name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={busy || active || !data.features.turn || data.cast.length === 0}
            onClick={() =>
              void run(() =>
                postApi(`rooms/${roomId}/turn`, { persona_slug: speaker || undefined }),
              ).then(() => load())
            }
          >
            차례 생성
          </button>
          <button
            type="button"
            className="secondary"
            disabled={!active}
            onClick={() => void run(() => postApi(`rooms/${roomId}/turn/stop`)).then(() => load())}
          >
            멈춤
          </button>
          <button
            type="button"
            className="secondary"
            disabled={busy || !data.features.app || !data.room.app_room_id}
            onClick={() => void run(() => postApi(`rooms/${roomId}/sync`))}
          >
            앱 메시지 가져오기
          </button>
        </div>
        {data.turn && <TurnStatus turn={data.turn} />}
        {data.auto && (
          <div className="inline-form">
            <label className="toggle">
              <input
                type="checkbox"
                checked={data.auto.on}
                disabled={busy || !data.room.app_room_id}
                onChange={(event) => {
                  const on = event.currentTarget.checked;
                  void run(() => postApi(`rooms/${roomId}/auto`, { on })).then(() => load());
                }}
              />
              자동 차례
            </label>
            <span role="status" className="muted">
              {autoLabel(data.auto)}
              {data.auto.on && ` · 최근 1시간 ${data.auto.turns_last_hour}회`}
            </span>
            <button
              type="button"
              className="danger"
              disabled={busy}
              onClick={() => void run(() => postApi('auto/stop-all')).then(() => load())}
            >
              전체 멈춤
            </button>
            {data.auto.last_error && (
              <span className="notice error">지난 자동 차례 실패: {data.auto.last_error}</span>
            )}
          </div>
        )}
        {data.auto?.on && <AutoStats />}
        <ErrorLine error={error} />
      </section>

      <section className="panel">
        <h2>배치와 상태값</h2>
        {data.cast.length === 0 && <p className="muted">배치된 NPC가 없습니다.</p>}
        {data.cast.map((member) => (
          <SceneStateEditor
            key={member.participant_id}
            roomId={roomId}
            member={member}
            onSaved={() => void load()}
          />
        ))}
        <div className="inline-form">
          <label>
            인물 추가
            <select value={addSlug} onChange={(event) => setAddSlug(event.currentTarget.value)}>
              <option value="">고르기</option>
              {personas
                .filter((persona) => !castSlugs.has(persona.slug))
                .map((persona) => (
                  <option key={persona.slug} value={persona.slug}>
                    {persona.name}
                  </option>
                ))}
            </select>
          </label>
          <button
            type="button"
            disabled={busy || !addSlug}
            onClick={() =>
              void run(() => postApi(`rooms/${roomId}/cast`, { persona_slug: addSlug })).then(
                (done) => {
                  if (done) setAddSlug('');
                  return load();
                },
              )
            }
          >
            배치
          </button>
        </div>
      </section>

      <section className="panel">
        <h2>방 설정</h2>
        <div className="inline-form">
          <label>
            세계관 그룹
            <select
              value={data.room.world_id ?? ''}
              onChange={(event) => {
                const worldId = event.currentTarget.value || null;
                void run(() => postApi(`rooms/${roomId}/world`, { world_id: worldId })).then(() =>
                  load(),
                );
              }}
            >
              <option value="">없음</option>
              {worlds.map((world) => (
                <option key={world.id} value={world.id}>
                  {world.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="stacked">
          이 방의 설정 (세계선, 달라진 말투·상황)
          <textarea
            rows={3}
            value={setting ?? ''}
            onChange={(event) => setSetting(event.currentTarget.value)}
          />
        </label>
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void run(() => postApi(`rooms/${roomId}/setting`, { setting: setting ?? '' }))
          }
        >
          설정 저장
        </button>
        {data.room.app_room_id && (
          <button
            type="button"
            className="danger"
            disabled={busy}
            onClick={() => {
              if (window.confirm('봇을 이 앱 방에서 내보낼까요?')) {
                void run(() => postApi(`rooms/${roomId}/leave-app`)).then(() => load());
              }
            }}
          >
            봇 방 나가기
          </button>
        )}
      </section>

      <Directives roomId={roomId} cast={data.cast} />
    </>
  );
}

const causes = [
  ['', '원인 (선택)'],
  ['format', '형식'],
  ['habit', '버릇'],
  ['persona', '인물'],
  ['fact', '사실'],
  ['flow', '흐름'],
] as const;

/** NPC 대사 옆 좋음/나쁨 (D-022 1). */
export function RatingButtons({ messageId }: { messageId: string }) {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState<'good' | 'bad'>();
  const [reason, setReason] = useState('');
  const [cause, setCause] = useState('');
  const { error, busy, run } = useAction();

  async function rate(verdict: 'good' | 'bad') {
    const done = await run(() =>
      postApi(`messages/${messageId}/ratings`, { verdict, reason, cause: cause || undefined }),
    );
    if (done) {
      setSaved(verdict);
      setOpen(false);
    }
  }

  if (saved) return <span className="muted">{saved === 'good' ? '좋음' : '나쁨'} 남김</span>;
  return (
    <span className="rating">
      <button type="button" className="secondary" disabled={busy} onClick={() => void rate('good')}>
        좋음
      </button>
      <button type="button" className="secondary" disabled={busy} onClick={() => setOpen(!open)}>
        나쁨…
      </button>
      {open && (
        <span className="inline-form">
          <input
            placeholder="사유 한 줄"
            value={reason}
            onChange={(event) => setReason(event.currentTarget.value)}
          />
          <select value={cause} onChange={(event) => setCause(event.currentTarget.value)}>
            {causes.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <button type="button" disabled={busy} onClick={() => void rate('bad')}>
            나쁨 남기기
          </button>
        </span>
      )}
      <ErrorLine error={error} />
    </span>
  );
}

/** 세계관 그룹 (D-025). */
export function WorldsPage() {
  const personas = usePersonas();
  const [worlds, setWorlds] = useState<World[]>([]);
  const [slug, setSlug] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [assign, setAssign] = useState({ persona: '', world: '' });
  const [message, setMessage] = useState<string>();
  const { error, busy, run } = useAction();

  const load = useCallback(() => {
    const controller = new AbortController();
    getApi<World[]>('worlds', controller.signal)
      .then(setWorlds)
      .catch(() => {});
    return () => controller.abort();
  }, []);
  useEffect(load, [load]);

  async function create(event: FormEvent) {
    event.preventDefault();
    if (await run(() => postApi('worlds', { slug, name, description }))) {
      setSlug('');
      setName('');
      setDescription('');
      load();
    }
  }

  return (
    <>
      <h1>세계관 그룹</h1>
      <p className="summary muted">
        같은 정사(인물·지식)를 쓰는 방을 묶습니다. 기억은 방마다 따로 둡니다.
      </p>
      <section className="panel">
        {worlds.length === 0 ? (
          <p className="muted">아직 그룹이 없습니다.</p>
        ) : (
          <ul className="plain-list">
            {worlds.map((world) => (
              <li key={world.id}>
                <strong>{world.name}</strong> <span className="muted">({world.slug})</span>
                {world.description && <p className="prose">{world.description}</p>}
              </li>
            ))}
          </ul>
        )}
        <form className="inline-form" onSubmit={create}>
          <label>
            slug
            <input
              value={slug}
              onChange={(event) => setSlug(event.currentTarget.value)}
              required
              pattern="[a-z0-9][a-z0-9_\-]*"
            />
          </label>
          <label>
            이름
            <input value={name} onChange={(event) => setName(event.currentTarget.value)} required />
          </label>
          <label className="grow">
            설명
            <input
              value={description}
              onChange={(event) => setDescription(event.currentTarget.value)}
            />
          </label>
          <button type="submit" disabled={busy}>
            만들기
          </button>
        </form>
      </section>
      <section className="panel">
        <h2>인물을 그룹에 넣기</h2>
        <div className="inline-form">
          <select
            value={assign.persona}
            onChange={(event) => setAssign({ ...assign, persona: event.currentTarget.value })}
          >
            <option value="">인물 고르기</option>
            {personas.map((persona) => (
              <option key={persona.slug} value={persona.slug}>
                {persona.name}
              </option>
            ))}
          </select>
          <select
            value={assign.world}
            onChange={(event) => setAssign({ ...assign, world: event.currentTarget.value })}
          >
            <option value="">그룹 없음</option>
            {worlds.map((world) => (
              <option key={world.id} value={world.id}>
                {world.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={busy || !assign.persona}
            onClick={() =>
              void run(() =>
                postApi(`personas/${encodeURIComponent(assign.persona)}/world`, {
                  world_id: assign.world || null,
                }),
              ).then((done) => done && setMessage('저장했습니다.'))
            }
          >
            저장
          </button>
          {message && <span className="muted">{message}</span>}
        </div>
      </section>
      <ErrorLine error={error} />
    </>
  );
}
