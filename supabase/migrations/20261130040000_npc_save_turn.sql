-- D-014-C: 인물 버전과 발화 기록의 원자적 저장.
create function npc.save_persona_version(p_slug text, p_profile jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog
as $$
declare
  v_persona_id uuid;
  v_version npc.persona_versions;
begin
  -- 같은 slug의 가져오기는 이 행을 잠가 순서대로 처리한다.
  insert into npc.personas (slug) values (p_slug)
  on conflict (slug) do update set slug = excluded.slug
  returning id into v_persona_id;

  insert into npc.persona_versions (persona_id, version, profile)
  select v_persona_id, coalesce(max(version), 0) + 1, p_profile
  from npc.persona_versions where persona_id = v_persona_id
  returning * into v_version;

  update npc.personas set current_version_id = v_version.id where id = v_persona_id;
  return to_jsonb(v_version);
end;
$$;

create function npc.add_message(p_message jsonb)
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

  insert into npc.messages (room_id, participant_id, content)
  values (v_room_id, v_participant_id, p_message->>'content')
  returning * into v_message;

  return to_jsonb(v_message) || jsonb_build_object('id', v_message.id::text);
end;
$$;

create function npc.save_generated_turn(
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
    prompt_format, provider, model, options, finish_reason, usage, latency_ms, raw_content
  )
  values (
    v_message_id, v_version_id, v_snapshot.id,
    array(
      select value::bigint
      from jsonb_array_elements_text(p_generation->'history_message_ids') with ordinality as history(value, position)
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

revoke all on function npc.save_persona_version(text, jsonb) from public, anon, authenticated;
revoke all on function npc.add_message(jsonb) from public, anon, authenticated;
revoke all on function npc.save_generated_turn(jsonb, jsonb, jsonb, bigint, jsonb) from public, anon, authenticated;
grant execute on function npc.save_persona_version(text, jsonb) to service_role;
grant execute on function npc.add_message(jsonb) to service_role;
grant execute on function npc.save_generated_turn(jsonb, jsonb, jsonb, bigint, jsonb) to service_role;
