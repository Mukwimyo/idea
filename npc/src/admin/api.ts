import type { DialogueParticipant, NpcStore } from '../store/types.js';

interface ApiResponse {
  status: number;
  body: unknown;
}

function ok(body: unknown): ApiResponse {
  return { status: 200, body };
}

function error(status: number, message: string): ApiResponse {
  return { status, body: { error: message } };
}

function newestFirst<T extends { created_at: string }>(items: T[]): T[] {
  return items.reverse().sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
}

async function currentPersonas(store: NpcStore) {
  const personas = await store.listPersonas();
  return (
    await Promise.all(
      personas.map(async ({ slug, archived_at, current_version_id }) => {
        if (archived_at !== null || current_version_id === null) return;
        const version = await store.getPersonaVersion(current_version_id);
        if (version) return { slug, ...version };
      }),
    )
  ).filter((persona) => persona !== undefined);
}

function participantName(participant: DialogueParticipant): string {
  return participant.persona === null
    ? participant.user_name
    : participant.persona.version.profile.name;
}

async function roomsWithParticipants(store: NpcStore) {
  const rooms = newestFirst(await store.listRooms());
  return Promise.all(
    rooms.map(async (room) => ({ room, participants: await store.listParticipants(room.id) })),
  );
}

async function personasApi(store: NpcStore, slug?: string): Promise<ApiResponse> {
  const personas = await currentPersonas(store);
  if (slug === undefined) {
    return ok(
      personas.map(({ slug, version, profile: { name, summary, region, affiliations } }) => ({
        slug,
        name,
        summary,
        region,
        affiliations,
        version,
      })),
    );
  }

  const persona = personas.find((item) => item.slug === slug);
  if (!persona) return error(404, '인물을 찾을 수 없습니다.');
  const names = new Map(personas.map((item) => [item.slug, item.profile.name]));
  const received = personas.flatMap((source) =>
    (source.profile.relationships ?? [])
      .filter((relationship) => relationship.slug === slug)
      .map(({ description }) => ({ slug: source.slug, name: source.profile.name, description })),
  );
  const [rooms, memories] = await Promise.all([
    roomsWithParticipants(store),
    store.listMemories(persona.persona_id),
  ]);
  return ok({
    ...persona.profile,
    slug,
    version: persona.version,
    updated_at: persona.created_at,
    relationships: (persona.profile.relationships ?? []).map((relationship) => ({
      ...relationship,
      name: names.get(relationship.slug) ?? null,
    })),
    received_relationships: received,
    rooms: rooms
      .filter(({ participants }) =>
        participants.some((item) => item.persona_id === persona.persona_id),
      )
      .map(({ room }) => room),
    memories: newestFirst(memories.filter((memory) => memory.archived_at === null)).map(
      ({ content, about, room_id, created_at }) => ({ content, about, room_id, created_at }),
    ),
  });
}

async function relationsApi(store: NpcStore): Promise<ApiResponse> {
  const personas = await currentPersonas(store);
  const nodes = personas.map(({ slug, profile }) => ({ slug, name: profile.name }));
  const slugs = new Set(nodes.map(({ slug }) => slug));
  const edges = personas.flatMap(({ slug, profile }) =>
    (profile.relationships ?? []).map(({ slug: to, description }) => ({
      from: slug,
      to,
      description,
      ...(!slugs.has(to) && { missing: true }),
    })),
  );
  return ok({ nodes, edges });
}

async function roomsApi(store: NpcStore, url: URL, id?: string, messages = false) {
  if (id === undefined) {
    return ok(
      (await roomsWithParticipants(store)).map(({ room, participants }) => ({
        ...room,
        participants: participants.map(participantName),
      })),
    );
  }
  const after = messages ? url.searchParams.get('after') : null;
  if (after !== null && (after !== after.trim() || !/^[+-]?\d+$/.test(after))) {
    return error(400, 'after에는 정수를 입력해야 합니다.');
  }
  // 대화방 ID는 UUID다. 잘못된 형식은 DB 조회 전에 404로 처리한다.
  const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
  const room = uuid.test(id) ? await store.getRoom(id) : undefined;
  if (!room) return error(404, '대화방을 찾을 수 없습니다.');

  if (!messages) {
    const participants = await store.listParticipants(room.id);
    return ok({
      ...room,
      participants: participants.map((participant) => ({
        name: participantName(participant),
        ...(participant.persona && { slug: participant.persona.slug }),
        joined_at: participant.joined_at,
        left_at: participant.left_at,
      })),
    });
  }

  const history = await store.listMessages(
    room.id,
    after === null ? {} : { afterId: BigInt(after) },
  );
  const participants = new Map(
    (await store.listParticipants(room.id)).map((participant) => [participant.id, participant]),
  );
  return ok(
    history.map(({ id, participant_id, content, created_at }) => {
      const participant = participants.get(participant_id);
      if (!participant) throw new Error('발화의 참여자를 찾을 수 없습니다.');
      return {
        id: id.toString(),
        speaker: participantName(participant),
        ...(participant.persona && { slug: participant.persona.slug }),
        content,
        created_at,
      };
    }),
  );
}

export async function handleAdminApi(
  store: NpcStore,
  method: string,
  url: URL,
): Promise<ApiResponse> {
  if (method !== 'GET') return error(405, 'GET 요청만 지원합니다.');
  const [, prefix, resource, rawId, subresource, ...rest] = url.pathname.split('/');
  if (prefix !== 'api' || rest.length > 0) return error(404, '요청한 API 경로를 찾을 수 없습니다.');
  let id: string | undefined;
  try {
    id = rawId === undefined ? undefined : decodeURIComponent(rawId);
  } catch {
    return error(400, '요청 경로를 읽을 수 없습니다.');
  }

  try {
    if (resource === 'personas' && subresource === undefined) return await personasApi(store, id);
    if (resource === 'relations' && id === undefined) return await relationsApi(store);
    if (resource === 'rooms') {
      if (subresource === undefined) return await roomsApi(store, url, id);
      if (id && subresource === 'messages') return await roomsApi(store, url, id, true);
    }
    return error(404, '요청한 API 경로를 찾을 수 없습니다.');
  } catch {
    return error(500, '관리자 API 요청을 처리할 수 없습니다.');
  }
}
