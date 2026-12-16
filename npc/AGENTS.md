# NPC 시뮬레이션

이데아(idea) 저장소의 `npc/` 모듈이다. 저장소 루트 `AGENTS.md`와 상위 공용 규칙(`D:\AI_Projects\AGENTS.md`)을 따르고, 이 파일의 규칙이 그보다 우선한다. 명령은 모두 `npc/` 폴더에서 실행한다.

## 프로젝트 개요

- 목적: 설정을 가진 AI 인물(NPC)을 만들고, 역극 채팅앱에서 대화 상대로 불러올 수 있게 한다
- 2026-12-16 별도 저장소(`Mukwimyo/npc-simulation`)에서 idea 저장소의 `npc/`로 합쳤다(커밋 기록 유지). 아래 문서에 나오는 `../idea`는 저장소 루트(역극 앱)를 뜻한다
- 관련 프로젝트
  - 저장소 루트 — 역극 채팅앱 (React + Vite + Supabase, GitHub Pages 배포). 아직 미연동
  - `../idea_wiki`(저장소 밖) — 설정 위키 앱 (React + Vite + Supabase). 인물 설정의 출처 후보
- 역극 앱 쪽 코드(`npc/` 밖)와 역극 앱 DB를 바꾸는 연동 작업은 설계 문서로 남기고 사용자 승인을 받은 뒤 진행한다. 역극 앱 규칙(`supabase/migrations/` 수정 금지 등)은 그대로 적용된다
  - IDEA WIKI Supabase 프로젝트의 `npc` 스키마는 이 모듈의 저장소로 쓴다 (`docs/DESIGN.md` D-013). 그 밖의 스키마·설정은 건드리지 않고, DB 변경은 적용 전에 사용자 확인을 받는다
- 기술 스택: Node.js + TypeScript (`docs/DESIGN.md` D-005)
- AI 모델: 로컬 Ollama 우선, 클라우드로 교체 가능한 구조 (D-001·D-002)
- 작업 환경: 두 PC(3060 12GB / 5060 8GB)에서 이어서 작업. 기본 모델은 8GB에서 돌아가야 한다 (D-002·D-006)
- 설계와 결정 사항은 `docs/DESIGN.md`를 기준으로 한다
- 진행 상황과 다음 작업은 `docs/PROGRESS.md`에 있다. 세션 시작 시 먼저 읽는다

## 폴더 구조

- `docs/` — 설계·결정 문서
- `src/` — 소스. 테스트는 대상 파일 옆에 `*.test.ts`로 둔다 (통합 테스트가 필요하면 `test/`)
- `data/` — 로컬 데이터(기억, 로그). 저장소에 넣지 않는다 (D-006)

## 작업 완료 기준 (검증 명령)

완료 보고 전에 아래 명령을 실행한다. 실행하지 못했으면 그렇게 보고한다. 처음 받은 PC에서는 `npm ci`를 먼저 실행한다.

- 타입 검사: `npm run typecheck`
- 빌드: `npm run build`
- 테스트: `npm test`
- 린트/포맷: `npm run lint`, `npm run format:check` (고칠 때는 `npm run format`. Markdown은 포맷 대상에서 뺀다)

## 문서

- 설계 문서는 `docs/`에 두고, 기능·결정마다 ID(예: `D-001`)를 붙인다
- Codex에 위임할 때는 문서 경로와 ID로 지시한다

## 프로젝트 규칙

- 작업은 브랜치(`claude/<작업명>`, `codex/<작업명>`)에서 하고 PR로 `main`에 병합한다
- 두 PC에서 작업하므로 작업 시작 전 `git pull`, 작업 끝에 브랜치를 push한다
