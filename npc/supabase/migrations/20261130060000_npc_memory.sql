-- D-015-A: 인물별 기억과 요약 진행 (docs/DESIGN.md D-015 "데이터")
create table npc.memories (
  id uuid primary key default gen_random_uuid(),
  persona_id uuid not null references npc.personas (id) on delete cascade,
  room_id uuid references npc.rooms (id) on delete set null,
  kind text not null check (kind in ('episode')),
  content text not null,
  importance smallint not null check (importance between 1 and 5),
  about text[] not null,
  first_message_id bigint,
  last_message_id bigint,
  embedding real[],
  embedding_model text,
  model text not null,
  prompt_format text not null,
  created_at timestamptz not null default now(),
  archived_at timestamptz
);

create index memories_active_persona_idx on npc.memories (persona_id)
where archived_at is null;

create table npc.memory_progress (
  room_id uuid not null references npc.rooms (id) on delete cascade,
  persona_id uuid not null references npc.personas (id) on delete cascade,
  last_message_id bigint not null,
  updated_at timestamptz not null default now(),
  primary key (room_id, persona_id)
);

alter table npc.generations
  add column memory_ids uuid[] not null default '{}';

create function npc.save_memories(
  p_room_id uuid,
  p_persona_id uuid,
  p_expected_last_message_id bigint,
  p_new_last_message_id bigint,
  p_memories jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog
as $$
declare
  v_last_message_id bigint;
  v_memories jsonb;
begin
  -- 진행 행이 아직 없어도 같은 방·인물의 첫 요약 저장을 순서대로 처리한다.
  perform pg_advisory_xact_lock(
    hashtextextended('npc.save_memories:' || p_room_id::text || ':' || p_persona_id::text, 0)
  );

  select last_message_id into v_last_message_id from npc.memory_progress
  where room_id = p_room_id and persona_id = p_persona_id for update;

  if v_last_message_id is distinct from p_expected_last_message_id then
    raise exception using errcode = 'PNC08', message = '기억 요약 진행이 이미 변경되었습니다.';
  end if;
  if p_new_last_message_id is null or p_new_last_message_id <= p_expected_last_message_id then
    raise exception using errcode = 'PNC09', message = '새 요약 진행은 이전 진행보다 뒤의 발화여야 합니다.';
  end if;
  if p_memories is null or jsonb_typeof(p_memories) <> 'array' then
    raise exception using errcode = '22023', message = '저장할 기억은 JSON 배열이어야 합니다.';
  end if;

  with inserted as (
    insert into npc.memories (
      persona_id, room_id, kind, content, importance, about,
      first_message_id, last_message_id, embedding, embedding_model, model, prompt_format
    )
    select
      p_persona_id, p_room_id, memory.kind, memory.content, memory.importance, memory.about,
      memory.first_message_id, memory.last_message_id, memory.embedding, memory.embedding_model,
      memory.model, memory.prompt_format
    from jsonb_to_recordset(p_memories) as memory (
      kind text, content text, importance smallint, about text[],
      first_message_id bigint, last_message_id bigint, embedding real[],
      embedding_model text, model text, prompt_format text
    )
    returning *
  )
  -- JavaScript의 정수 정밀도를 넘는 발화 ID도 보존한다.
  select coalesce(jsonb_agg(to_jsonb(inserted) || jsonb_build_object(
    'first_message_id', inserted.first_message_id::text,
    'last_message_id', inserted.last_message_id::text
  )), '[]'::jsonb) into v_memories
  from inserted;

  insert into npc.memory_progress (room_id, persona_id, last_message_id)
  values (p_room_id, p_persona_id, p_new_last_message_id)
  on conflict (room_id, persona_id) do update
  set last_message_id = excluded.last_message_id, updated_at = now();

  return v_memories;
end;
$$;

create or replace function npc.save_generated_turn(
  p_message jsonb,
  p_snapshot jsonb,
  p_generation jsonb,
  p_expected_last_message_id bigint,
  p_rating jsonb default null
)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog
as $$
declare
  v_room_id uuid := (p_message->>'room_id')::uuid;
  v_participant_id uuid := (p_message->>'participant_id')::uuid;
  v_version_id uuid := (p_generation->>'persona_version_id')::uuid;
  v_last_message_id bigint;
  v_message jsonb;
  v_message_id bigint;
  v_snapshot npc.prompt_snapshots;
  v_generation npc.generations;
  v_rating npc.ratings;
begin
  perform 1 from npc.rooms where id = v_room_id for update;
  if not found then
    raise exception using errcode = 'PNC01', message = '대화방을 찾을 수 없습니다.';
  end if;

  select id into v_last_message_id from npc.messages
  where room_id = v_room_id order by id desc limit 1;
  if v_last_message_id is distinct from p_expected_last_message_id then
    raise exception using errcode = 'PNC05', message = '생성 중 새 발화가 추가되었습니다.';
  end if;

  v_message := npc.add_message(p_message);
  v_message_id := (v_message->>'id')::bigint;
  if not exists (
    select 1 from npc.room_participants as participant
    join npc.persona_versions as version on version.persona_id = participant.persona_id
    where participant.id = v_participant_id and version.id = v_version_id
  ) then
    raise exception using errcode = 'PNC06', message = '발화자와 생성 로그의 인물 설정 버전이 일치해야 합니다.';
  end if;

  insert into npc.prompt_snapshots as snapshot (sha256, content)
  values (p_snapshot->>'sha256', p_snapshot->>'content')
  on conflict (sha256) do update set sha256 = excluded.sha256
  where snapshot.content = excluded.content
  returning * into v_snapshot;
  if not found then
    raise exception using errcode = 'PNC07', message = '같은 프롬프트 해시에 다른 내용이 있습니다.';
  end if;

  insert into npc.generations (
    message_id, persona_version_id, prompt_snapshot_id, history_message_ids,
    memory_ids, prompt_format, provider, model, options, finish_reason, usage, latency_ms, raw_content
  )
  values (
    v_message_id, v_version_id, v_snapshot.id,
    array(
      select value::bigint
      from jsonb_array_elements_text(p_generation->'history_message_ids') with ordinality as history(value, position)
      order by position
    ),
    array(
      select value::uuid
      from jsonb_array_elements_text(p_generation->'memory_ids') with ordinality as memory(value, position)
      order by position
    ),
    p_generation->>'prompt_format', p_generation->>'provider', p_generation->>'model',
    p_generation->'options', p_generation->>'finish_reason',
    nullif(p_generation->'usage', 'null'::jsonb),
    (p_generation->>'latency_ms')::integer, p_generation->>'raw_content'
  )
  returning * into v_generation;

  if p_rating is not null then
    insert into npc.ratings (message_id, verdict, reason)
    values (v_message_id, p_rating->>'verdict', coalesce(p_rating->>'reason', ''))
    returning * into v_rating;
  end if;

  -- JSON 숫자로 보내면 JavaScript의 정수 정밀도를 초과할 수 있다.
  return jsonb_build_object(
    'message', v_message,
    'snapshot', to_jsonb(v_snapshot),
    'generation', to_jsonb(v_generation) || jsonb_build_object(
      'message_id', v_message_id::text,
      'history_message_ids', v_generation.history_message_ids::text[]
    ),
    'rating', case when v_rating.id is not null then
      to_jsonb(v_rating) || jsonb_build_object('message_id', v_message_id::text)
    end
  );
end;
$$;

-- RLS (D-013-3): 모두 켜고 정책은 만들지 않는다. service_role은 RLS를 우회한다.
alter table npc.memories enable row level security;
alter table npc.memory_progress enable row level security;

revoke all on table npc.memories, npc.memory_progress from public, anon, authenticated;
grant all on table npc.memories, npc.memory_progress to service_role;

revoke all on function npc.save_memories(uuid, uuid, bigint, bigint, jsonb) from public, anon, authenticated;
revoke all on function npc.save_generated_turn(jsonb, jsonb, jsonb, bigint, jsonb) from public, anon, authenticated;
grant execute on function npc.save_memories(uuid, uuid, bigint, bigint, jsonb) to service_role;
grant execute on function npc.save_generated_turn(jsonb, jsonb, jsonb, bigint, jsonb) to service_role;
