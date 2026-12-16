-- D-014-A: npc 스키마 초기 테이블 (docs/DESIGN.md D-013, D-014 "데이터")
-- IDEA WIKI 프로젝트에 적용한다. npc 스키마 밖은 바꾸지 않는다 (D-013-1)

create schema if not exists npc;

-- 접근 권한 (D-013-2·3): service_role만 쓴다. 위키 사용자(anon·authenticated)는 접근하지 못한다
revoke all on schema npc from public, anon, authenticated;
grant usage on schema npc to service_role;

-- 인물 ---------------------------------------------------------------

create table npc.personas (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9_-]*$'),
  current_version_id uuid, -- persona_versions를 만든 뒤 외래 키를 단다
  created_at timestamptz not null default now(),
  archived_at timestamptz
);

create table npc.persona_versions (
  id uuid primary key default gen_random_uuid(),
  persona_id uuid not null references npc.personas (id) on delete cascade,
  version integer not null check (version > 0),
  profile jsonb not null check (jsonb_typeof(profile) = 'object'),
  created_at timestamptz not null default now(),
  unique (persona_id, version),
  unique (persona_id, id) -- current_version_id가 같은 인물의 버전인지 확인하는 데 쓴다
);

alter table npc.personas
  add constraint personas_current_version_fk
  foreign key (id, current_version_id)
  references npc.persona_versions (persona_id, id);

-- 지식 항목 (D-007) ---------------------------------------------------

create table npc.knowledge_items (
  id uuid primary key default gen_random_uuid(),
  title text not null check (title <> ''),
  content text not null,
  kind text not null check (kind in ('fact', 'event')),
  visibility text not null check (visibility in ('public', 'region', 'affiliation', 'private')),
  scope text[] not null default '{}',
  starts_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz not null default now(),
  check ((visibility = 'public') = (cardinality(scope) = 0)),
  check (ends_at is null or starts_at is null or starts_at < ends_at)
);

-- 대화방 (D-009) -----------------------------------------------------

create table npc.rooms (
  id uuid primary key default gen_random_uuid(),
  title text not null check (title <> ''),
  setting text not null default '',
  created_at timestamptz not null default now(),
  closed_at timestamptz
);

create table npc.room_participants (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references npc.rooms (id) on delete cascade,
  persona_id uuid references npc.personas (id),
  user_name text check (user_name <> ''),
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  check ((persona_id is null) <> (user_name is null)),
  unique (room_id, id) -- messages가 같은 방의 참여자만 참조하게 한다
);

create index room_participants_room_idx on npc.room_participants (room_id);

create table npc.messages (
  id bigint generated always as identity primary key,
  room_id uuid not null references npc.rooms (id) on delete cascade,
  participant_id uuid not null,
  content text not null,
  created_at timestamptz not null default now(),
  foreign key (room_id, participant_id) references npc.room_participants (room_id, id)
);

create index messages_room_idx on npc.messages (room_id, id);

-- 생성 로그 (D-010-1·3) ----------------------------------------------

create table npc.prompt_snapshots (
  id uuid primary key default gen_random_uuid(),
  sha256 text not null unique check (sha256 ~ '^[0-9a-f]{64}$'),
  content text not null,
  created_at timestamptz not null default now()
);

create table npc.generations (
  id uuid primary key default gen_random_uuid(),
  message_id bigint not null unique references npc.messages (id) on delete cascade,
  persona_version_id uuid not null references npc.persona_versions (id),
  prompt_snapshot_id uuid not null references npc.prompt_snapshots (id),
  history_message_ids bigint[] not null default '{}',
  prompt_format text not null,
  provider text not null,
  model text not null,
  options jsonb not null default '{}',
  finish_reason text not null check (finish_reason in ('stop', 'length', 'other')),
  usage jsonb,
  latency_ms integer not null check (latency_ms >= 0),
  raw_content text,
  created_at timestamptz not null default now()
);

-- 평가 (R-005) -------------------------------------------------------

create table npc.ratings (
  id uuid primary key default gen_random_uuid(),
  message_id bigint not null references npc.messages (id) on delete cascade,
  verdict text not null check (verdict in ('good', 'bad')),
  reason text not null default '',
  created_at timestamptz not null default now()
);

create index ratings_message_idx on npc.ratings (message_id);

-- RLS (D-013-3): 모두 켜고 정책은 만들지 않는다. service_role은 RLS를 우회한다

alter table npc.personas enable row level security;
alter table npc.persona_versions enable row level security;
alter table npc.knowledge_items enable row level security;
alter table npc.rooms enable row level security;
alter table npc.room_participants enable row level security;
alter table npc.messages enable row level security;
alter table npc.prompt_snapshots enable row level security;
alter table npc.generations enable row level security;
alter table npc.ratings enable row level security;

-- 테이블 권한: service_role만. 앞으로 만들 객체에도 같은 기본 권한을 준다
revoke all on all tables in schema npc from public, anon, authenticated;
revoke all on all sequences in schema npc from public, anon, authenticated;
grant all on all tables in schema npc to service_role;
grant all on all sequences in schema npc to service_role;

alter default privileges in schema npc revoke all on tables from public, anon, authenticated;
alter default privileges in schema npc revoke all on sequences from public, anon, authenticated;
alter default privileges in schema npc revoke all on functions from public, anon, authenticated;
alter default privileges in schema npc grant all on tables to service_role;
alter default privileges in schema npc grant all on sequences to service_role;
