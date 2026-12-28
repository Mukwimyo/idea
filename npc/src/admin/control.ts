import { syncAppMessages } from '../app-bridge/sync.js';
import type { AppBridge } from '../app-bridge/types.js';
import type { SceneState } from '../persona/types.js';
import { ratingCauses } from '../store/types.js';
import type { NpcStore, RatingCause, Room } from '../store/types.js';
import type { AutoWatcher } from '../auto/watcher.js';
import type { CandidateDesk } from '../turn/candidates.js';
import type { TurnRunner, TurnStatus } from '../turn/runner.js';

/** 관리자 페이지 쓰기 기능 (D-026 6). 앱 연결·차례 생성은 설정이 있을 때만 켜진다. */
export interface AdminContext {
  store: NpcStore;
  bridge?: AppBridge;
  runner?: TurnRunner;
  /** 자동 차례 (D-028). 차례 생성이 켜졌을 때만 있다. */
  auto?: AutoWatcher;
  /** 대사 후보 (D-032). 차례 생성이 켜졌을 때만 있다. */
  candidates?: CandidateDesk;
  /** 평가·지시에 기본으로 남길 이름. */
  defaultAuthor: string;
}

export interface ApiResponse {
  status: number;
  body: unknown;
}

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function ok(body: unknown, status = 200): ApiResponse {
  return { status, body };
}

function object(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new HttpError(400, '요청 본문은 JSON 객체여야 합니다.');
  }
  return value as Record<string, unknown>;
}

function text(body: Record<string, unknown>, key: string, required = true): string | undefined {
  const value = body[key];
  if (value === undefined || value === null || value === '') {
    if (required) throw new HttpError(400, `${key}을(를) 입력해야 합니다.`);
    return undefined;
  }
  if (typeof value !== 'string') throw new HttpError(400, `${key}은(는) 문자열이어야 합니다.`);
  return value;
}

function nullableId(body: Record<string, unknown>, key: string): string | null {
  const value = body[key];
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string' || !uuid.test(value)) {
    throw new HttpError(400, `${key}은(는) UUID여야 합니다.`);
  }
  return value;
}

function needBridge(context: AdminContext): AppBridge {
  if (!context.bridge) {
    throw new HttpError(503, '앱 연결 설정이 없습니다. .env의 APP_SUPABASE_URL 등을 채워 주세요.');
  }
  return context.bridge;
}

function needRunner(context: AdminContext): TurnRunner {
  if (!context.runner) {
    throw new HttpError(503, '차례 생성 설정이 없습니다. .env의 ANTHROPIC_API_KEY를 채워 주세요.');
  }
  return context.runner;
}

function needAuto(context: AdminContext): AutoWatcher {
  if (!context.auto) {
    throw new HttpError(
      503,
      '자동 차례를 쓸 수 없습니다. 앱 연결과 ANTHROPIC_API_KEY가 필요합니다.',
    );
  }
  return context.auto;
}

function needCandidates(context: AdminContext): CandidateDesk {
  if (!context.candidates) {
    throw new HttpError(
      503,
      '대사 후보를 쓸 수 없습니다. 앱 연결과 ANTHROPIC_API_KEY가 필요합니다.',
    );
  }
  return context.candidates;
}

/** 후보 요청의 인물. 이 방에 배치된 NPC만 된다. */
async function castPersonaId(store: NpcStore, room: Room, slug: string | null | undefined) {
  if (!slug) throw new HttpError(400, 'persona_slug을(를) 입력해야 합니다.');
  const member = (await store.listParticipants(room.id)).find(
    (row) => row.persona_id !== null && row.left_at === null && row.persona!.slug === slug,
  );
  if (!member) throw new HttpError(404, '이 방에 배치되지 않은 인물입니다.');
  return member.persona_id!;
}

async function candidateAction(
  context: AdminContext,
  method: string,
  room: Room,
  extra: string | undefined,
  body: Record<string, unknown>,
  url: URL,
): Promise<ApiResponse | undefined> {
  const desk = needCandidates(context);
  const { store } = context;
  if (method === 'GET' && !extra) {
    const personaId = await castPersonaId(store, room, url.searchParams.get('persona_slug'));
    return ok(await desk.view(room.id, personaId));
  }
  if (method !== 'POST') return undefined;
  if (extra !== undefined && extra !== 'pick') return undefined;
  const personaId = await castPersonaId(store, room, text(body, 'persona_slug'));
  if (extra === undefined) {
    const note = text(body, 'note', false);
    if (note && [...note].length > 500)
      throw new HttpError(400, '지시는 500자까지 쓸 수 있습니다.');
    // 끝날 때까지 기다리지 않는다. 실패도 view()의 상태로 알린다.
    void desk.generate(room.id, personaId, note);
    return ok(await desk.view(room.id, personaId), 202);
  }
  const { index, lines } = body;
  if (typeof index !== 'number' || !Number.isSafeInteger(index) || index < 0) {
    throw new HttpError(400, 'index는 0 이상의 정수여야 합니다.');
  }
  if (
    lines !== undefined &&
    !(Array.isArray(lines) && lines.every((line): line is string => typeof line === 'string'))
  ) {
    throw new HttpError(400, 'lines는 문자열 배열이어야 합니다.');
  }
  const { finished } = desk.pick(room.id, personaId, {
    setId: text(body, 'set_id')!,
    index,
    ...(lines ? { lines } : {}),
  });
  // 올리기 실패는 GET control의 차례 상태로 보인다.
  finished.catch(() => {});
  return ok(await desk.view(room.id, personaId), 202);
}

async function needRoom(store: NpcStore, id: string): Promise<Room> {
  const room = uuid.test(id) ? await store.getRoom(id) : undefined;
  if (!room) throw new HttpError(404, '대화방을 찾을 수 없습니다.');
  return room;
}

async function personaBySlug(store: NpcStore, slug: string) {
  const persona = (await store.listPersonas()).find(
    (row) => row.slug === slug && row.archived_at === null,
  );
  if (!persona?.current_version_id) throw new HttpError(404, '인물을 찾을 수 없습니다.');
  const version = await store.getPersonaVersion(persona.current_version_id);
  if (!version) throw new HttpError(404, '인물을 찾을 수 없습니다.');
  return { persona, version };
}

/** 인물의 봇 캐릭터를 찾거나 만든다. */
async function ensureAppCharacter(context: AdminContext, personaId: string, name: string) {
  const bridge = needBridge(context);
  const linked = (await context.store.listAppCharacters()).find(
    (row) => row.persona_id === personaId,
  );
  const own = await bridge.listOwnCharacters();
  if (linked && own.some((row) => row.id === linked.app_character_id)) {
    return linked.app_character_id;
  }
  const created = await bridge.createCharacter(name);
  await context.store.linkAppCharacter(personaId, created.id);
  return created.id;
}

/** 방에 배치된 NPC들의 봇 캐릭터를 앱 방 캐릭터 목록에 맞춘다. */
async function refreshRoomCharacters(context: AdminContext, room: Room) {
  if (!room.app_room_id) return;
  const participants = await context.store.listParticipants(room.id);
  const links = new Map(
    (await context.store.listAppCharacters()).map((row) => [row.persona_id, row.app_character_id]),
  );
  const ids = participants
    .filter((row) => row.persona_id !== null && row.left_at === null)
    .map((row) => links.get(row.persona_id!))
    .filter((id): id is string => id !== undefined);
  if (ids.length > 0) await needBridge(context).setRoomCharacters(room.app_room_id, ids);
}

function summarizeStatus(status: TurnStatus) {
  switch (status.state) {
    case 'idle':
      return status;
    case 'preparing':
      return status;
    case 'failed':
      return status;
    case 'discarded':
      return status;
    case 'posting':
    case 'done': {
      const prepared = status.state === 'posting' ? status.prepared : status.result.prepared;
      return {
        state: status.state,
        at: status.state === 'posting' ? status.startedAt : status.finishedAt,
        speaker: prepared.speaker.persona.version.profile.name,
        lines: prepared.lines,
        planned_lines: prepared.plannedLines,
        prompt_version: prepared.generation.prompt_version ?? null,
        scene_note: prepared.sceneNote,
        state_suggestion: prepared.stateSuggestion,
        problems: prepared.problems,
        attempts: prepared.attempts,
        ...(status.state === 'done' && {
          posted: status.result.post.posted.length,
          stopped: status.result.post.stopped,
        }),
      };
    }
  }
}

async function appRooms(context: AdminContext): Promise<ApiResponse> {
  const bridge = needBridge(context);
  const rooms = await bridge.listRooms();
  const linked = new Map(
    (await context.store.listRooms())
      .filter((room) => room.app_room_id)
      .map((room) => [room.app_room_id!, room.id]),
  );
  return ok(rooms.map((room) => ({ ...room, npc_room_id: linked.get(room.id) ?? null })));
}

async function joinAppRoom(context: AdminContext, body: Record<string, unknown>) {
  const bridge = needBridge(context);
  const inviteCode = text(body, 'invite_code')!.trim();
  const { persona, version } = await personaBySlug(context.store, text(body, 'persona_slug')!);
  const characterId = await ensureAppCharacter(context, persona.id, version.profile.name);
  const appRoom = await bridge.joinWithInvite(inviteCode, characterId);
  let room = await context.store.getRoomByAppRoomId(appRoom.id);
  if (!room) {
    room = await context.store.createRoom(appRoom.name);
    room = await context.store.linkAppRoom(room.id, appRoom.id);
  }
  const participants = await context.store.listParticipants(room.id);
  if (!participants.some((row) => row.persona_id === persona.id && row.left_at === null)) {
    await context.store.addParticipant(
      room.id,
      { persona_id: persona.id, user_name: null },
      { app_user_id: bridge.botUserId, app_character_id: characterId },
    );
  }
  await refreshRoomCharacters(context, room);
  return ok(room, 201);
}

async function roomAction(
  context: AdminContext,
  method: string,
  room: Room,
  action: string,
  extra: string | undefined,
  body: Record<string, unknown>,
  url: URL,
): Promise<ApiResponse | undefined> {
  const { store } = context;
  if (method === 'GET' && action === 'control' && !extra) {
    const participants = await store.listParticipants(room.id);
    return ok({
      room: { ...room, last_synced_sequence: room.last_synced_sequence.toString() },
      cast: participants
        .filter((row) => row.persona_id !== null && row.left_at === null)
        .map((row) => ({
          participant_id: row.id,
          slug: row.persona!.slug,
          name: row.persona!.version.profile.name,
          scene_state: row.scene_state,
        })),
      turn: context.runner ? summarizeStatus(context.runner.status(room.id)) : null,
      auto: context.auto ? context.auto.status(room.id) : null,
      features: {
        app: Boolean(context.bridge),
        turn: Boolean(context.runner),
        auto: Boolean(context.auto),
        candidates: Boolean(context.candidates),
      },
    });
  }
  if (action === 'candidates') return candidateAction(context, method, room, extra, body, url);
  if (method !== 'POST' && !(method === 'GET' && action === 'directives')) return undefined;

  switch (action) {
    case 'setting':
      return ok(await store.updateRoomSetting(room.id, text(body, 'setting', false) ?? ''));
    case 'world':
      return ok(await store.setRoomWorld(room.id, nullableId(body, 'world_id')));
    case 'sync':
      return ok(serialize(await syncAppMessages(store, needBridge(context), room)));
    case 'leave-app': {
      if (!room.app_room_id) throw new HttpError(400, '앱 방에 연결되지 않은 대화방입니다.');
      await needBridge(context).leaveRoom(room.app_room_id);
      return ok(await store.linkAppRoom(room.id, null));
    }
    case 'cast': {
      if (extra) {
        // POST rooms/:id/cast/:participantId → 내보내기
        await store.leaveParticipant(room.id, extra);
        await refreshRoomCharacters(context, room);
        return ok({ left: extra });
      }
      const { persona, version } = await personaBySlug(store, text(body, 'persona_slug')!);
      const participants = await store.listParticipants(room.id);
      if (participants.some((row) => row.persona_id === persona.id && row.left_at === null)) {
        throw new HttpError(409, '이미 이 방에 배치된 인물입니다.');
      }
      const characterId = room.app_room_id
        ? await ensureAppCharacter(context, persona.id, version.profile.name)
        : null;
      const added = await store.addParticipant(
        room.id,
        { persona_id: persona.id, user_name: null },
        { app_user_id: context.bridge?.botUserId ?? null, app_character_id: characterId },
      );
      await refreshRoomCharacters(context, room);
      return ok(added, 201);
    }
    case 'scene-state': {
      const participantId = text(body, 'participant_id')!;
      try {
        return ok(
          await store.updateSceneState(room.id, participantId, object(body.state) as SceneState),
        );
      } catch (error) {
        if (error instanceof HttpError) throw error;
        throw new HttpError(
          400,
          error instanceof Error ? error.message : '상태값을 확인해 주세요.',
        );
      }
    }
    case 'turn': {
      const runner = needRunner(context);
      if (extra === 'stop') return ok({ stopped: runner.stop(room.id) });
      if (extra) return undefined;
      const slug = text(body, 'persona_slug', false);
      const personaId = slug ? (await personaBySlug(store, slug)).persona.id : undefined;
      try {
        // 끝날 때까지 기다리지 않는다. 진행 상황은 GET control로 본다.
        runner.start(room.id, personaId).catch(() => {});
      } catch (error) {
        throw new HttpError(
          429,
          error instanceof Error ? error.message : '지금은 시작할 수 없습니다.',
        );
      }
      return ok(summarizeStatus(runner.status(room.id)), 202);
    }
    case 'auto': {
      if (extra) return undefined;
      const auto = needAuto(context);
      if (typeof body.on !== 'boolean')
        throw new HttpError(400, 'on에 true 또는 false를 보내 주세요.');
      if (!body.on) return ok(auto.disable(room.id));
      try {
        return ok(await auto.enable(room.id));
      } catch (error) {
        throw new HttpError(400, error instanceof Error ? error.message : '켤 수 없습니다.');
      }
    }
    case 'directives': {
      if (method === 'GET') {
        return ok(
          await store.listDirectives(room.id, {
            includeResolved: url.searchParams.get('all') === '1',
          }),
        );
      }
      const slug = text(body, 'persona_slug', false);
      return ok(
        await store.addDirective({
          room_id: room.id,
          persona_id: slug ? (await personaBySlug(store, slug)).persona.id : null,
          author: text(body, 'author', false) ?? context.defaultAuthor,
          content: text(body, 'content')!,
        }),
        201,
      );
    }
  }
  return undefined;
}

function serialize(value: unknown): unknown {
  return JSON.parse(
    JSON.stringify(value, (_key, item: unknown) =>
      typeof item === 'bigint' ? item.toString() : item,
    ),
  );
}

/** 경로가 맞지 않으면 undefined를 돌려 읽기 API로 넘긴다. */
export async function handleControlApi(
  context: AdminContext,
  method: string,
  url: URL,
  rawBody: unknown,
): Promise<ApiResponse | undefined> {
  let parts: string[];
  try {
    parts = url.pathname.split('/').map((part) => decodeURIComponent(part));
  } catch {
    return undefined;
  }
  const [, , resource, id, action, extra, ...rest] = parts;
  if (rest.length > 0) return undefined;
  const { store } = context;
  try {
    const body = method === 'POST' ? object(rawBody ?? {}) : {};
    if (resource === 'app' && id === 'rooms' && !action) {
      if (method === 'GET') return await appRooms(context);
      if (method === 'POST') return await joinAppRoom(context, body);
    }
    if (resource === 'auto' && !action) {
      if (method === 'GET' && id === 'stats') return ok(needAuto(context).stats());
      if (method === 'POST' && id === 'stop-all')
        return ok({ stopped: needAuto(context).stopAll() });
    }
    if (resource === 'candidates' && id === 'stats' && !action && method === 'GET') {
      return ok(needCandidates(context).stats());
    }
    if (resource === 'worlds' && !id) {
      if (method === 'GET') return ok(await store.listWorlds());
      if (method === 'POST') {
        return ok(
          await store.createWorld({
            slug: text(body, 'slug')!,
            name: text(body, 'name')!,
            description: text(body, 'description', false) ?? '',
          }),
          201,
        );
      }
    }
    if (resource === 'knowledge' && !id && method === 'GET') {
      return ok(await store.listKnowledgeItems());
    }
    if (resource === 'knowledge' && id && action === 'world' && method === 'POST') {
      return ok(await store.setKnowledgeWorld(id, nullableId(body, 'world_id')));
    }
    if (resource === 'personas' && id && action === 'world' && method === 'POST') {
      const { persona } = await personaBySlug(store, id);
      return ok(await store.setPersonaWorld(persona.id, nullableId(body, 'world_id')));
    }
    if (resource === 'directives' && id && action === 'resolve' && method === 'POST') {
      return ok(await store.resolveDirective(id));
    }
    if (resource === 'messages' && id && action === 'ratings' && !extra) {
      if (!/^\d+$/.test(id)) throw new HttpError(400, '발화 번호가 올바르지 않습니다.');
      if (method === 'GET') return ok(serialize(await store.listRatings(BigInt(id))));
      if (method === 'POST') {
        const verdict = body.verdict;
        if (verdict !== 'good' && verdict !== 'bad') {
          throw new HttpError(400, 'verdict는 good 또는 bad여야 합니다.');
        }
        const cause = text(body, 'cause', false);
        if (cause !== undefined && !ratingCauses.includes(cause as RatingCause)) {
          throw new HttpError(400, '원인은 format, habit, persona, fact, flow 중 하나여야 합니다.');
        }
        return ok(
          serialize(
            await store.addRating({
              message_id: BigInt(id),
              verdict,
              reason: text(body, 'reason', false) ?? '',
              rater: text(body, 'rater', false) ?? context.defaultAuthor,
              ...(cause ? { cause: cause as RatingCause } : {}),
            }),
          ),
          201,
        );
      }
    }
    if (resource === 'rooms' && id && action) {
      const room = await needRoom(store, id);
      return await roomAction(context, method, room, action, extra, body, url);
    }
    return undefined;
  } catch (error) {
    if (error instanceof HttpError) return { status: error.status, body: { error: error.message } };
    const message = error instanceof Error ? error.message : '';
    // 저장소·앱 연결 오류는 한국어 메시지라 그대로 보여 준다.
    return { status: 400, body: { error: message || '요청을 처리할 수 없습니다.' } };
  }
}
