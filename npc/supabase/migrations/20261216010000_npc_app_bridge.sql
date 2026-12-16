-- D-026-A: 역극 앱 연동(①-a)을 위한 세계관 그룹, 앱 연결 칸, 생성 버전·평가 원인, 장면 밖 지시.

-- 세계관 그룹 (D-025) ------------------------------------------------

create table npc.worlds (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9_-]*$'),
  name text not null check (name <> ''),
  description text not null default '',
  wiki_source jsonb check (wiki_source is null or jsonb_typeof(wiki_source) = 'object'),
  created_at timestamptz not null default now()
);

alter table npc.personas
  add column world_id uuid references npc.worlds (id) on delete set null;
create index personas_world_idx on npc.personas (world_id);

alter table npc.knowledge_items
  add column world_id uuid references npc.worlds (id) on delete set null;
create index knowledge_items_world_idx on npc.knowledge_items (world_id);

-- 앱 방·참여자·메시지 연결 (D-026 3) --------------------------------

alter table npc.rooms
  add column world_id uuid references npc.worlds (id) on delete set null,
  add column app_room_id uuid unique,
  add column last_synced_sequence bigint not null default 0 check (last_synced_sequence >= 0);

alter table npc.room_participants
  add column app_user_id uuid,
  add column app_character_id uuid,
  add column scene_state jsonb not null default '{}' check (jsonb_typeof(scene_state) = 'object');
create index room_participants_app_character_idx
  on npc.room_participants (room_id, app_character_id);

alter table npc.messages
  add column app_message_id uuid unique,
  add column app_sequence_no bigint,
  add column generation_id uuid references npc.generations (id) on delete set null,
  -- 줄 번호에는 생성 기록이 있어야 하지만 DB 제약으로 두지 않는다. 첫 줄이 지워지면 생성 기록이
  -- 함께 지워지고(generations.message_id cascade) 나머지 줄의 generation_id가 null이 되기 때문이다.
  add column line_index smallint check (line_index is null or line_index >= 0);
create index messages_generation_idx on npc.messages (generation_id, line_index);

alter table npc.generations
  add column prompt_version text not null default '',
  add column scene_note text,
  add column planned_lines smallint check (planned_lines is null or planned_lines between 1 and 4);

alter table npc.ratings
  add column rater text not null default '',
  add column cause text check (cause is null or cause in ('format', 'habit', 'persona', 'fact', 'flow'));

-- 인물 ↔ 앱 봇 캐릭터 (D-026 2) ------------------------------------

create table npc.app_characters (
  persona_id uuid primary key references npc.personas (id) on delete cascade,
  app_character_id uuid not null unique,
  created_at timestamptz not null default now()
);

-- 장면 밖 지시 (D-021 4) --------------------------------------------

create table npc.directives (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references npc.rooms (id) on delete cascade,
  persona_id uuid references npc.personas (id) on delete cascade,
  author text not null check (author <> ''),
  content text not null check (content <> ''),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index directives_room_open_idx on npc.directives (room_id, created_at) where resolved_at is null;

-- RPC: 새 칸을 받도록 다시 정의한다 (인자 형태는 그대로) -------------

create or replace function npc.add_message(p_message jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog
as $$
declare
  v_room_id uuid := (p_message->>'room_id')::uuid;
  v_participant_id uuid := (p_message->>'participant_id')::uuid;
  v_closed_at timestamptz;
  v_left_at timestamptz;
  v_message npc.messages;
begin
  -- ID 할당 전에 방을 잠근다. 생성 발화도 같은 잠금을 사용한다.
  select closed_at into v_closed_at from npc.rooms where id = v_room_id for update;
  if not found then
    raise exception using errcode = 'PNC01', message = '대화방을 찾을 수 없습니다.';
  end if;
  if v_closed_at is not null then
    raise exception using errcode = 'PNC02', message = '이미 닫힌 대화방입니다.';
  end if;

  select left_at into v_left_at from npc.room_participants
  where room_id = v_room_id and id = v_participant_id for share;
  if not found then
    raise exception using errcode = 'PNC03', message = '이 대화방의 참여자를 찾을 수 없습니다.';
  end if;
  if v_left_at is not null then
    raise exception using errcode = 'PNC04', message = '이미 대화방을 나간 참여자입니다.';
  end if;

  insert into npc.messages (
    room_id, participant_id, content, app_message_id, app_sequence_no, generation_id, line_index
  )
  values (
    v_room_id, v_participant_id, p_message->>'content',
    (p_message->>'app_message_id')::uuid,
    (p_message->>'app_sequence_no')::bigint,
    (p_message->>'generation_id')::uuid,
    (p_message->>'line_index')::smallint
  )
  returning * into v_message;

  return to_jsonb(v_message) || jsonb_build_object(
    'id', v_message.id::text,
    'app_sequence_no', v_message.app_sequence_no::text
  );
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

  -- 첫 줄은 생성 기록보다 먼저 들어가므로 generation_id·line_index는 아래에서 채운다.
  v_message := npc.add_message(p_message - 'generation_id' - 'line_index');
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
    memory_ids, prompt_format, provider, model, options, finish_reason, usage, latency_ms, raw_content,
    prompt_version, scene_note, planned_lines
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
    (p_generation->>'latency_ms')::integer, p_generation->>'raw_content',
    coalesce(p_generation->>'prompt_version', ''),
    p_generation->>'scene_note',
    (p_generation->>'planned_lines')::smallint
  )
  returning * into v_generation;

  update npc.messages set generation_id = v_generation.id, line_index = 0
  where id = v_message_id;
  v_message := v_message || jsonb_build_object('generation_id', v_generation.id, 'line_index', 0);

  if p_rating is not null then
    insert into npc.ratings (message_id, verdict, reason, rater, cause)
    values (
      v_message_id, p_rating->>'verdict', coalesce(p_rating->>'reason', ''),
      coalesce(p_rating->>'rater', ''), p_rating->>'cause'
    )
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
alter table npc.worlds enable row level security;
alter table npc.app_characters enable row level security;
alter table npc.directives enable row level security;

revoke all on table npc.worlds, npc.app_characters, npc.directives from public, anon, authenticated;
grant all on table npc.worlds, npc.app_characters, npc.directives to service_role;

revoke all on function npc.add_message(jsonb) from public, anon, authenticated;
revoke all on function npc.save_generated_turn(jsonb, jsonb, jsonb, bigint, jsonb) from public, anon, authenticated;
grant execute on function npc.add_message(jsonb) to service_role;
grant execute on function npc.save_generated_turn(jsonb, jsonb, jsonb, bigint, jsonb) to service_role;
