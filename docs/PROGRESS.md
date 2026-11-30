# 진행 상황

세션을 새로 시작하면 이 파일과 `docs/DESIGN.md`를 먼저 읽는다. 작업 단위가 끝날 때마다 갱신한다.

## 현재 (2026-11-30 기준)

- 설계: D-001~D-013 확정, D-014(D-004 1단계 설계) 확정. 요구사항 R-001~R-005 확정, R-006(위키 연계) 보류
- PR #1 (규칙·초기 설계 문서): 병합됨
- PR #2 (TypeScript 초기 구성): 병합됨 (2026-11-30, 사용자 승인)
- PR #3 (D-012 LLM 호출 계층): 병합됨 (2026-11-30)
- PR #4 (D-013 데이터 저장소): 병합됨 (2026-11-30). DB에는 아직 아무것도 만들지 않음
- PR #6 (D-014 설계): 병합됨 (2026-11-30). #5는 기준 브랜치 삭제로 닫혀 #6으로 대체
- PR #7 (D-014-A 마이그레이션): 병합됨. **IDEA WIKI DB에 적용 완료** (2026-11-30, 사용자 승인, Supabase 마이그레이션 이름 `npc_init`). advisors의 `npc` 관련 항목은 의도된 "RLS 정책 없음"(INFO)뿐
- PR #8 (D-014-B 순수 로직·메모리 저장소): 병합됨
- PR #9 (D-014-C Supabase 저장소·CLI·예시): 병합됨. RPC 마이그레이션 `npc_save_turn` **IDEA WIKI 적용 완료**(2026-11-30, 사용자 승인). 오류 경로 6가지를 롤백 트랜잭션으로 확인
- **Supabase 실제 연결 완료** (2026-11-30): 사용자가 Data API에 `npc` 노출, `.env` 작성. 예시 인물 2명·지식 4개를 DB에 넣음. `qwen3:8b`로 실제 대화·저장 확인(시험 대화방 3개 남아 있음)
- D-012 추가: 생각 분량 옵션 `LLM_REASONING_EFFORT` (qwen3용)
- 3060 PC Ollama: `D:\Ollama\app`에 설치, 모델 `D:\Ollama\models`. 설치 직후 앱이 서버를 못 띄워서 `ollama serve`를 직접 실행 중. 재부팅 후 앱이 D 경로로 서버를 띄우는지 확인 필요
- 소스 코드: `src/llm/`, `src/persona/`, `src/knowledge/`, `src/dialogue/`, `src/store/`(메모리·Supabase), `src/cli/`, `src/config.ts`. 단위 테스트 125개. `@supabase/supabase-js` 2.106.2 (첫 런타임 의존성). 진입점은 아직 LLM을 쓰지 않음

## 다음 작업

1. **D-002 후보 모델 비교** — 1차 비교 완료(`docs/MODEL_EVAL.md`, 잠정: EXAONE 우세·라이선스 확인 필요). 사용자 선택 대기 → 3회 반복·5060 확인 → (계획: `docs/MODEL_EVAL.md`, 메모리 모드로 가능): 한국어 역극용 7~9B 모델 2~3개를 같은 프롬프트로 비교 (D-012 `listModels`·`chat` 사용). 3060 PC: Ollama를 `D:\Ollama`에 설치, 모델 저장 위치는 `OLLAMA_MODELS=D:\Ollama\models` (C 드라이브 사용 금지, 사용자 지시)

## 협업 모델 (2026-11-30 사용자 지시)

- 사용자 원문: "6.2 sol + 5.5 opus로 간다"
- Codex 쪽 모델: GPT-6.2 Sol (2026-11-30 사용자 확인). Claude 쪽: Claude Opus 5.5
- Codex 위임 시 `--model`로 지정한다. CLI용 정확한 모델 ID는 첫 위임 때 확인해 여기에 적는다

## 사용자 확인 대기

- D-002: 1차 비교 원문(`data/model-eval/2026-11-30T02-46-43.md`)을 보고 모델 선택

## 참고 (작업 환경)

- Codex 샌드박스에서는 `.git`이 읽기 전용이라 Codex가 커밋하지 못한다. 커밋·push는 Claude가 한다
