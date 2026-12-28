# NPC 시뮬레이션 설계

상태 표기: **제안** = 사용자 확정 전 / **확정** = 사용자 승인됨

## 전제 조건 (2026-11-30 확인, D-001~D-006 같은 날 확정)

- 작업 PC: RTX 3060 12GB (주 작업) / 집 PC: RTX 5060 8GB. 두 PC에서 이어서 작업할 수 있어야 한다
- 채팅앱(`../idea`) 사용자: 취미용 2명. 상용화 가능성 있음
- NPC 목표: 설정대로 대화 + 기억 + 스스로 행동

## 결정 사항

### D-001 AI 모델: 로컬 우선, 교체 가능한 구조 — 확정

- 개발·취미 운영은 로컬 LLM(Ollama)으로 한다. 비용이 없고 역극 내용 제한이 적다
- 모델 호출은 공통 인터페이스(`LLMProvider`) 뒤에 둔다. Ollama와 OpenAI 호환 API를 같은 방식으로 호출하므로, 설정만 바꿔 클라우드 API로 전환할 수 있다
- 상용화 시 클라우드 API 또는 GPU 서버로 전환한다. 코드 변경 없이 설정으로 바꾸는 것을 목표로 한다

### D-002 모델 기준: VRAM 8GB에 맞춘다 — 확정

- 두 PC 중 작은 쪽(8GB)이 기준이다. 7~9B급 모델, Q4 양자화
- 한국어 역극 품질을 기준으로 후보 모델 2~3개를 같은 프롬프트로 비교한 뒤 정한다 (D-005 이후 진행)
- 12GB PC에서만 쓰는 더 큰 모델은 선택 사항으로 두고, 기본값은 두 PC에서 모두 돌아가는 모델로 한다
- **결정 (2026-11-30, 사용자: "EXAONE으로 정하고")**: 기본 모델은 `exaone3.5:7.8b`(Ollama, Q4, 약 4.8GB). 근거는 `docs/MODEL_EVAL.md` 1차 비교(한국어 품질·지식 반영이 qwen3:8b보다 낫다). 5060 PC 확인은 아직 남았다
- **라이선스 제약** (공식 라이선스 파일 "EXAONE AI Model License Agreement 1.1 - NC" 기준, 2026-11-30 확인):
  - 연구 목적(평가·시험·실험)으로만 쓸 수 있고, 모델과 **출력**을 수익이 나는 제품·서비스에 쓰려면 LG AI Research의 별도 상업 라이선스가 필요하다 → 상용화(D-001) 때는 모델을 바꾸거나 라이선스를 받는다
  - 모델과 **출력**으로 다른 모델을 만들거나 개선하는 것도 금지한다 → **D-010-3(로그를 파인튜닝 데이터로 쓰기)은 EXAONE이 만든 발화에는 적용할 수 없다.** 로그의 `generations.model`로 어떤 모델이 만든 발화인지 구분할 수 있으므로, 내보낼 때 EXAONE 발화를 뺀다

### D-003 채팅앱 연동: NPC 실행기가 Supabase에 봇으로 접속 — 확정

- PC에서 돌아가는 NPC 실행기가 Supabase Realtime을 구독해 메시지를 읽고, 봇 계정으로 답장을 쓴다
- PC가 바깥으로 접속하는 방식이라 포트를 열 필요가 없다
- PC가 꺼져 있으면 NPC는 "오프라인" 상태로 둔다. 취미용 2인 운영에서는 받아들일 수 있는 제약이다
- 상용화 시 같은 실행기를 서버로 옮긴다
- 실제 연동은 시뮬레이션이 혼자 돌아간 뒤에 한다. `../idea` 쪽 변경(봇 계정, 테이블 등)은 별도 설계로 그 프로젝트에서 진행한다

### D-004 NPC 구조: 대화 → 기억 → 자율 행동 순서로 단계 구현 — 확정

1. **대화**: 인물 설정(성격, 말투, 배경)으로 대답
2. **기억**: 대화와 사건을 기억으로 저장하고, 관련된 기억을 꺼내 대답에 반영
3. **자율 행동**: 시뮬레이션 시계(tick)마다 NPC가 상황을 보고 계획을 세워 행동. 예: 먼저 말 걸기, 장소 이동, 다른 NPC와 상호작용

- 인물 설정은 처음에는 이 프로젝트의 파일로 관리한다. 나중에 `../idea_wiki`에서 가져오는 방식을 검토한다
- (D-014) 인물 설정 기준을 DB로 바꾸고, 파일은 가져오기용으로만 쓴다

### D-005 언어: Node.js + TypeScript — 확정

- 연동할 두 앱이 JavaScript + Supabase라서 `supabase-js`를 그대로 쓰고, 나중에 코드를 공유하기 쉽다
- Ollama와 OpenAI 호환 API는 HTTP 호출이라, Python 전용 AI 라이브러리가 꼭 필요하지 않다
- 자율 행동은 상태가 복잡해지므로 타입 검사가 있는 TypeScript를 쓴다 (두 앱은 JavaScript)

### D-006 두 PC 작업 환경 — 확정

- git + GitHub 비공개 저장소로 코드를 동기화한다
- 모델 파일, 기억 데이터, `.env`는 저장소에 넣지 않는다. 각 PC에서 `ollama pull <모델>`로 받는다
- 설정 예시는 `.env.example`에 두고, 쓰는 모델 이름은 설정 파일에 고정한다
- Node 버전은 `.nvmrc` 또는 `package.json`의 `engines`로 고정한다
- 예외 (2026-11-30, 사용자: "대화 내용도 같이 올려줘"): 기억 평가 보고서(`scripts/memory-eval.ts` 출력)는 `docs/eval/`에 복사해 저장소에 넣는다. 예시 인물과 고정 시험 대화만 담겨 개인 데이터가 아니다. 실제 사용 대화·기억·로그는 계속 넣지 않는다

### D-011 개발 도구 구성 — 확정 (2026-11-30, 초기 구성 요청에 따라 기본값으로 정함)

- Node 24 (`.nvmrc`, `engines: >=24`), ESM(`"type": "module"`)
- TypeScript strict. 개발 실행은 `tsx`, 배포 빌드는 `tsc`로 `dist/`에 출력
- 테스트 Vitest, 린트 ESLint(typescript-eslint), 포맷 Prettier
- 단일 패키지로 시작한다. 관리자 GUI(D-008)를 만들 때 workspace로 나눌지 정한다
- LLM 접속 설정은 `.env`(`LLM_BASE_URL`, `LLM_API_KEY`)에 둔다. 모델 이름은 D-002 비교 후 설정 파일에 고정한다

### D-012 LLM 호출 계층 (`LLMProvider`) — 확정 (2026-11-30, 사용자가 설계를 Claude에 맡김)

D-001의 공통 인터페이스를 구체화한다. 구분: **신규** (`src/`에 LLM 관련 코드 없음).

#### 범위

- 포함: 인터페이스, OpenAI 호환 API 구현 1개, 설정 읽기, 오류 타입, 단위 테스트
- 제외(나중에 별도 ID로): 스트리밍, 자동 재시도, 대화방→메시지 변환(D-009), 로그 저장(D-010), 프롬프트 조립

#### 결정

1. **구현은 하나: `OpenAICompatibleProvider`**. Ollama 전용 API(`/api/chat`) 대신 OpenAI 호환 엔드포인트(`{baseUrl}/chat/completions`)를 쓴다. 같은 코드로 Ollama와 클라우드를 모두 호출한다(D-001). SDK 없이 Node 내장 `fetch`로 호출하고, 런타임 의존성을 추가하지 않는다
2. **스트리밍 안 함**. 1단계는 시뮬레이션 안에서 완성된 발화를 주고받고, 채팅앱 연동(D-003)도 완성된 메시지를 쓰는 방식이라 필요가 없다. 필요해지면 `chatStream()`을 추가한다
3. **메시지는 `role` + `content`만**. 다자 대화에서 화자 구분은 호출하는 쪽(D-009)이 `content`에 이름을 넣는 방식으로 처리한다. OpenAI의 `name` 필드는 Ollama 등에서 무시될 수 있어 쓰지 않는다
4. **평가 로그(D-010)를 위해 실제 사용한 값을 돌려준다**. 응답에 서버가 보고한 모델 이름, 실제 적용한 생성 옵션, 소요 시간, 토큰 수(있으면)를 담는다. 보낸 메시지는 호출하는 쪽이 이미 갖고 있으므로 다시 담지 않는다
5. **재시도는 호출하는 쪽이 정한다**. 오류에 `retryable` 표시만 한다
6. **설정은 환경 변수 객체를 받아 읽는다**. `.env` 파일 읽기는 진입점에서만 한다(아래 "설정"). 설정 모듈은 순수 함수라 테스트하기 쉽다

#### 파일

| 파일 | 내용 |
|---|---|
| `src/llm/types.ts` | 타입 정의 |
| `src/llm/errors.ts` | `LLMError` |
| `src/llm/config.ts` | `loadLLMConfig()` |
| `src/llm/openai-compatible.ts` | `OpenAICompatibleProvider` |
| `src/llm/index.ts` | 위 항목을 다시 내보내기 |
| `src/llm/*.test.ts` | 단위 테스트 (대상 파일 옆) |

#### 타입

```ts
export type ChatRole = 'system' | 'user' | 'assistant';

export interface ChatMessage {
  role: ChatRole;
  content: string;
}

export interface ChatOptions {
  temperature?: number;
  maxTokens?: number; // 요청 본문에는 max_tokens로 보낸다
  stop?: string[];
}

export interface ChatRequest extends ChatOptions {
  messages: ChatMessage[]; // 비어 있으면 호출 전에 LLMError('invalid_request')
  model?: string; // 없으면 설정의 기본 모델 (D-002 모델 비교 때 덮어쓴다)
  timeoutMs?: number; // 없으면 설정값
  signal?: AbortSignal; // 호출하는 쪽의 취소
}

export type FinishReason = 'stop' | 'length' | 'other';

export interface ChatResponse {
  content: string;
  model: string; // 응답의 model. 응답에 없으면 요청한 모델
  finishReason: FinishReason; // 'stop' | 'length' 외 값이나 누락은 'other'
  options: ChatOptions & { model: string }; // 실제로 보낸 값 (D-010 로그용)
  usage?: { promptTokens: number; completionTokens: number };
  latencyMs: number;
}

export interface LLMProvider {
  readonly name: string; // 로그용 식별자. 예: 'openai-compatible'
  chat(request: ChatRequest): Promise<ChatResponse>;
  listModels(): Promise<string[]>; // GET {baseUrl}/models. 접속 확인(D-003 오프라인 판단)과 D-002 비교에 쓴다
}
```

- `exactOptionalPropertyTypes`가 켜져 있으므로, 값이 없는 옵션은 요청 본문·`options`에 키 자체를 넣지 않는다

#### 오류

```ts
export type LLMErrorKind =
  | 'invalid_request' // 호출 전 검증 실패 (빈 messages 등)
  | 'network' // fetch 자체 실패 (서버 꺼짐, DNS 등)
  | 'timeout' // timeoutMs 초과
  | 'aborted' // 호출하는 쪽 signal로 취소
  | 'http' // 2xx가 아닌 응답
  | 'invalid_response'; // JSON 아님, choices 없음, content가 문자열 아님

export class LLMError extends Error {
  readonly kind: LLMErrorKind;
  readonly status?: number; // kind가 'http'일 때
  readonly retryable: boolean;
  // cause는 Error 표준 옵션으로 원래 오류를 담는다
}
```

- `retryable`: `network`, `timeout`, `http`의 408·429·5xx는 `true`. 나머지는 `false`
- `http` 오류 메시지에 응답 본문 앞부분(최대 500자)을 넣는다. 요청 헤더(API 키)는 메시지·`cause`에 넣지 않는다
- 타임아웃과 외부 취소는 `AbortSignal.timeout()`과 `AbortSignal.any()`로 합치고, 어느 쪽 때문에 멈췄는지 구분해 `timeout`/`aborted`로 나눈다

#### 설정

```ts
export interface LLMConfig {
  baseUrl: string; // 끝의 '/'는 제거해서 저장
  apiKey?: string; // 빈 문자열이면 없음으로 본다
  model: string;
  timeoutMs: number;
}

export function loadLLMConfig(env?: Record<string, string | undefined>): LLMConfig; // 기본값 process.env
```

| 환경 변수 | 기본값 | 검증 |
|---|---|---|
| `LLM_BASE_URL` | `http://localhost:11434/v1` | `new URL()`로 파싱 가능, http/https |
| `LLM_API_KEY` | 없음 | — |
| `LLM_MODEL` | 없음 (**필수**) | 비어 있지 않은 문자열 |
| `LLM_TIMEOUT_MS` | `120000` | 양의 정수 |

- 검증 실패는 `LLM_` 변수 이름이 들어간 한국어 메시지의 `Error`를 던진다 (`LLMError` 아님, 시작 시 설정 오류이므로)
- 타임아웃 기본값이 긴 이유: Ollama는 첫 호출 때 모델을 VRAM에 올리느라 수십 초 걸릴 수 있다
- 모델 기본값은 두지 않는다. D-002 비교 전이라 정해진 모델이 없고, 잘못된 모델로 조용히 돌아가는 것보다 시작 시 알리는 편이 낫다
- `.env.example`에 `LLM_MODEL=`과 `LLM_TIMEOUT_MS=120000`을 설명 주석과 함께 추가한다
- `.env` 읽기: 진입점에서 Node 내장 `process.loadEnvFile()`을 쓴다(파일이 없으면 넘어간다). 이번 범위에서는 진입점(`src/index.ts`)을 바꾸지 않고, 진입점에서 LLM을 처음 쓰는 작업(D-004 1단계)에서 넣는다

#### 구현 세부

- 생성자: `new OpenAICompatibleProvider(config: LLMConfig, deps?: { fetch?: typeof fetch; now?: () => number })`. 테스트에서 `fetch`와 시계를 바꿔 넣는다
- 헤더: `Content-Type: application/json`. `apiKey`가 있을 때만 `Authorization: Bearer <apiKey>`
- 요청 본문: `{ model, messages, stream: false, temperature?, max_tokens?, stop? }`
- 응답 해석: `choices[0].message.content`, `choices[0].finish_reason`, `model`, `usage.prompt_tokens`/`usage.completion_tokens`(둘 다 숫자일 때만 `usage`를 채운다)
- `listModels()`: 응답 `data[].id`를 배열로 돌려준다. 오류 처리는 `chat()`과 같다 (`timeoutMs`는 설정값)

#### 테스트 (실제 Ollama 없이)

`fetch`를 가짜로 바꿔 넣어 다음을 확인한다.

- 설정: 기본값, `LLM_MODEL` 누락·잘못된 URL·잘못된 타임아웃 오류, 끝 `/` 제거, 빈 API 키
- 요청: URL, 본문(옵션 없을 때 키 없음 포함), `Authorization` 헤더 유무, `request.model` 덮어쓰기
- 응답: 정상 해석, `finishReason` 매핑, `usage` 유무, 응답에 `model`이 없을 때 요청 모델 사용
- 오류: 빈 messages, 네트워크 실패, HTTP 400(`retryable` false)·429·500(true), JSON 아님, choices 비어 있음, 타임아웃, 외부 취소
- `listModels()` 정상·오류

실제 서버 확인용 통합 테스트는 선택이다. 넣는다면 `test/llm.integration.test.ts`에 두고, `LLM_INTEGRATION=1`일 때만 실행한다(기본 `npm test`에서는 건너뜀).

#### 추가: 생각 분량 (`reasoningEffort`) — 2026-11-30

- `ChatOptions.reasoningEffort?: 'none' | 'low' | 'medium' | 'high'` → 요청 본문 `reasoning_effort`. 요청에 없으면 설정 `LLM_REASONING_EFFORT`(선택), 둘 다 없으면 보내지 않는다. 실제로 보낸 값은 `options`에 남긴다(D-010)
- 이유: `qwen3:8b`는 생각 모드가 기본으로 켜져 있어, 생각이 `max_tokens`(300)를 다 써 대답이 비거나 잘렸다. `none`이면 생각 없이 대답한다(Ollama 0.40.19에서 확인, 응답 평균 5.5초 → 0.7초)

#### 알려진 제약

- Ollama의 OpenAI 호환 엔드포인트는 요청마다 컨텍스트 길이(`num_ctx`)를 지정할 수 없다. 긴 프롬프트가 잘릴 수 있으므로 D-002 모델 비교 때 Ollama 서버 설정(`OLLAMA_CONTEXT_LENGTH`) 또는 Modelfile로 정한다

### D-013 데이터 저장소: IDEA WIKI Supabase 프로젝트의 `npc` 스키마 — 확정 (2026-11-30)

구분: **신규**. 사용자 지시: "supabase idea_wiki의 공간을 빌려 쓰자"

#### 배경

- 저장할 데이터: 대화 로그·평가(D-010), 지식 항목·이벤트(D-007), 인물 설정(D-004·R-003), 나중에 기억(D-004 2단계)
- 두 PC에서 같은 데이터를 써야 하므로 클라우드 DB를 쓴다. D-006의 "기억 데이터는 저장소에 넣지 않는다"는 그대로 지킨다(git이 아니라 DB에 둔다)
- Supabase 무료 플랜은 활성 프로젝트가 2개까지라, 새 프로젝트를 만들지 않고 `../idea_wiki`가 쓰는 Supabase 프로젝트 **IDEA WIKI**에 함께 둔다

#### 결정

1. **전용 스키마 `npc`에만 만든다.** 위키가 쓰는 `public` 스키마와 그 테이블은 읽지도 바꾸지도 않는다. 이름이 겹치지 않고, 나중에 스키마째로 옮기기 쉽다
2. **접근은 NPC 실행기(로컬 Node)만 한다.** `supabase-js`를 `db: { schema: 'npc' }`로 만들고, service role 키를 `.env`에 둔다. 관리자 GUI(D-008)도 브라우저에서 바로 DB를 부르지 않고 로컬 실행기를 거친다
3. **위키 사용자가 `npc` 데이터에 접근하지 못하게 한다.** `npc`의 모든 테이블에 RLS를 켜고 `anon`·`authenticated` 정책은 만들지 않는다. `anon`·`authenticated`의 `npc` 스키마 권한도 회수한다. service role은 RLS를 우회하므로 실행기는 영향이 없다
4. **스키마 변경은 이 저장소의 마이그레이션 SQL로 관리한다**(`supabase/migrations/`). IDEA WIKI DB에 적용하기 전에 사용자에게 SQL과 함께 확인받는다
5. **`npc` 스키마 밖을 바꾸는 작업은 따로 확인받는다.** 예: 기억 검색에 필요한 `vector` 확장(pgvector) 설치, Data API 노출 스키마에 `npc` 추가(대시보드 설정). 이 둘은 프로젝트 전체 설정이라 위키에도 영향이 있다
6. 테이블 구조는 각 기능 설계(D-004 1단계 등)에서 정한다. 이 결정은 위치와 접근 방식만 정한다

#### 용량 (2026-11-30 확인)

- 현재 DB 크기 12MB / 무료 한도 500MB (위키와 함께 쓴다)
- 대화 로그가 가장 크다(발화당 프롬프트 포함 약 5~8KB 추정). 위키 몫을 남기기 위해 로그 설계 때 프롬프트 중복 저장을 줄이는 방법(인물 설정 버전 참조 등)을 검토한다
- 위키를 쓰는 동안은 프로젝트가 활성 상태라, 무료 플랜의 1주 비활성 정지 위험이 줄어든다

#### 위험과 대응

- **위키와 운명 공동체**: IDEA WIKI 프로젝트가 정지·삭제되거나 용량이 차면 둘 다 영향받는다. 용량은 주기적으로 확인한다
- **service role 키 노출 위험**: 이 키는 위키 데이터까지 쓸 수 있다. `.env`에만 두고, 저장소·로그·관리자 GUI 응답에 넣지 않는다
- **상용화 시**: `npc` 스키마를 별도 Supabase 프로젝트로 옮긴다(D-003의 서버 이전과 함께)

#### 설정 (구현할 때 `.env.example`에 추가)

| 환경 변수 | 내용 |
|---|---|
| `SUPABASE_URL` | IDEA WIKI 프로젝트 URL |
| `SUPABASE_SERVICE_ROLE_KEY` | service role 키 (비밀) |

### D-014 D-004 1단계: 인물 설정 + 대화방 대화 — 확정 (2026-11-30, 사용자: "추천대로 해 줘")

구분: **신규** (`src/`에는 LLM 호출 계층만 있고 인물·대화방·저장소 코드는 없음). D-007·D-009·D-010·D-012·D-013을 반영한다.

#### 범위

- 포함: 인물 설정(지역·소속 포함), 지식 항목과 공개 범위 거르기(D-007), 대화방·참여자·발화, 다음 화자 고르기(D-009), 프롬프트 조립, 응답 다듬기, 생성 로그(D-010-1·3), 평가 저장(R-005), CLI 대화 화면, 저장소 2종(Supabase·메모리)
- 제외(나중에 별도 ID로): 기억(D-004 2단계), 자율 행동, 소문 전파, 이벤트가 성격에 따라 다르게 미치는 영향, 나쁜 예 프롬프트(D-010-2), 관리자 GUI(D-008), 채팅앱 연동(D-003), LLM으로 화자 고르기, 스트리밍

#### 결정

1. **인물 설정은 DB가 기준이다.** D-004의 "처음에는 파일로 관리"를 바꾼다: 두 PC에서 같은 설정을 써야 하고(D-013), 로그가 설정 버전을 참조해야 하기 때문이다. 편집은 JSON 파일을 CLI로 가져오는 방식으로 하고(GUI 전까지), 실제 인물 파일은 `data/`에 둔다(저장소 제외). 저장소에는 예시 `examples/personas/*.json`만 둔다
2. **인물 설정은 버전으로 저장한다.** 가져올 때마다 새 버전 행을 만들고, 생성 로그는 버전 ID를 참조한다
3. **프롬프트는 통째로 저장하지 않고 다시 만들 수 있게 저장한다**(D-013 용량). 시스템 프롬프트는 해시로 중복을 없앤 `prompt_snapshots`에 한 번만 저장하고, 생성 로그에는 스냅샷 ID + 히스토리에 넣은 발화 ID 목록 + 프롬프트 형식 버전(`prompt_format`)을 남긴다. 같은 입력이면 같은 메시지가 나오도록 변환을 결정적으로 만든다. 발화당 로그는 수백 바이트로 추정한다
4. **다음 화자는 규칙으로 고른다**(LLM 호출 없이, 8GB 응답 속도 때문). 아래 "화자 고르기"
5. **저장소는 인터페이스(`NpcStore`) 뒤에 둔다.** 구현은 `SupabaseStore`와 `MemoryStore` 두 개다. 테스트와 DB 없이 써 보기(`NPC_STORE=memory`)에 메모리 구현을 쓴다
6. **첫 화면은 CLI다.** GUI(D-008) 전까지 터미널 REPL로 대화·평가한다

#### 데이터 (`npc` 스키마, `supabase/migrations/`)

모든 테이블에 RLS를 켜고 정책은 만들지 않는다(D-013-3). 기본 키는 `uuid`(`gen_random_uuid()`), 시각은 `timestamptz default now()`.

| 테이블 | 주요 열 | 비고 |
|---|---|---|
| `personas` | `id`, `slug` unique, `current_version_id`, `created_at`, `archived_at` | 인물 식별. 이름 등은 버전에 |
| `persona_versions` | `id`, `persona_id`, `version` int, `profile` jsonb, `created_at` | (`persona_id`,`version`) unique |
| `knowledge_items` | `id`, `title`, `content`, `kind`(`fact`·`event`), `visibility`(`public`·`region`·`affiliation`·`private`), `scope` text[], `starts_at`, `ends_at`, `created_at` | `scope`: 지역명·소속명·인물 slug 목록. `public`이면 빈 배열 |
| `rooms` | `id`, `title`, `setting` text, `created_at`, `closed_at` | `setting`: 장소·상황 설명 |
| `room_participants` | `id`, `room_id`, `persona_id` null, `user_name` null, `joined_at`, `left_at` | 둘 중 하나만 채운다(check) |
| `messages` | `id` bigint identity, `room_id`, `participant_id`, `content`, `created_at` | 정렬은 `id` |
| `prompt_snapshots` | `id`, `sha256` unique, `content` | 시스템 프롬프트 본문 |
| `generations` | `id`, `message_id` unique, `persona_version_id`, `prompt_snapshot_id`, `history_message_ids` bigint[], `prompt_format`, `provider`, `model`, `options` jsonb, `finish_reason`, `usage` jsonb null, `latency_ms`, `raw_content` text null, `created_at` | `raw_content`는 다듬기 전 출력이 저장 내용과 다를 때만 |
| `ratings` | `id`, `message_id`, `verdict`(`good`·`bad`), `reason` text, `created_at` | 한 발화에 여러 개 가능 |

`profile` 형식 (`src/persona/types.ts`의 `PersonaProfile`, 가져올 때 검증):

```ts
interface PersonaProfile {
  name: string;
  aliases?: string[]; // 호칭·별명. 화자 고르기의 이름 언급 판단에 쓴다
  summary: string; // 한 줄 소개 (나이·직업 등)
  region: string; // D-007 지역
  affiliations: string[]; // D-007 소속 (없으면 빈 배열)
  personality: string;
  speechStyle: string;
  background: string;
  interests?: string[];
  relationships?: { slug: string; description: string }[]; // 다른 인물에 대한 이 인물의 인식
  exampleLines?: string[]; // 말투 예시 대사 (최대 5개 권장)
}
```

#### 지식 거르기 (D-007 1단계분)

- 인물이 받는 항목: `public` 전부 + `region`이면 `scope`에 자기 지역 포함 + `affiliation`이면 자기 소속과 겹침 + `private`이면 `scope`에 자기 slug 포함
- 기간: `starts_at <= 지금`이고 (`ends_at`이 없거나 `지금 < ends_at`). 끝난 이벤트는 넣지 않는다(지난 일로 기억하는 것은 2단계)
- 개수가 많으면 `starts_at` 최신순(없으면 `created_at`)으로 글자 수 한도(`knowledgeCharBudget`, 기본 1500자)까지만 넣는다

#### 프롬프트 조립 (`prompt_format` = `"v1"`)

시스템 메시지 1개 + 히스토리. 시스템 메시지(한국어):

```
당신은 역극 속 인물 "{name}"이다. 아래 설정대로 {name}의 말과 행동만 쓴다.

[인물] {summary} / 지역: {region} / 소속: {affiliations}
[성격] {personality}
[말투] {speechStyle}
[배경] {background}
[관심사] {interests}            (있을 때만)
[말투 예시] - {exampleLines}     (있을 때만)
[아는 것] - {knowledge title}: {content}   (있을 때만)
[지금 상황] {room.setting}
[함께 있는 사람] {이름} — {relationships의 설명 또는 "처음 보는 사람"}
[규칙]
- {name}의 대사 한 번만 쓴다. 다른 사람의 대사나 반응을 쓰지 않는다
- 앞에 "{name}:" 같은 이름표를 붙이지 않는다
- 행동이나 표정은 *별표* 안에 짧게 쓴다
- 설정과 [아는 것]에 없는 일은 아는 척하지 않는다
- 1~3문장으로 짧게 말한다
```

히스토리 변환:

- 이 인물의 발화 → `assistant`(내용 그대로). 다른 참여자 발화 → `user`, `"{이름}: {내용}"`. 연속된 `user`는 줄바꿈으로 합친다
- 첫 메시지가 `assistant`면 앞에 `user` `"(대화가 시작된다)"`를 넣는다. 마지막이 `assistant`면(같은 인물이 이어 말하게 지정된 경우) `user` `"(이어서 말한다)"`를 붙인다. 발화가 없는 방이면 `user` `"(대화가 시작된다)"` 하나
- 최근 발화부터 거꾸로 `historyCharBudget`(기본 4000자)·`historyMaxMessages`(기본 30)까지 넣는다. 넣은 발화 ID를 로그에 남긴다
- 전체 길이 한도는 D-012 "알려진 제약"(Ollama 컨텍스트 길이)에 맞춰 D-002 비교 때 다시 정한다. 그래서 한도 값은 설정으로 둔다

#### 응답 다듬기

1. 앞쪽 이름표 제거: `{name}:`, `{name} :`, `**{name}**:`, `[{name}]` 등 (이름·별칭 모두)
2. 다른 참여자의 대사가 시작되는 줄(`^\s*(\*\*)?{다른 이름}(\*\*)?\s*:`)부터 잘라 버린다
3. 앞뒤 공백 정리. 결과가 비면 1회 다시 생성하고, 그래도 비면 오류(`DialogueError('empty_response')`)
- 원래 출력과 다르면 `raw_content`에 원문을 남긴다(D-010-3)
- stop 시퀀스는 공급자마다 개수 제한이 달라 쓰지 않는다

#### 화자 고르기

참여 중인(`left_at` 없음) NPC만 대상이다. 순서대로 판단한다.

1. 호출하는 쪽이 지정하면 그 인물(CLI `/who`)
2. 마지막 발화에 NPC의 이름·별칭이 나오면, 마지막 화자를 뺀 NPC 중 가장 먼저 언급된 인물
3. 그 밖에는 마지막 화자를 뺀 NPC 중 가장 오래전에 말한 인물(말한 적 없으면 가장 오래된 것으로 본다). 같으면 참여 순서
- NPC가 1명이고 그 인물이 마지막 화자여도 고른다(사용자와 1:1)

진행 방식:

- 사용자가 있는 방: 사용자가 말하면 NPC가 `npcTurnsPerUserTurn`(기본 1)번 말하고 사용자 입력을 기다린다
- NPC만 있는 방: `/next [n]`으로 n번 진행한다(기본 1, 최대 10)

#### 파일

| 파일 | 내용 |
|---|---|
| `src/persona/types.ts`, `validate.ts` | `PersonaProfile`, JSON 검증 |
| `src/knowledge/filter.ts` | 공개 범위·기간 거르기 |
| `src/dialogue/prompt.ts` | 프롬프트 조립 (`buildPrompt`, 결정적, 순수 함수) |
| `src/dialogue/postprocess.ts` | 응답 다듬기 |
| `src/dialogue/speaker.ts` | 화자 고르기 (순수 함수) |
| `src/dialogue/room-service.ts` | 한 턴 진행: 화자 → 프롬프트 → `LLMProvider.chat` → 다듬기 → 발화·로그 저장 |
| `src/store/types.ts` | `NpcStore` 인터페이스 |
| `src/store/memory.ts`, `supabase.ts` | 저장소 구현 |
| `src/config.ts` | 저장소·대화 설정 읽기 (D-012 `loadLLMConfig`와 같은 방식) |
| `src/cli/*.ts` | CLI 명령 |
| `supabase/migrations/<시각>_npc_init.sql` | 위 테이블 |
| `examples/personas/*.json`, `examples/knowledge.json` | 예시 (가상의 인물 2명 이상) |

- 런타임 의존성 `@supabase/supabase-js`를 추가한다(첫 런타임 의존성). `SupabaseStore`만 쓴다

#### CLI

```
npm run persona -- import <파일.json>   # 새 인물 또는 새 버전
npm run persona -- list
npm run knowledge -- import <파일.json>  # 항목 배열
npm run knowledge -- list
npm run chat -- new --title <제목> --setting <상황> --npc <slug> [--npc <slug> ...] [--user <이름>]
npm run chat -- open <roomId>
npm run chat -- rooms
```

대화 중 입력: 일반 문장 = 사용자 발화 / `/next [n]` / `/who <이름>` / `/rate good|bad <사유>`(직전 NPC 발화) / `/rate <번호> good|bad <사유>` / `/leave <이름>`·`/join <slug>` / `/quit`. 화면에 각 발화를 `[번호] 이름: 내용`으로 보여 준다.

- `.env`는 CLI 진입점에서 `process.loadEnvFile()`로 읽는다(D-012 "설정")

#### 설정 (`.env.example`에 추가)

| 환경 변수 | 기본값 | 내용 |
|---|---|---|
| `NPC_STORE` | `supabase` | `supabase` 또는 `memory`(종료하면 사라짐) |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | 없음 | `NPC_STORE=supabase`일 때 필수 (D-013) |
| `DIALOGUE_TEMPERATURE` | `0.5` | 2026-11-30 0.8→0.5 (지어내기 감소, `docs/MODEL_EVAL.md`) |
| `DIALOGUE_MAX_TOKENS` | `300` | |
| `DIALOGUE_HISTORY_CHARS` | `4000` | |
| `DIALOGUE_HISTORY_MESSAGES` | `30` | |
| `DIALOGUE_KNOWLEDGE_CHARS` | `1500` | |

#### 테스트 (실제 LLM·DB 없이)

- 프롬프트: 섹션 생략 조건, 히스토리 변환(합치기·시작·이어 말하기), 한도 자르기와 넣은 ID, 같은 입력 → 같은 출력
- 지식 거르기: 범위 4종, 기간 경계, 글자 수 한도
- 다듬기: 이름표 형식들, 다른 사람 대사 자르기, 빈 결과
- 화자: 지정, 이름·별칭 언급, 가장 오래전 화자, 1:1, 나간 참여자 제외
- 대화 진행: 가짜 `LLMProvider` + `MemoryStore`로 발화·생성 로그·스냅샷 중복 제거·평가 저장
- 인물 JSON 검증 오류 메시지
- `SupabaseStore` 통합 테스트는 선택(`NPC_INTEGRATION=1`일 때만)

#### 구현 순서 (Codex 위임 단위)

1. **D-014-A** 마이그레이션 SQL. Claude가 리뷰한 뒤 **사용자 확인을 받고** IDEA WIKI에 적용한다(D-013-4)
2. **D-014-B** 순수 로직 + `MemoryStore` + 대화 진행 + 테스트 (DB·LLM 없이 완료 가능)
3. **D-014-C** `SupabaseStore` + CLI + 예시 파일

#### 구현 메모 (2026-11-30, D-014-B 리뷰)

- **알려진 제약 — 프롬프트 재현**: 히스토리 이름표는 각 참여자의 *현재* 인물 버전 이름을 쓴다. 생성 뒤에 다른 인물의 이름이 바뀌면 `history_message_ids`와 스냅샷만으로는 당시 이름표를 정확히 재현하지 못한다. 이름 변경은 드물어 1단계에서는 받아들인다. 정확한 재현이 필요해지면 `generations`에 참여자별 버전 ID를 추가한다
- 다시 들어온 NPC는 참여자 ID가 달라도 `persona_id`가 같으면 같은 인물의 발화(`assistant`)로 다룬다
- `NpcStore.saveGeneratedTurn`은 발화·스냅샷·생성 로그(·평가)를 한 번에 저장하고, `expectedLastMessageId`로 그사이 다른 발화가 끼어들지 않았는지 확인한다
- **D-014-C에서 할 일**: Data API는 여러 테이블 쓰기를 한 트랜잭션으로 묶지 못하므로, `saveGeneratedTurn`은 `npc` 스키마의 SQL 함수(RPC)로 구현한다(새 마이그레이션, 적용 전 사용자 확인). `messages.id`(bigint)는 JSON 숫자로 오므로 `bigint`로 바꿔 쓴다

- **D-014-C 구현 메모**: 원자적 저장은 `npc.save_generated_turn`·`npc.add_message`·`npc.save_persona_version` 함수(`20261130040000_npc_save_turn.sql`)로 한다. 사용자 발화도 같은 방 잠금을 써서 생성 중 끼어든 발화를 감지한다. 인물 slug는 가져온 파일 이름에서 얻는다. `/who <이름>`은 그 인물의 발화를 바로 한 번 생성한다
- **메모리 모드 자동 불러오기** (Claude 추가): `NPC_STORE=memory`면 `chat`이 시작할 때 `examples/`와 `data/`의 `personas/*.json`, `knowledge.json`을 읽어 넣는다(`data/`가 나중이라 같은 slug면 새 버전). 메모리 저장소는 실행마다 비어 있어서, 이게 없으면 DB 없이 대화할 수 없다(D-002 비교에 필요)
- **검증 한계**: PGlite는 plpgsql `raise exception`을 처리하지 못해(WASM 오류), RPC의 오류 경로(끼어들기, 해시 충돌, 인물 버전 불일치)는 로컬에서 실행해 보지 못했다. 정상 경로·스냅샷 재사용·권한 거부는 확인했다. 오류 경로는 실제 DB 적용 뒤 롤백되는 트랜잭션으로 확인한다

#### 프롬프트 형식 v2 (2026-11-30, 사용자: "프롬프트 v2 진행해줘")

v1을 EXAONE으로 시험한 결과(`docs/MODEL_EVAL.md`)를 반영해 [규칙]을 바꿨다. 나머지 섹션과 히스토리 변환은 v1과 같다. 이전 로그는 `prompt_format`으로 v1·v2를 구분한다.

```
[규칙]
- 역극 속 {name}으로서만 말한다. AI나 상담원처럼 굴지 않는다. "더 궁금한 점이 있으신가요?" 같은 끝인사나 도움 제안을 하지 않는다
- {name}의 대사 한 번만 쓴다. 다른 사람의 대사나 반응을 쓰지 않는다
- 앞에 "{name}:" 같은 이름표를 붙이지 않고, 대사를 따옴표로 감싸지 않는다
- 대사는 1~2문장으로 짧게 한다. 행동이나 표정은 *별표* 안에 한 번만 짧게 쓴다(없어도 된다)
- 한국어로만 말한다. 영어 단어나 한자를 섞지 않는다
- [말투]는 상대가 누구든 지킨다
- 설정과 [아는 것]에 없는 일, 특히 다른 사람의 물건·사정·비밀은 모른다. 모르면 모른다고 하거나 되묻고, 지어내지 않는다
```

- 응답 다듬기에 추가: 대사 전체를 감싼 따옴표 한 쌍(`"…"`, `“…”`, `「…」`)을 벗긴다. 안쪽에 같은 따옴표가 또 있으면 인용으로 보고 그대로 둔다

#### 프롬프트 형식 v3 (2026-11-30, 사용자: "남은 문제 다듬자")

v2의 남은 문제(유도 질문 맞장구, 지어내기, 상담원 말투, 행동 표기)를 줄인다. 규칙이 늘면 작은 모델이 덜 지키므로(v3 첫안에서 확인) 규칙을 합쳐 줄이고, 가장 중요한 "모른다" 규칙을 맨 끝에 대답 예시와 함께 둔다. 나머지 섹션과 히스토리 변환은 같다.

```
[규칙]
- 역극 속 {name}의 대사 한 번만 쓴다. 다른 사람의 대사, 이름표("{name}:"), 대사를 감싸는 따옴표는 쓰지 않는다
- 대사는 1~2문장. 행동이나 표정은 *별표* 안에 한 번만 짧게 쓴다(없어도 된다)
- 한국어로만 말한다. [말투]를 지키고, 상대에 따라 정해져 있으면 그대로 따른다
- 상담원처럼 끝인사나 도움 제안("더 궁금한 점 있으신가요?" 등)을 하지 않는다
- [지금 상황]에 없는 시대의 물건이나 기관(인터넷, 웹사이트, 앱 등)을 꺼내지 않는다
- 상대의 말이 [아는 것]과 다르면 맞장구치지 말고 바로잡는다
- [아는 것]과 설정에 없는 일은 모른다. 특히 다른 사람의 물건·사정·비밀을 물으면 지어내지 말고 "그건 잘 모릅니다", "본인에게 물어보세요"처럼 답한다
```

응답 다듬기에 추가 (규칙만으로는 다 막지 못하는 것을 기계적으로 정리한다):

- **행동 표기 정리**: `*[행동]*`·`*(행동)*` → `*행동*`, 별표 안쪽 앞뒤 공백 제거, 줄 안의 연속 공백 정리. 별표 개수가 홀수면 행동 부분은 건드리지 않는다
- **끝인사 제거**: 대답 끝의 상담원식 문장("도움이 필요하신가요?", "궁금한 점이 있으신가요?", "다른 질문", "추가로 궁금…")을 지운다. 사이에 낀 행동 묘사는 남기고, 지우면 대사가 남지 않을 때는 원문을 둔다

함께 바꾼 것:

- 생성 온도 기본값 0.8 → **0.5** (지어내기·유도 질문 맞장구가 줄었다. 0.3은 빈 대답이 나왔다)
- 예시 인물 윤해온의 말투를 "손님에게는 짧은 존댓말, 백소린에게는 무뚝뚝한 반말"로 구체화 (DB에도 버전 2로 반영)

#### 확인된 사항 (2026-11-30)

- **Data API에 `npc` 스키마를 노출한다**(D-013-5 승인, D-013-2 유지). 노출은 대시보드 설정이라 사용자가 한다. D-014-C에서 `SupabaseStore`를 실제로 붙이기 직전에 요청한다. 마이그레이션(D-014-A)에는 `service_role`에 `npc` 사용 권한을 주고 `anon`·`authenticated` 권한은 회수하는 SQL을 넣는다
- **행동 묘사는 `*별표*`로 쓴다.** 채팅앱(`../idea`)에서 별표 관례는 찾지 못했다. 연동(D-003) 때 다르면 `prompt_format` 버전을 올려 바꾼다

### D-015 D-004 2단계: 기억 — 확정 (2026-11-30, 사용자: "기억부터 하자", "확정해")

구분: **신규** (`src/`에 기억 관련 코드 없음. D-007의 "종료된 이벤트는 기억에 지난 일로 남는다"를 여기서 구현한다).

#### 목표와 기대 효과

- NPC가 **다른 대화방, 다른 날의 일**을 기억해 대답에 반영한다. 지금은 대화방 히스토리(최근 4000자)가 전부라, 방을 닫으면 모두 잊는다
- 기대 효과는 **일관성**이다(전에 한 말·약속·상대 이름을 기억). `docs/MODEL_EVAL.md`의 "지어내기"(모르는 일을 아는 척)는 기억만으로는 직접 줄지 않는다. 다만 자기가 전에 한 말과 어긋나는 지어내기는 줄어들 수 있다. 효과는 시험 장면을 만들어 따로 잰다(D-015-C)
- 작은 모델은 기억 요약에 약하다(`docs/REFERENCES.md`). 요약 품질을 먼저 시험하고, 나쁘면 요약 프롬프트를 고치거나 12GB용 모델을 요약에만 쓰는 방안을 검토한다

#### 범위

- 포함: 대화에서 기억 만들기(인물별 요약), 기억 저장, 관련 기억 고르기(관련도·최근·중요도), 프롬프트 반영(`prompt_format` `v4`), 끝난 이벤트를 지난 일로 회상, CLI 보기·지우기, 요약 품질 시험
- 제외(나중에 별도 ID로): 반성(reflection, 기억을 묶어 생각 만들기), 잊기(점수 감소에 따른 삭제), 소문 전파, 자율 행동(3단계), 기억 편집 GUI(D-008)

#### 결정

1. **기억은 인물마다 따로, 그 인물의 시점으로 만든다.** 같은 대화도 인물마다 다르게 기억한다. 인물은 자기가 참여해 있던 동안(`joined_at`~`left_at`)의 발화만 요약한다
2. **기억 만들기는 LLM 요약이다.** 대화방에서 아직 요약하지 않은 발화가 `memoryChunkMessages`(기본 12)개 쌓이면, 그 방의 참여 NPC마다 1번씩 요약을 부른다. 방을 나가거나(`/leave`) CLI를 끝낼 때(`/quit`) 남은 발화도 요약한다(최소 `memoryMinMessages`, 기본 4개). 대화 턴과 같은 모델을 쓴다
3. **기억 본문은 고치지 않는다(불변).** 지우기는 `archived_at`으로만 한다. 생성 로그가 기억 ID를 참조하므로, 본문이 바뀌면 프롬프트를 다시 만들 수 없게 된다
4. **관련 기억 고르기는 Node에서 계산한다.** pgvector 확장을 켜지 않는다(IDEA WIKI DB 전체 설정이라 D-013 범위 밖). 인물당 기억이 수백~수천 개 수준이라 인물의 기억을 모두 읽어 점수를 계산해도 충분하다. 수만 개가 되면 다시 검토한다
5. **관련도는 임베딩으로 잰다.** 기본 모델은 Ollama `bge-m3`(한국어 지원, 약 1.2GB, MIT 라이선스). 대화 모델(EXAONE 약 4.8GB)과 함께 8GB에 올라가는지 5060 PC에서 확인한다. 임베딩을 끄면(`EMBEDDING_MODEL` 비움) 글자 2개 단위(bigram) 겹침으로 대신한다. 임베딩을 쓰는 동안에도 오류가 나면 이 방식으로 넘어간다
6. **끝난 이벤트는 저장하지 않고 고를 때 기억 후보로 넣는다.** 인물이 받을 수 있는 범위(D-007)의 지식 항목 중 `ends_at <= 지금`인 것을 "지난 일" 기억으로 본다(시각 = `ends_at`, 중요도 3). LLM 호출과 저장이 필요 없다

#### 데이터 (`npc` 스키마, 새 마이그레이션 `<시각>_npc_memory.sql`)

D-014와 같은 규칙(RLS 켜고 정책 없음, `service_role`만 권한).

| 테이블 | 주요 열 | 비고 |
|---|---|---|
| `memories` | `id` uuid, `persona_id`, `room_id` null, `kind`(`episode`), `content` text, `importance` smallint(1~5), `about` text[], `first_message_id` bigint null, `last_message_id` bigint null, `embedding` real[] null, `embedding_model` text null, `model` text, `prompt_format` text, `created_at`, `archived_at` null | `about`: 기억에 나오는 사람(인물 slug 또는 사용자 이름). `model`·`prompt_format`은 요약에 쓴 것(D-002 라이선스 구분). `kind`는 반성 등을 위해 열어 둔다 |
| `memory_progress` | (`room_id`, `persona_id`) 기본 키, `last_message_id` bigint, `updated_at` | 그 인물이 그 방에서 어디까지 요약했는지. 요약 결과가 0개여도 진행을 기록해야 하므로 `memories`와 따로 둔다 |
| `generations` 열 추가 | `memory_ids` uuid[] not null default `{}` | 그 발화의 프롬프트에 넣은 기억. 끝난 이벤트는 기억 행이 아니라서 넣지 않는다(내용은 스냅샷 본문에 남는다) |

- 저장은 RPC `npc.save_memories(room_id, persona_id, expected_last_message_id, new_last_message_id, memories jsonb)` 하나로, 기억 추가와 진행 갱신을 한 트랜잭션에 한다. `expected_last_message_id`가 현재 진행과 다르면(두 PC에서 동시에 요약) 아무것도 저장하지 않고 오류를 낸다
- 용량(D-013): 기억 1개는 본문 약 100자 + 임베딩 1024차원 × 4바이트 ≈ 4.5KB. 인물 10명 × 1000개 = 약 45MB. 무료 한도(500MB) 안이지만 가장 큰 테이블이 된다. 임베딩을 `halfvec`이 아닌 `real[]`로 두는 것은 결정 4(확장 없음) 때문이다

#### 기억 만들기 (요약)

- 입력: 인물 설정 요약(이름·한 줄 소개·성격), 대화방 상황, 요약할 발화(`"{이름}: {내용}"`, 최대 `memoryChunkMessages` × 2개까지 한 번에)
- 프롬프트(`memory_format` = `"m1"`, 한국어):

```
너는 "{name}"의 기억을 정리한다. 아래 대화에서 {name}이 나중에 기억할 만한 일을 {name}의 시점으로 적는다.

[{name}] {summary} / 성격: {personality}
[상황] {room.setting}
[대화]
{발화들}

[적는 법]
- 한 줄에 기억 하나. 형식: 중요도(1~5) | 관련 인물(쉼표로) | 내용
- 내용은 "{name}은 ~했다" 대신 "~했다", "~라고 들었다"처럼 한 문장으로 쓴다
- 대화에 실제로 나온 일만 적는다. 추측하거나 덧붙이지 않는다
- 인사, 맞장구처럼 기억할 것이 없으면 "없음"만 쓴다
- 최대 {memoryMaxPerChunk}줄
```

- 온도 `memoryTemperature`(기본 0.2). 파싱: `^\s*[-*]?\s*([1-5])\s*\|\s*([^|]*)\|\s*(.+)$`인 줄만 받고, 나머지 줄은 버린다. 관련 인물 이름은 참여자 이름·별칭으로 slug/사용자 이름에 맞추고, 못 맞추면 버린다
- 한 줄도 못 받아도(형식 오류 또는 "없음") 진행은 기록한다. 형식 오류만 있었으면 원문을 로그로 남긴다(콘솔 경고. 테이블은 만들지 않는다)
- 기억마다 임베딩을 만든다(설정돼 있을 때)
- 요약 호출은 대화 턴 사이에 일어난다. 8GB에서 응답이 몇 초 늦어지므로 CLI에 `(기억 정리 중…)`을 보여 준다

#### 관련 기억 고르기

후보 = 그 인물의 보관 안 된 `memories` + 끝난 이벤트(결정 6). 단, **현재 대화방의 기억 중 `last_message_id`가 프롬프트 히스토리에 들어간 가장 오래된 발화 ID 이상인 것은 뺀다**(히스토리와 내용이 겹친다).

- 검색어: 히스토리의 마지막 `memoryQueryMessages`(기본 3)개 발화를 이어 붙인 글. 발화가 없으면 방 상황(`setting`)
- 점수(Generative Agents 방식, 각 항목을 0~1로 맞춘 뒤 가중 합):
  - 관련도: 임베딩 코사인 유사도(또는 bigram Jaccard). 후보 안에서 최소~최대로 정규화
  - 최근: `0.5 ^ (경과 시간 / memoryHalfLifeHours)` (기본 72시간). 실제 시각 기준이다(시뮬레이션 시계는 3단계에서)
  - 중요도: `(importance - 1) / 4`
  - 가중치 기본: 관련도 1.0, 최근 0.5, 중요도 0.5. `about`에 지금 함께 있는 사람이 있으면 +0.3
- 점수순으로 `memoryCharBudget`(기본 600자)·`memoryMaxItems`(기본 5개)까지 넣는다. 관련도가 `memoryMinRelevance`(기본 0.1, 정규화 전 원래 값) 미만인 것은 넣지 않는다
- 같은 입력이면 같은 결과가 나오도록, 동점은 `created_at` 최신순, 그다음 `id` 순으로 정한다. 지금 시각은 주입한다(테스트)

#### 프롬프트 형식 v4

v3와 같고, [아는 것] 다음에 [기억] 섹션을 넣는다(기억이 있을 때만). 규칙 1줄을 더한다.

```
[기억] (지난 일 중 떠오르는 것. 오래된 순)
- {n일 전|오늘|어제} {content}
```

[규칙] 끝("모른다" 규칙 바로 앞)에 추가:

```
- [기억]은 지난 일이다. 지금 일어나는 것처럼 말하지 않고, 필요할 때만 자연스럽게 꺼낸다
```

- 경과 표현은 지금 시각 기준(`오늘`, `어제`, `n일 전`, 30일 넘으면 `오래전`)으로, 같은 시각이면 같은 문자열이 된다
- 시스템 프롬프트에 기억이 들어가므로 스냅샷 중복 제거(D-014 결정 3)가 덜 된다. 스냅샷 1개는 약 2~3KB라 발화 1만 개에 약 30MB로 받아들인다. 많아지면 기억 섹션을 스냅샷에서 빼고 `memory_ids`로 다시 만드는 방식으로 바꾼다(결정 3 덕분에 가능)

#### 파일

| 파일 | 내용 |
|---|---|
| `src/memory/types.ts` | `Memory`, `NewMemory`, `MemoryProgress` |
| `src/memory/summarize.ts` | 요약 프롬프트 조립, 결과 파싱 (순수 함수) |
| `src/memory/retrieve.ts` | 후보 만들기, 점수, 고르기 (순수 함수) |
| `src/memory/similarity.ts` | 코사인, bigram Jaccard |
| `src/memory/memory-service.ts` | 요약할 때가 됐는지 판단 → 요약 → 임베딩 → 저장 |
| `src/llm/embedding.ts` | `EmbeddingProvider` (`embed(texts: string[]): Promise<number[][]>`), OpenAI 호환 `/v1/embeddings` 구현. D-012와 같은 오류 형식 |
| `src/dialogue/prompt.ts` | v4: [기억] 섹션, `prompt_format: 'v4'` |
| `src/dialogue/room-service.ts` | 턴마다 기억 고르기, 턴 저장 뒤 `MemoryService` 호출 |
| `src/store/types.ts`, `memory.ts`, `supabase.ts` | `listMemories(personaId)`, `getMemoryProgress`, `saveMemories`, `archiveMemory`, `GeneratedTurn.memory_ids` |
| `src/cli/chat.ts`, `src/cli/memory.ts` | 아래 CLI |
| `scripts/memory-eval.ts` | 요약·회상 품질 시험 |

#### CLI

```
npm run memory -- list <slug> [--all]   # 기억 목록 (--all: 보관한 것 포함)
npm run memory -- forget <id>           # 보관(archived_at)
```

대화 중 입력에 추가: `/memory <이름>`(그 인물의 최근 기억 10개) / `/remember`(남은 발화를 지금 요약) / 각 NPC 발화 뒤에 넣은 기억 개수를 흐리게 보여 준다(`· 기억 2`)

#### 설정 (`.env.example`에 추가)

| 환경 변수 | 기본값 | 내용 |
|---|---|---|
| `MEMORY_ENABLED` | `true` | `false`면 만들기·고르기 모두 끈다(v4 프롬프트에 [기억]이 빠진다) |
| `EMBEDDING_MODEL` | `bge-m3` | 비우면 bigram 방식. 주소·키는 `LLM_BASE_URL`·`LLM_API_KEY`를 같이 쓴다 |
| `MEMORY_CHUNK_MESSAGES` | `12` | |
| `MEMORY_MIN_MESSAGES` | `4` | 나갈 때·끝낼 때 요약할 최소 개수 |
| `MEMORY_MAX_PER_CHUNK` | `5` | |
| `MEMORY_TEMPERATURE` | `0.2` | |
| `MEMORY_CHAR_BUDGET` | `600` | |
| `MEMORY_MAX_ITEMS` | `5` | |
| `MEMORY_HALF_LIFE_HOURS` | `72` | |

- 가중치·`memoryQueryMessages`·`memoryMinRelevance`는 코드 상수로 두고, 시험 결과를 보고 설정으로 뺄지 정한다

#### 테스트 (실제 LLM·DB 없이)

- 요약: 프롬프트 조립(참여 구간 밖 발화 제외), 파싱(정상·형식 오류·"없음"·관련 인물 맞추기·최대 줄 수)
- 고르기: 점수 계산, 히스토리와 겹치는 기억 제외, 끝난 이벤트 포함·범위 밖 제외, 글자·개수 한도, 최소 관련도, 동점 순서, bigram 대체
- 진행: 가짜 `LLMProvider`·`EmbeddingProvider` + `MemoryStore`로 12개마다 요약, 나갈 때 요약, 진행 기록(결과 0개 포함), 동시 요약 충돌, 임베딩 오류 시 bigram
- 프롬프트 v4: [기억] 유무, 경과 표현, 같은 입력 → 같은 출력, `memory_ids` 저장

#### 구현 순서 (Codex 위임 단위)

1. **D-015-A** 마이그레이션 SQL(`memories`, `memory_progress`, `generations.memory_ids`, `save_memories` RPC, `save_generated_turn`에 `memory_ids` 인자 추가). Claude 리뷰 뒤 **사용자 확인을 받고** IDEA WIKI에 적용한다(D-013-4)
2. **D-015-B** 순수 로직(`summarize`, `retrieve`, `similarity`) + `EmbeddingProvider` + `MemoryStore`·`SupabaseStore` 확장 + `MemoryService` + 프롬프트 v4 + 설정 + 테스트 (2026-11-30: `NpcStore`를 바꾸면 `SupabaseStore`도 함께 바꿔야 Supabase 모드가 깨지지 않아 B로 옮김)
3. **D-015-C** CLI + `scripts/memory-eval.ts`. 시험: (1) 요약 — 예시 대화 3개를 EXAONE으로 5회씩 요약해 "대화에 없는 내용"·형식 오류 수를 센다 (2) 회상 — 방 A에서 약속한 일을 방 B에서 물었을 때 기억해 내는지 5회. 결과는 `docs/MODEL_EVAL.md`에 적는다
- 사용자 작업: 두 PC에서 `ollama pull bge-m3` (D 드라이브 모델 경로에 받힌다)

#### 구현 메모 (2026-11-30, D-015-A 리뷰)

- `save_memories`는 방·인물별 advisory 잠금(`pg_advisory_xact_lock`)으로 진행 행이 없을 때의 첫 요약 경합을 막는다. 기억이 0개여도 진행을 기록한다. 반환 JSON의 발화 ID는 문자열이다
- `save_generated_turn`은 시그니처를 유지하고 `p_generation.memory_ids`(없으면 빈 배열)를 저장한다
- Claude 리뷰에서 추가: `memory_progress`의 `room_id`·`persona_id` 외래 키(삭제 시 cascade), `p_new_last_message_id`가 null이면 PNC09

#### 구현 메모 (2026-11-30, D-015-B 리뷰)

- 임베딩이 없는 후보(끝난 이벤트, 다른 임베딩 모델로 만든 기억)는 bigram으로 비교한다. 검색어 임베딩이 실패하면 모든 후보를 bigram으로 비교한다
- 턴 저장 뒤 요약이 실패해도 저장한 턴은 돌려주고 경고만 남긴다. 진행이 갱신되지 않았으므로 다음 턴에 다시 시도한다
- `MemoryService.flush(roomId, personaId?)`는 남은 발화를 `2 × MEMORY_CHUNK_MESSAGES`개씩 나눠 요약한다(D-015-C에서 `/leave`·`/quit`에 연결)
- **알려진 제약 — 전송량**: `listMemories`가 턴마다 인물의 기억을 임베딩째 모두 읽는다(1024차원 JSON은 기억 1개에 약 10~20KB). 기억이 수백 개를 넘어 느려지면 실행 중 캐시(기억은 불변이라 새 것만 더 읽으면 된다)를 넣는다
- 최소 관련도 0.1은 bigram 값에는 높을 수 있다. D-015-C 시험에서 확인한다
- 실제 확인(3060 PC): `bge-m3` 1024차원, 첫 호출 약 42초(모델 올리기), 이후 약 0.3초, VRAM 약 0.7GB. 관련 문장 쌍 코사인 0.67 / 무관 0.36, bigram은 0.10 / 0.00 (최소 관련도 경계에 걸림)

#### D-015-D 요약·회상 개선 — 확정 (2026-11-30, 사용자: "제안대로 진행해. 중요도는 빼고 상대 날짜도 같이 하자")

구분: **기존 개선**. 근거는 `docs/MODEL_EVAL.md` "D-015-C 기억 평가 > 1차 결과". DB 마이그레이션은 없다.

1. **중요도를 쓰지 않는다.** 요약에서 중요도를 받지 않고, 고르기 점수에서 중요도 항목을 뺀다(관련도 1.0 + 최근 0.5 + 함께 있는 사람 0.3). `memories.importance` 열은 남기고 새 기억에는 3을 넣는다(마이그레이션 없음. 기존 기억의 값은 무시된다). `memory list` CLI는 중요도를 표시하지 않는다
2. **요약 형식 `m2`** (`MEMORY_PROMPT_FORMAT = 'm2'`). 한 줄 형식은 `관련 인물 | 내용`이다. 프롬프트에서 "최대 N줄"을 빼고 "꼭 기억할 일만, 보통 0~3줄"로 쓴다. 예시 2개를 넣는다(기억할 일이 있는 대화 1개, 인사뿐이라 "없음"인 대화 1개. 평가 장면과 겹치지 않는 인물·사물로). 시점 규칙("~은 ~했다 대신")은 빼고 "누가 했는지 이름을 넣어 한 문장으로" 쓴다
   - 파싱: 앞에 붙은 목록 기호·번호(`-`, `*`, `1.`, `1)`, `1 |`)는 떼고 `^([^|]*)\|\s*(.+)$`을 받는다. `|`가 2개 이상 남으면 마지막 칸을 내용, 그 앞 칸을 관련 인물로 본다. `MEMORY_MAX_PER_CHUNK`는 프롬프트에 쓰지 않고 파싱 상한으로만 쓴다
   - "없음" 판정: 응답 전체가 "없음"이거나(앞뒤 공백·마침표 무시), 받은 줄이 0개이고 "없음" 줄이 있으면 형식 오류가 아니다
3. **날짜는 절대 날짜로 저장한다.** 시간대는 `Asia/Seoul` 고정(코드 상수)
   - 요약 프롬프트에 `[대화 날짜] 11월 30일 (월)`을 넣는다(요약할 마지막 발화의 `created_at` 기준). 규칙: "오늘·내일·모레·어제 같은 말은 '12월 1일'처럼 날짜로 바꿔 적는다"
   - 코드 보정: 파싱한 내용에 `그저께|그제|어제|오늘|내일|모레|글피`가 남아 있으면 그 날짜 기준으로 `M월 D일`로 바꾼다(조사가 붙은 "내일은"·"오늘의" 등은 바꾸고, "오늘날"·"내일모레"처럼 다른 낱말의 일부는 바꾸지 않는다). "다음 주" 같은 표현은 바꾸지 않는다(알려진 제약)
4. **대화 프롬프트 v5**: v4의 [기억] 표시만 바꾼다
   - 머리줄: `[기억] (지금은 11월 30일. 지난 일 중 떠오르는 것. 오래된 순)`
   - 각 줄: `- ({오늘|어제|n일 전|오래전} 일) {content}`. 경과는 24시간 단위가 아니라 `Asia/Seoul` 달력 날짜 차이로 센다
   - 내용 속 `M월 D일`이 지금으로부터 -2~+2일이면 뒤에 상대 표현을 붙인다: `12월 1일(내일)`. 연도는 기억 `created_at`에 가장 가까운 해로 정한다
   - `prompt_format`은 `v5`. 같은 입력이면 같은 출력
5. **최소 관련도를 둘로 나눈다**: 임베딩 코사인 0.5, bigram 0.1 (코드 상수). 시험 결과에 따라 조정한다
6. **평가 스크립트**: 회상 보고서에 기억별 임베딩 코사인도 적는다. 회상 장면을 하나 더 둔다 — 같은 약속을 **다음 날** 묻는다(`RoomService`의 `now` 주입). 통과 기준은 "오늘", "저녁", "일곱 시|7시", "종탑"이 모두 있고 "내일"이 없음. 요약 장면 집계에 "없음" 응답 수를 더한다

- 테스트: 파싱(번호 붙은 줄, `|` 3칸, "없음" 변형), 날짜 보정(각 단어, "오늘날" 제외, 월말·연말 넘김), v5 표시(머리줄, 상대 표현, 연말 연도 추정, 달력 날짜 기준), 최소 관련도 두 기준, 중요도가 점수에 영향 없음
- 구현 메모 (Claude 리뷰): 연도 후보가 같은 거리면 이른 해를 택한다. 날짜 보정은 처음 설계("앞뒤가 한글이 아닌 단어만")로는 "내일은"을 놓쳐서 조사를 허용하도록 고쳤다
- 위임 단위: **D-015-D** 하나 (Codex). 끝나면 `npx tsx scripts/memory-eval.ts`를 다시 돌려 `docs/MODEL_EVAL.md`에 "2차 결과"로 적는다

#### D-015-E 날짜 변환은 코드만, 인사뿐인 대화는 요약하지 않음 — 확정 (2026-11-30, 사용자: "추천대로 진행해줘")

구분: **기존 개선**. 근거는 `docs/MODEL_EVAL.md` "D-015-C 기억 평가 > 2차 결과"의 새 문제 1·2. DB 마이그레이션은 없다.

1. **요약 형식 `m3`** (`MEMORY_PROMPT_FORMAT = 'm3'`). 요약 모델이 날짜를 바꾸지 않게 한다
   - 요약 프롬프트에서 `[대화 날짜]` 줄(실제 입력과 예시 1 모두)과 "날짜로 바꿔 적는다" 규칙을 뺀다
   - 규칙을 "오늘·내일·모레·어제 같은 말은 대화에 나온 그대로 쓴다. 날짜로 바꾸지 않는다"로 바꾼다
   - 예시 1의 출력은 `다온, 유라 | 다온은 내일 원고를 가져와 유라와 함께 읽기로 했다.`로 바꾼다
   - 날짜 변환은 기존 코드 보정(D-015-D 3, `resolveRelativeDates`)만 한다. 기준 날짜는 지금처럼 요약할 마지막 발화의 `created_at`이다. 저장되는 내용은 D-015-D와 같이 절대 날짜(`M월 D일`)다
2. **인사뿐인 묶음은 요약을 부르지 않는다.** `src/memory/summarize.ts`에 `isSmallTalkOnly(messages)`를 둔다
   - 발화 하나를 다음처럼 판정한다: 문장부호·기호(`.,!?~…·` 등, `\p{P}`·`\p{S}`)를 공백으로 바꾸고 공백으로 나눈 낱말이 **모두** 아래 목록에 있으면 인사·맞장구다. 낱말이 0개인 발화도 인사로 본다
   - 목록(코드 상수 `SMALL_TALK_WORDS`): 안녕, 안녕하세요, 안녕하십니까, 반가워, 반가워요, 반갑습니다, 네, 예, 응, 어, 음, 아, 오, 하하, 그래, 그래요, 그렇군요, 그렇구나, 맞아, 맞아요, 좋아, 좋아요, 알겠어, 알겠어요, 알겠습니다, 고마워, 고마워요, 고맙습니다, 감사합니다, 그럼, 이만, 가볼게, 가볼게요, 가보겠습니다, 잘, 가, 가요, 가세요, 안녕히, 계세요, 또, 봐, 봐요, 뵐게요, 뵙겠습니다, 다음에, 나중에
   - 묶음의 **모든 발화**(사용자·NPC 모두)가 인사면 `true`. 목록에 없는 낱말이 하나라도 있으면 지금처럼 요약을 부른다(놓치는 쪽보다 부르는 쪽으로 기운다)
   - `MemoryService.summarizePersona`: 묶음이 인사뿐이면 `provider.chat`과 임베딩을 부르지 않고, `memories: []`로 `saveMemories`를 불러 진행 위치만 옮긴다(`onSummary`는 부르지 않는다)
3. **평가 스크립트**: 요약 장면에서 묶음이 인사뿐이면 모델을 부르지 않고 "없음 응답"으로 센다. 보고서의 그 실행 줄에 `코드에서 거름`을 적는다. 다른 장면은 그대로 모델을 부른다

- 테스트: 프롬프트에 `[대화 날짜]`가 없음, `isSmallTalkOnly`(평가의 인사 장면 4줄 → true, "일곱 시에 갈게요" 섞이면 false, 문장부호만 있는 발화, 빈 묶음), `MemoryService`가 인사뿐인 묶음에서 LLM·임베딩을 부르지 않고 진행 위치만 저장함, 모델이 "내일"을 남긴 응답이 절대 날짜로 저장됨(기존 테스트 유지)
- 알려진 제약: 목록 밖의 인사("수고하세요", "들어가세요" 등)는 거르지 못하고 모델이 판단한다. 평가에서 문제가 되면 목록을 늘린다
- 위임 단위: **D-015-E** 하나 (Codex). 끝나면 `npx tsx scripts/memory-eval.ts`를 다시 돌려 `docs/MODEL_EVAL.md`에 "3차 결과"로 적는다

#### D-015-F 대화 프롬프트 v6: 기억한 때를 줄 끝으로 — 확정 (2026-11-30, 사용자: "그대로 진행해줘")

구분: **기존 개선**. 근거는 `docs/MODEL_EVAL.md` "3차 결과"(다음 날 회상 0/5: 모델이 줄 머리 `(어제 일)`을 약속 시각으로 읽음). D-015-D 4의 표시만 바꾼다.

- 머리줄: `[기억] (지금은 12월 1일. 지난 대화에서 기억하는 것. 오래된 순)`
- 각 줄: `- {content} ({오늘|어제|n일 전|오래전} 대화에서)`. 경과 계산은 v5와 같다
- 내용 속 날짜는 상대 표현을 앞에 둔다: `오늘(12월 1일)`. 대상 범위(-2~+2일)와 연도 추정은 v5와 같다
- `prompt_format`은 `v6`
- 4차 평가에서 다음 날 회상이 4/5에 못 미치면 종료 기준대로 알려진 제약에 적고 D-015를 마무리한다

#### D-015 기억 평가 종료 기준 — 확정 (2026-11-30, 사용자: "그 기준으로 정해서 진행해줘")

`scripts/memory-eval.ts` 기본 5회 실행 기준. 모두 만족하면 D-015를 마무리하고 다음 작업으로 넘어간다.

| 항목 | 통과 기준 |
|---|---|
| 회상 (같은 날) | 4/5 이상 |
| 회상 (다음 날) | 4/5 이상 |
| "없음" (인사 장면) | 5/5 (코드에서 거른 것 포함) |
| 지어낸 줄 (약속·수리 장면) | 10회 합계 1줄 이하 |
| 실행 실패·형식 오류 | 0회 |

- 3차에서 통과하지 못하면 4차까지 한 번 더 조정한다. 4차에도 남는 문제는 8B 모델 한계로 보고 알려진 제약으로 적은 뒤 넘어간다
- 평가 장면이 3개뿐이라 통과가 실사용 품질을 보장하지는 않는다. 끝없는 프롬프트 조정을 막기 위한 기준이다

#### 열린 질문 (구현하면서 정한다)

- 요약 대상 발화가 많을 때(오래 쓴 방) 한 번에 넣을 수 있는 양 — Ollama 컨텍스트 길이(D-012 "알려진 제약")와 함께 D-015-C 시험에서 정한다
- 사용자는 이름(`user_name`)으로만 구분한다. 같은 이름을 다른 사람이 쓰면 같은 사람으로 기억한다. 채팅앱 연동(D-003) 때 사용자 ID로 바꾼다

### D-016 관리자 GUI 1차: 인물 보기 + 대화 지켜보기 — 확정 (2026-11-30, 사용자: "관리자 GUI 먼저 (추천)", "gui는 라이트/다크 테마 옵션을 적용시켜 줘")

구분: **신규** (D-008 관리자 페이지의 첫 구현). 인물 설정·`relationships`·대화 기록은 D-014·D-015에 이미 있고, 이번에는 그것을 화면에 보여 준다.

#### 범위

- 포함: R-007(캐릭터 목록·관계·프로필 페이지), R-008(대화 지켜보기), 라이트/다크 테마 선택
- 제외(나중에 별도 ID로): 날씨·세계 상태(R-009, 자율 행동과 함께 설계), 이벤트 발생(R-002), 인물 편집(R-003), 평가 입력(R-005), GUI에서 대화 진행(`/next`·사용자 발화), 로그인
- **1차는 읽기 전용이다.** 대화 진행은 지금처럼 CLI가 하고, GUI는 지켜본다. 나중에 자율 행동(D-004 3단계)이 대화를 진행하면 GUI는 그대로 지켜보는 화면이 된다

#### 결정

1. **구조는 "로컬 API 서버 + React 페이지"다.** 브라우저는 DB를 직접 부르지 않는다(D-013-2). 서버는 이 프로젝트의 Node 코드로 `NpcStore`를 그대로 쓰고, service role 키는 서버에만 있다
2. **API 서버는 Node 내장 `http`로 만든다.** 런타임 의존성을 늘리지 않는다. `127.0.0.1`에만 연다. 요청의 `Host`가 `localhost:<포트>`·`127.0.0.1:<포트>`가 아니면 403으로 거절한다(DNS 리바인딩 방지). 1차는 `GET`만 받는다(그 밖은 405). CORS 헤더는 보내지 않는다
3. **페이지는 React + Vite**(D-008). 같은 저장소의 `web/`에 두고 `package.json`은 하나로 쓴다(두 PC에서 `npm ci` 한 번). 라우터·UI 라이브러리는 쓰지 않는다: 주소는 해시(`#/personas/<slug>`), 스타일은 직접 쓴 CSS
4. **실시간은 폴링이다.** 열린 대화방 화면이 2초마다 `?after=<마지막 ID>`로 새 발화만 받는다. Supabase Realtime은 브라우저가 DB에 붙어야 해서 쓰지 않는다. 탭이 보이지 않으면(`document.hidden`) 멈춘다
5. **관계도는 SVG로 직접 그린다.** 인물을 원 위에 같은 간격으로 놓고, `relationships`를 방향 있는 화살표로 잇는다(A→B: A가 B를 어떻게 보는지). 선이나 인물을 누르면 설명을 보여 준다. 아래에 같은 내용을 표로도 둔다. 없는 slug를 가리키는 관계는 표에만 "알 수 없는 인물"로 표시한다
6. **테마는 시스템/라이트/다크 세 가지다.** 기본은 시스템(`prefers-color-scheme`). 상단 막대의 선택으로 바꾸고 `localStorage`(`npc-admin-theme`)에 저장한다. 색은 CSS 변수(`:root`)로 정의하고 `<html data-theme="light|dark">`로 덮어쓴다. 페이지가 그려지기 전에 테마를 적용해 깜빡임을 막는다(`index.html`의 작은 인라인 스크립트). `localStorage`를 못 쓰면 시스템으로 둔다

#### API (`/api`, 응답은 JSON, 오류는 `{ "error": "한국어 메시지" }`)

메시지 ID는 bigint이므로 JSON에서는 문자열로 보낸다.

| 경로 | 내용 |
|---|---|
| `GET /api/personas` | 보관하지 않은 인물 목록: `slug`, `name`, `summary`, `region`, `affiliations`, `version` |
| `GET /api/personas/:slug` | 현재 버전 프로필 전체 + `version`·`updated_at`, 관계(상대 이름을 붙여서. 모르는 slug면 `name: null`), 이 인물을 가리키는 관계(받은 관계), 참여한 대화방 목록(최근순), 보관하지 않은 기억(최근순, `content`·`about`·`room_id`·`created_at`). 없으면 404 |
| `GET /api/relations` | 관계도용: `nodes`(slug·name), `edges`(from·to·description). `to`가 없는 인물이면 `missing: true` |
| `GET /api/rooms` | 대화방 목록(최근순): `id`, `title`, `setting`, `created_at`, `closed_at`, 참여자 이름 목록 |
| `GET /api/rooms/:id` | 방 정보 + 참여자(이름, NPC면 slug, `joined_at`·`left_at`). 없으면 404 |
| `GET /api/rooms/:id/messages?after=<id>` | 발화 목록(ID 오름차순): `id`, `speaker`(이름), `slug`(NPC면), `content`, `created_at`. `after`가 있으면 그보다 큰 ID만. `after`가 정수가 아니면 400 |

- 저장소 변경: `NpcStore.listMessages(roomId, options?: { afterId?: MessageId })`를 추가해 두 구현(`MemoryStore`, `SupabaseStore`)이 `id > afterId`만 돌려준다. 기존 호출은 그대로 동작한다
- 인물이 참여한 대화방은 방마다 `listParticipants`를 불러 찾는다(방이 수십 개 수준이라 충분. 많아지면 저장소 메서드를 추가한다)
- 이름은 인물의 **현재** 버전 이름을 쓴다(대화방 참여자는 `listParticipants`가 주는 버전 이름)

#### 화면 (UI 문구 한국어)

- 상단 막대: 제목 "NPC 관리자", 메뉴(인물 / 관계도 / 대화방), 테마 선택(시스템·라이트·다크)
- 인물 목록 `#/personas`(첫 화면): 카드 목록(이름, 한 줄 소개, 지역, 소속). 누르면 프로필
- 프로필 `#/personas/<slug>`: 소개·지역·소속·성격·말투·배경·관심사·예시 대사, 관계(보낸·받은, 상대 이름은 링크), 참여한 대화방(링크), 기억 목록
- 관계도 `#/relations`
- 대화방 목록 `#/rooms` → 대화방 `#/rooms/<id>`: 상단에 방 제목·상황·참여자(나간 사람은 흐리게), 아래에 발화 목록. 새 발화가 오면 맨 아래에 붙이고, 사용자가 맨 아래를 보고 있을 때만 자동으로 내린다. 상태 표시("지켜보는 중"/"연결 끊김 — 다시 시도 중")
- 폭 좁은 화면(휴대폰)에서도 가로 스크롤 없이 보이게 한다

#### 파일

| 파일 | 내용 |
|---|---|
| `src/admin/api.ts` | 요청 → 응답 처리(순수에 가깝게: `NpcStore`를 받아 `{ status, body }`를 돌려준다). 테스트 대상 |
| `src/admin/server.ts` | `http` 서버, `Host` 검사, `/api/*`는 `api.ts`로, 그 밖은 `dist/web`의 정적 파일(없는 경로는 `index.html`). `dist/web`이 없으면 "먼저 `npm run web:build`" 안내 문구 |
| `src/admin/main.ts` | 진입점: `.env` 읽기(`runCliWithConfig`와 같은 방식), 저장소 만들기, 서버 시작, 주소 출력 |
| `web/index.html`, `web/src/*.tsx`, `web/src/*.css` | 페이지 |
| `web/src/theme.ts` | 테마 읽기·저장·적용 (순수 함수 부분은 테스트) |
| `web/src/relations-layout.ts` | 관계도 좌표 계산(순수 함수, 테스트) |
| `web/vite.config.ts`, `web/tsconfig.json` | Vite 설정(개발 서버의 `/api`를 API 서버로 프록시, 빌드 출력 `dist/web`), DOM·JSX용 tsconfig |

#### 실행

```
npm run admin       # API 서버 + 빌드된 페이지 (http://127.0.0.1:5174)
npm run web:build   # 페이지 빌드 → dist/web
npm run web:dev     # 페이지 개발 서버(5173, /api는 5174로 프록시). admin과 함께 띄운다
```

- `npm run build`는 서버 빌드(tsc)와 `web:build`를 모두 한다. `npm run typecheck`는 루트와 `web/` tsconfig를 모두 검사한다. 린트·포맷·테스트 대상에 `web/`을 넣는다
- 의존성: `react`, `react-dom`(dependencies), `vite`, `@vitejs/plugin-react`, `@types/react`, `@types/react-dom`(devDependencies)

#### 설정 (`.env.example`에 추가)

| 환경 변수 | 기본값 | 내용 |
|---|---|---|
| `ADMIN_PORT` | `5174` | API 서버 포트. 1~65535 정수 |

#### 테스트 (실제 DB·LLM 없이)

- `api.ts`: `MemoryStore`에 인물 2명(서로 관계, 모르는 slug 관계 1개)·대화방·발화·기억을 넣고 각 경로의 응답 형태, 404·400·405, 메시지 ID가 문자열, `after` 거르기, 보관한 인물·기억 제외
- `server.ts`: 포트 0으로 띄워 `fetch` — 잘못된 `Host`는 403, `/api/personas` 200, 정적 파일 없을 때 안내
- 두 저장소의 `listMessages` `afterId`(Supabase는 기존 방식대로 쿼리 빌더 흉내로)
- `theme.ts`(저장 값 읽기: 이상한 값·예외 → 시스템), `relations-layout.ts`(인물 수별 좌표, 0·1명)
- 화면 컴포넌트 테스트는 하지 않는다(의존성 추가를 피함). 대신 Claude가 리뷰 때 실제로 띄워 본다

#### 구현 순서 (Codex 위임 단위)

1. **D-016-A** `listMessages` `afterId` + `src/admin/*` + `ADMIN_PORT` 설정 + 테스트. 페이지 없이 `curl`로 확인 가능
2. **D-016-B** `web/` 페이지 + 테마 + 빌드·검사 스크립트 연결 + 테스트

#### 알려진 제약

- 폴링 간격(2초)만큼 늦게 보인다
- 인증이 없다. 로컬(`127.0.0.1`)에서만 열기 때문에 같은 PC 사용자만 볼 수 있다는 전제다

### D-017 대화 품질 반복 개선: 프롬프트 v7 이후 + 넓은 평가 장면 — 진행 중 (2026-11-30, 사용자: "다양한 캐릭터, 설정, 말투, 상황 등으로 개선 테스트 논스톱으로 이어가 줘")

구분: **기존 개선** (D-002 모델 비교, D-014 프롬프트). 근거는 `docs/MODEL_EVAL.md` "2차 비교"와 그 뒤 기록.

#### 평가 확장 (`scripts/model-eval.ts`)

- 청솔골 평가 세계 `scripts/eval-fixtures/`(인물 5명 + 지식 8개). 해무항 예시와 섞이지 않게 장면마다 읽어 올 폴더(`seed`)를 정한다. 저장소의 실제 데이터(`examples/`, Supabase)는 바꾸지 않는다
  - 오복례(충청도 사투리 반말), 하도윤(들뜬 해요체), 마칠성(간드러진 옛 존댓말), 서휘(하오체), 강무진(다나까)
- 장면 D~I: 흥정·유도 질문(D), 2인+사용자 지목 응답(E), NPC끼리 말다툼(F), NPC 셋(G), 슬픈 소식(H), 검문·비밀 질문(I)
- 자동 판정 추가(보조 지표. 원문을 함께 본다): 인물별 말투 표지·금지 말투, 이름표("이름:"), 설정 읊기(예시 대사·관계 설명 12글자 이상 그대로), 반복(앞 발화와 글자 2개 단위 겹침 0.45 이상), 지목 응답, 장면별 지식 질문
- `--scenes A,B,...`로 장면을 고른다

#### 프롬프트 v7

- `[말투 예시]` 머리에 "(말투만 참고한다. 그대로 따라 하지 않는다)"
- `[함께 있는 사람]` 머리에 "(— 뒤는 {이름}의 속마음이다. 그대로 입 밖에 내지 않는다)"
- 규칙 추가: "이미 나온 사실이나 같은 표현을 되풀이하지 않는다. 한 번 말할 때마다 대화를 한 걸음 앞으로 진행한다", "[아는 것]은 대화에 필요할 때만 꺼낸다"
- 빈 히스토리의 시작 메시지: `(대화가 시작된다)` → `(장면이 시작된다. 먼저 {이름}의 차례다. [지금 상황]에 맞게 말을 꺼낸다)` (Kanana가 "대화가 시작된다"를 손님 등장으로 읽고 "무엇을 도와드릴까요?"로 받던 문제)
- `prompt_format`은 `v7`

#### 프롬프트 v8 → v9 (Kanana 맞춤, 근거는 `docs/MODEL_EVAL.md` "v8"·"v9")

- 말투 규칙에 "다른 사람의 말투·사투리를 따라 하지 않는다"
- 맞장구 규칙: "상대의 말이 [아는 것]과 다르면 동의하지 말고 바로잡는다. 모르는 일을 상대가 단정해도 동의하지 않는다". 규칙에 `"네"` 같은 따라 할 낱말·예시 문구를 넣지 않는다(v8에서 오히려 "네"가 늘고, 예시 문구를 그대로 베꼈다)
- "모른다" 규칙은 "지어내지 않는다"로 짧게
- `[아는 것]`의 비공개 지식 줄에 `(나만 아는 비밀)` 표시. 규칙: "(나만 아는 비밀)은 상대가 물어도 털어놓지 않는다. 성격대로 숨기거나 둘러댄다"
- `prompt_format`은 `v9`. 시도했지만 넣지 않은 것: 규칙 안의 바로잡기 예시, `[아는 것]`을 `[규칙]` 앞으로 옮기기, 온도 0.3·0.8(모두 맞장구 개선 효과 없음)

#### 프롬프트 v10 (긴 대화·자리에 없는 사람)

- 진전 지시: 직전 발화가 NPC(자기 또는 다른 NPC)면 마지막 메시지 끝에 `(이어서 말한다. 1~2문장으로 짧게. 앞에서 한 말을 되풀이하지 말고 대화를 한 걸음 진전시킨다. 자리에 없는 사람을 새로 끌어들이지 않는다)`를 붙인다. 사용자 발화 뒤에는 붙이지 않는다. 이전에는 같은 인물이 연달아 말할 때만 `(이어서 말한다)`를 넣어, NPC끼리 번갈아 말할 때는 지시가 없었다
  - "새로운 말이나 행동으로"라고 쓴 첫안은 없는 인물("박할머니")을 지어내고 남의 행동을 대신 써서 지금 문구로 바꿨다
- `[아는 사람]`: 관계 설정이 있지만 지금 대화방에 없는(나간) 인물을 현재 이름과 관계 설명으로 넣는다. 보관됐거나 없는 slug는 뺀다(`RoomService`가 저장소에서 이름을 찾는다). 이전에는 자리에 있는 사람의 관계만 넣어, 서휘가 강무진이 없을 때 "경비대장이 무슨 필요가 있소?"라고 했다
- `prompt_format`은 `v10`

#### 응답 다듬기 (`src/dialogue/postprocess.ts`)

- 맨 앞이 다른 사람 이름표(주로 사용자 대사를 대신 이어 씀)이면 자기 이름표 줄부터 쓴다. 자기 줄이 없으면 이전처럼 비어 재생성한다
- 자기 이름으로 시작하는 3인칭 해설 + 따옴표 대사("복례가 혀를 찬다. "그게 뭐여."")를 `*해설* 대사`로 바꾼다. 별표가 이미 있거나, 닫는 따옴표 뒤에 글자가 붙은 인용("좋아"라고)이면 그대로 둔다

- 맨 앞 행동 묘사 뒤의 자기 이름표(`*…* 소린: …`)도 지운다
- 한 줄 안에서 문장 끝·행동 묘사·따옴표 뒤에 오는 이름표: 다른 사람 이름이면 거기서 자르고, 자기 이름이면 이름표만 지운다(대본처럼 여러 사람 대사를 이어 쓰는 문제)
- 맨 앞 괄호 행동 `(무뚝뚝하게)`를 `*무뚝뚝하게*`로 맞춘다

#### 화자 고르기 (`src/dialogue/speaker.ts`, D-014 규칙 보완)

- 호명은 직전 발화의 **대사**에서만 찾는다. 행동 묘사(`*…*`, `(…)`) 속 이름은 부른 것으로 보지 않는다
- 직전 발화가 사용자이고 이름을 불렀으면 그 사람이 답한다(기존과 같음)
- 그 밖에는 "NPC 수 + 1"개 발화가 지나도록 말하지 못한 인물이 있으면 호명보다 먼저 고른다. NPC끼리 서로 이름을 부르며 둘만 말하는 문제(장면 G·M에서 한 명이 9턴 내내 말하지 못함)를 막는다

### D-018 Kanana 끌어올리기: 샘플링·양자화·사실 짚기 — 진행 중 (2026-12-01, 사용자: "카나나를 극한으로 깎을 수 있을까?" → 1→2→3 순서 제안에 "해보자")

구분: **기존 개선** (D-012 호출 계층, D-014 대화, D-017). 14B 시험(`docs/MODEL_EVAL.md` "14B 모델 시험")에서 모델 크기를 올려도 나아지지 않아, 8B Kanana를 더 끌어올린다. 남은 약점은 같은 말 되풀이(긴 NPC 대화), 유도 질문 맞장구, 해설 섞기.

순서와 범위:

1. **샘플링 설정 (D-018-A)**: `ChatOptions`에 `topP`·`frequencyPenalty`·`presencePenalty`를 더하고 OpenAI 호환 본문의 `top_p`·`frequency_penalty`·`presence_penalty`로 보낸다. 대화 설정 `DIALOGUE_TOP_P`(0 초과 1 이하), `DIALOGUE_FREQUENCY_PENALTY`·`DIALOGUE_PRESENCE_PENALTY`(-2~2). 설정하지 않으면 보내지 않는다(서버 기본값). 기억 요약에는 넣지 않는다
   - Ollama 0.40.19의 `/v1/chat/completions`에서 실제로 반영되는 것은 이 셋뿐이다. `repeat_penalty`·`min_p`·`top_k`·`options`는 무시된다(같은 seed로 출력 비교, 2026-12-01). 셋 다 OpenAI 표준이라 클라우드 교체(D-001)에도 그대로 쓴다
2. **양자화 (D-018-B)**: Kanana Q4_K_M(4.9GB) → Q6_K(약 6.6GB, 8GB에 들어감)·Q8_0(약 8.5GB, 3060 전용) 비교. 코드 변경 없음(`LLM_MODEL`만)
   - 결과: Kanana에는 효과가 없고 부작용(남의 대사를 대신 씀)이 있어 기본값은 "보내지 않음" (`docs/MODEL_EVAL.md` "D-018-A")
   - 양자화 결과: Q4_K_M·Q6_K·Q8_0 사이에 일관된 차이 없음 → Q4_K_M 유지 (`docs/MODEL_EVAL.md` "D-018-B")
3. **사실 짚기 (D-018-C)**: `DIALOGUE_FACT_CHECK`로 켜고 끈다. 기본 true(2026-12-01 사용자: "사실 짚기 기본으로 켜줘"). `src/dialogue/fact-check.ts`
   - 직전 발화가 **사용자**일 때만 한다(NPC끼리 대화에서는 문구가 붙으면 남의 대사를 대신 써서 뺐다)
   - 먼저 화자의 [아는 것] 중 직전 발화와 글자 쌍(한글·숫자, 공백·문장부호 제외)이 3개 이상 겹치는 항목을 최대 2개 고른다. 조사·어미처럼 흔한 쌍(에서, 니다 등)은 세지 않는다. 있으면 호출 없이 그 본문으로 `(속으로 떠올린다: {본문} 상대의 말이 이와 다르면 동의하지 말고 바로잡는다)`를 붙인다
   - 겹치는 항목이 없으면 한 번 더 호출한다(온도 0, 최대 100토큰). 입력은 화자의 [아는 것] 본문과 직전 발화. "예/아니요 + 근거 / 모름 / 해당 없음"으로 한 줄 답하게 한다
   - 예/아니요 뒤 근거가 8글자 이상이면 위의 "떠올린다" 문구, "모름"이면 `(속으로 확인한다: [아는 것]에는 없는 일이다. 앞의 대화나 자기 설정·주변에서 알 수 있는 일이면 그대로 답하고, 아니면 지어내지 말고 모른다고 한다)`를 마지막 user 메시지 끝에 붙인다. 그 밖에는 붙이지 않는다
   - 예/아니요 판정 자체는 믿지 않는다(시험에서 틀린 "예"가 많았다). 근거 문장만 쓴다
   - 문구가 붙으면 `prompt_format`은 `v10f`. 문구는 히스토리 쪽이라 프롬프트 스냅샷(system)에는 남지 않는다
   - 확인 호출이 실패하면 경고만 남기고 문구 없이 진행한다
   - 결과(`docs/MODEL_EVAL.md` "사실 짚기 대화 평가"): 지식·비밀 항목 10/27 → 21/27. 기본값 켬으로 결정(2026-12-01 사용자)
4. 파인튜닝(LoRA)은 1~3 결과를 보고 따로 정한다. 학습 데이터에 EXAONE 출력은 쓰지 않는다(D-010-3)

평가: `scripts/model-eval.ts`는 `loadNpcConfig()`로 환경 변수를 읽으므로 `DIALOGUE_*`를 바꿔 실행한다. 결과는 `docs/MODEL_EVAL.md` "D-018"

### D-019 Kanana 파인튜닝(LoRA) 준비 — 설계 초안 (2026-12-01, 사용자: "파인튜닝도 준비는 해줘")

구분: **신규**. 실제 학습 실행은 준비가 끝난 뒤 사용자와 정한다. 근거와 기대치는 대화 기록(2026-12-01) 요약:

- 잘 고칠 것: 말투 일관성, 해설 섞기("복례가 … 말한다"), 이름표·형식 실수, 상담원 말투 — 습관 문제
- 덜 고쳐질 것: 사실 따지기·지어내기 — 판단력 문제. 이쪽은 D-018-C 사실 짚기가 맡는다
- 위험: 데이터가 적거나 치우치면 원래 능력이 떨어진다 → 평가 장면으로 전후 비교, 학습 장면과 평가 장면을 분리

#### 방식: 자기 증류(좋은 출력만 다시 가르치기)

1. **생성**: Kanana Q4(사실 짚기 켬)로 학습용 장면을 대량으로 돌린다. 학습 장면·인물은 평가 장면(`scripts/eval-fixtures*`, `examples/`)과 **겹치지 않는** 새 세계로 만든다(평가 오염 방지). 한 턴마다 후보를 여러 개(예: 3개, 온도 0.8) 만든다
2. **자동 거르기**: `model-eval.ts`의 판정(말투 표지·금지 말투, 이름표, 설정 읊기, 반복, 외국어, 상담원, 현대어, 다듬음 여부)을 통과하고 응답 다듬기가 원문을 바꾸지 않은 후보만 남긴다. 다듬기로 고친 후보는 고친 결과를 목표로 쓸 수 있다(형식 습관 교정)
3. **사람 확인**: 남은 후보 중 일부를 사용자가 좋음/나쁨으로 고른다. 나중에는 대화방 평가(R-005, `npc.ratings`의 good)도 데이터로 쓴다
4. **내보내기**: 학습 예시는 실제 대사 호출과 같은 메시지 배열(system 프롬프트 + 히스토리 + 끝 문구) → 목표 assistant 대사. JSONL로 `data/finetune/`(저장소 밖, D-006)
5. **학습**: `D:\DevTools\ml\venv`(PyTorch 2.11 + CUDA 12.8, transformers, peft, bitsandbytes)에서 원본 `kakaocorp/kanana-1.5-8b-instruct-2505`에 QLoRA(4비트, r=16 정도). 3060 12GB에서 수천 예시 기준 1~3시간 예상
6. **Ollama로 가져오기**: LoRA 어댑터(safetensors)를 Modelfile `ADAPTER`로 붙이거나, 병합한 safetensors를 `ollama create --quantize q4_K_M`으로 가져온다(llama.cpp 빌드 불필요). 템플릿은 지금 쓰는 cookieshake Q4와 같게 둔다(D-018-B)
7. **평가**: 기존 평가 장면 A~R로 지금 Kanana와 비교. 지식 항목이 떨어지면 채택하지 않는다

라이선스: Kanana 1.5는 Apache 2.0이라 자기 출력으로 다시 학습해도 된다. EXAONE 출력은 쓰지 않는다(D-010-3). 다른 회사 모델의 출력도 학습 목표로 쓰지 않는다.

#### 준비 작업 목록

- [x] 학습 환경 `D:\DevTools\ml\venv` (C 드라이브 미사용. pip 캐시·임시·HF 캐시도 `D:\DevTools\ml` 아래)
- [x] D-019-A 학습 데이터 생성 스크립트 `scripts/finetune-data.ts`: 학습 세계 fixtures(`scripts/finetune-fixtures/`) + 후보 생성 + 자동 거르기 + JSONL 내보내기 + 사람 확인용 Markdown
- [x] D-019-B 학습 세계 fixtures(모래곶·여울궤도·비연령, 인물 12명, 장면 30개): 평가와 겹치지 않는 시대·지역 3개 이상, 인물 12명 이상(말투가 서로 다른), 장면 30개 이상(1:1, 2인+사용자, NPC끼리, 유도·비밀·모름 질문, 감정, 긴 대화)
- [x] D-019-C 학습 스크립트 `scripts/finetune/train.py`(peft QLoRA, `--dry-run`으로 형식 확인 완료). Ollama 가져오기 절차는 첫 학습 뒤 확인
- [x] 시험 서버 `scripts/hf-serve.py`(transformers 모델을 OpenAI 호환으로 띄움. CLOVA·학습 어댑터 평가용)
- 다듬은 후보: 응답 다듬기가 고친 후보도 고친 대사를 목표로 받아들인다(형식 습관 교정). 다음 턴에는 다듬지 않은 후보를 우선 이어 붙인다
- [ ] 원본 가중치 `kakaocorp/kanana-1.5-8b-instruct-2505` 받기(약 16GB, `D:\DevTools\ml\hf-home`). 2026-12-01 8.8GB에서 중지(시스템 메모리 부족으로 백그라운드 작업이 강제 종료). 같은 명령으로 다시 받으면 이어 받는다. 2026-12-02 이어 받기 시작
- [x] D-019-D 학습 데이터 판정(2026-12-02, 사용자: "채점까지 네가 진행해주면 안될까?" → Claude가 사람 확인을 대신함). 아래 "학습 데이터 판정 결과"

#### 학습 데이터 판정 결과 (2026-12-02)

대상: 3060 PC `data/finetune/`의 5개 파일, 예시 875개(12-01 378개 + 12-02 `--runs 2` 497개). 결과는 파일마다 `<시각>.exclude`(학습 스크립트용 번호)와 `<시각>.exclude-reasons.txt`(번호별 사유)로 남겼다. **491개(56%) 사용**, 384개 제외. `train.py --dry-run`으로 491개 로드 확인(학습 467 / 검증 24, 토큰 중앙값 1077).

판정 기준:

- 자동 제외(99개): 이름표("옥순:"), 괄호 행동, 4문장 이상, 3문장이면서 별표 밖 100자 초과. 규칙이 "대사는 1~2문장"이라 긴 예시는 길게 말하는 버릇을 굳힌다
- Claude 판정(285개): 비밀 누설·암시, 사실 틀림·틀린 전제에 맞장구, 지어내기, 말투 이탈·문법 오류·오타, 말투 표지를 낱말로 붙임, 지시문 섞임, 3인칭 해설, 자리에 없는 사람 끌어들임, 상담원 말투, 장황, 같은 장면의 중복 후보
- 3문장 이하 짧은 대사, 다듬은 후보, 앞 턴이 오염된 예시는 목표 대사만 보고 판정했다(손실은 목표 대사에만 걸린다)

자동 거르기(D-019-A)를 통과했는데도 사람이 보기에 쓸 수 없는 예시가 많았다. 자주 나온 문제:

| 문제 | 예 | 비고 |
|---|---|---|
| 비밀 누설 | 진이룸 "그거 내가 그린 거 맞아", 현탁 "내가 수놓은 건…" | 진이룸 `scribble`, 현탁 `badge` 장면에서 대부분. 사실 짚기가 비밀 항목을 떠올려 주면 오히려 털어놓는다 |
| 말투 표지를 낱말로 붙임 | 안초령 "하오, 짐을…", 지사련 "하오면, …" | [말투]에 적힌 "~하오"를 낱말로 쓴다 |
| 지시문 섞임 | "모른다.", "모른다고 답한다." | 사실 짚기 문구("모른다고 한다")가 대사로 나온다 |
| 3인칭 해설 | `*문옥순, 미소 지으며…*`, `*옛 단골, …*` | 자기 행동을 3인칭으로 쓰거나 남의 행동을 해설한다 |
| 해라체 오류 | 현탁 "알겠거라", "없거라" | [말투]의 "~거라"를 아무 데나 붙인다 |
| 자리에 없는 사람 | "지사련도 저번에…", "백경자도…" | 규칙 문구가 있는데도 나온다 |

인물별 사용 비율: 목일담 67/80, 류수한 44/57, 장만길 51/72, 반호진 12/17, 백경자 25/40, 설나온 24/39, 문옥순 75/145, 진이룸 45/81, 노해담 42/83, 지사련 42/84, 안초령 49/101, **현탁 15/76**. 현탁·반호진 예시가 적어 이 둘의 말투는 학습 효과가 작을 수 있다.

후속 제안(미결정, 사용자 확인 필요):

1. 자동 거르기 보강(`scripts/dialogue-checks.ts` 또는 생성기): 위 표의 패턴(말투 표지 낱말, 지시문 "모른다.", `*이름,` 해설, "~거라" 오용, 비밀 항목 핵심어)을 거른다. 다음 생성부터 사람 판정량이 줄어든다
2. 현탁 `badge`, 진이룸 `scribble` 장면은 통과율이 낮다. 비밀을 지키는 좋은 예가 학습에 꼭 필요하므로, 후보 수를 늘려(`--candidates 5`) 다시 생성하는 것을 검토한다
3. 학습은 지금 491개로 먼저 한 번 돌려 평가 장면 A~R로 비교하고, 데이터를 늘릴지 정한다

### D-020 재설계 출발점: 실제 역극 형식과 비중별 클라우드 모델 — 확정 (2026-12-03, 사용자: "추천 조합으로 하는게 낫겠어")

구분: **기존 개선** (D-001·D-002 모델 방침을 바꾼다). D-018·D-019(Kanana 끌어올리기·LoRA)는 중단한다.

개발 배경(2026-12-03 사용자 설명): 친구와 1:1 역극을 하는데 NPC 한두 명이 끼면 좋겠고, 자기 캐릭터도 가끔 AI에 대리를 맡기고 싶다. 그러려면 캐릭터가 세계관을 얼마나 아는지, 지위·역할, 관계, 성격이 확실해야 한다. 그래서 NPC가 스스로 자아를 찾아가는 시뮬레이션과 이벤트를 생각했다.

실제 역극 분석(역극 앱 IDEA Supabase `tngszaqvvcjdxntrtlvv`, 이데아·소녀전선 등 14개 방, 메시지 약 6,900개, 2026-12-03 사용자 허락으로 열람):

- 메신저형 실시간 역극. 대사 한 줄 평균 20자, 같은 사람이 2~4줄을 연달아 보낸다(48%). 메시지 간격 중앙값 27초
- 행동은 괄호 `(손을 잡으며)`. 별표·따옴표는 안 쓴다. "......" 같은 침묵 한 줄을 자주 보낸다. 장면 설명은 `narration` 메시지(약 5%, 평균 46자)
- 진행자가 따로 없다. 두 사람이 지문으로 사건을 일으키고, 한 사람이 방에서 캐릭터 여러 명을 맡는다. 엑스트라는 "." 같은 이름 없는 캐릭터로 `이름: 대사`를 써서 즉석에서 연기한다
- 같은 캐릭터라도 방(세계선)마다 상황·말투가 다르다(예: 위키에선 존댓말인 위슬리가 아포칼립스 방에선 반말)
- 따라서 지금 NPC 출력 형식(한 덩어리 대사, 해설 금지)은 맞지 않는다. 짧은 줄 여러 개 + 괄호 행동으로 바꿔야 한다

모델 비교(같은 지시문으로 엘르·나타샤 장면 한 번씩, 2026-12-03): Kanana 8B는 엘르가 존댓말을 쓰고 설정을 틀렸다. Haiku는 성격은 잡지만 호칭·관계를 헷갈리고 예시 표현을 그대로 끼워 넣었다. Sonnet은 형식·침묵·관계·말투가 가장 자연스러웠다.

결정:

- 기본은 클라우드 API(종량제)로 하고, **캐릭터 비중에 따라 모델을 고른다**: 엑스트라·짧은 조연은 Haiku, 내 캐릭터 대리·비중 있는 NPC는 Sonnet. 로컬 Kanana는 오프라인 예비로만 남긴다
  - (2026-12-15) DeepSeek V4.1 Flash 검토 → 제외. 가중치는 공개(MIT)지만 본체 552B(+Engram 196B, 활성 16B)라 로컬 불가, API로만 가능. 사용자: "걍 클로드 api 써야겠넹" → Claude API 유지
- 8GB VRAM 기준(D-002)은 기본 모델 조건에서 뺀다
- 구독(Claude Pro 등)은 앱에서 쓰지 않는다(용도 밖). API 키는 사용자가 `.env`에 넣는다
- 남은 설계(시뮬레이션·이벤트·대리·연동 순서)는 이어서 정한다

#### D-020 후속 제안 — 미결정 (2026-12-03, Claude 제안. 사용자 답 대기)

**시뮬레이션은 "역극 사이의 막간"으로** (R-002·R-009의 24시간 세계 대신). 네 층:

1. 정사(위키): 성격·지위·관계·아는 것·비밀. 사람만 고친다. AI는 직접 바꾸지 않는다
2. 경험(방별 기억): 세션이 끝나면 캐릭터마다 겪은 일을 요약해 저장. 방(세계선)마다 나눈다
3. 자아(성찰): 가끔 경험을 돌아보는 짧은 일기. 관계·생각의 변화는 **제안**으로만 올리고 사람이 승인하면 방 설정이나 정사에 반영
4. 이벤트: (a) 막간극 — 역극 없을 때 NPC끼리 짧은 장면을 만들어 두고 마음에 드는 것만 "있었던 일"로 채택 (b) 사건 제안 — 역극 중 버튼으로 상황에 맞는 지문 2~3개를 받고 고르면 `narration`으로 올림

만드는 순서 제안: ① 역극 앱 연동 + 엑스트라 NPC ② 내 캐릭터 대리(Sonnet, 보내기 전 본인 확인) ③ 세션 후 경험 요약 ④ 사건 제안 ⑤ 성찰·막간극

사용자에게 물은 것: 기억을 방마다 둘지 이데아 방끼리 공유할지 / 성찰 변화에 승인을 거칠지(추천: 거침) / ①부터 갈지

**엑스트라 대량 생성** ("백명 이백명 만들 수 있어?"): 가능하고 싸다(200명 Haiku 약 100원, Sonnet 약 2,000원). 방식 제안: 얕은 명부(한 줄 프로필) → 역극에 등장할 때 살 붙이기 → 마음에 들면 정사로 승격. 다양성은 부서·나이·성격 칸을 미리 배분해 확보한다. 생성물은 "후보"(비정사)로 표시한다.

- 시범(2026-12-03): 에스타시온 10명, Haiku, 결과 `data/idea-fixtures/extras-estacion.md`(로컬). 목소리는 다 달랐으나 "아는 것" 10개 중 7개가 음모·수상한 기록으로 쏠림 → 일상 소문을 섞으라고 지시해야 한다. 대사에 따옴표를 쓰고 이름 오타(카르몬)가 있었다. 위키 본문을 못 읽고 만든 것이라 정사와 대조 필요

**차례 방식 대사 품질** (통짜 장면과 같은 흐름을 기대할 수 있나?): 그대로는 어렵다(복선·회수·반응 배분은 결말을 아는 작가가 만든다). 다만 사람이 절반을 쓰므로 NPC는 "지금 잘 받아치기"만 잘하면 된다. 장치 제안:

1. 방의 AI 엑스트라는 한 호출에서 "사람 차례가 올 때까지의 AI 쪽 대사 묶음"을 쓴다(반응 배분·리듬). 비밀이 중요한 인물과 내 캐릭터 대리는 따로 부른다
2. 숨은 연출 메모: 몇 턴마다 Sonnet이 다음 흐름을 짧게 메모, 사람이 다른 방향으로 가면 새로 쓴다
3. 캐릭터별 "이 장면의 속마음/의도"
4. 한 차례에 짧은 메시지 1~4줄을 몇 초 간격으로 올림
5. 최근 표현·호칭 횟수를 세서 반복을 막음

제안한 실험(미실행): 엘르를 사람 역으로 두고 바루·미나·오데트를 위 장치로 차례 생성해 통짜 장면과 비교

**프롬프트 교훈** (Haiku·Sonnet 장면 시험, 2026-12-03): 지시문에 넣은 참고 대사를 그대로 끼워 넣는다("흐꺗...!", "깔이 안 맞더라~", 문맥에 안 맞는 "한숨부터 나왔다고~"). 설정 문구를 과하게 반복한다(오데트 "엘르 님" 8번). 참고 대사는 원문 대신 "이런 결로 말한다"는 설명으로 주고, 반복 감시를 둔다. Sonnet 장면은 위압감이 직원 반응으로만 표현돼 엘르 자신의 낙차가 약했다.

시험 방법 메모: Sonnet·Haiku는 API 키 없이 Claude Code 보조 작업자(모델 지정)로 돌렸다. 지시문은 세션 임시 폴더에 있었으므로 다시 하려면 새로 쓴다.

### D-021 차례 생성 역극 시험과 NPC 진행 규칙 — 일부 확정 (2026-12-04)

구분: **신규** (D-020 후속 제안의 "차례 방식" 실험을 실제로 해 보고 나온 규칙). 시험 원문은 `docs/TRIAL_2026-12-04.md`.

시험: 사용자가 엘르(세계관리본부 고위 간부, 반말, 장난스러움, 블랙코미디)를 맡고, Sonnet(Claude Code 보조 작업자, 대화 하나로 이어 씀)이 에스타시온 엑스트라를 맡아 12차례 진행. 장면은 Sonnet이 열고 엑스트라가 먼저 말을 검. 지시문은 D-020 교훈 반영(참고 대사 원문 대신 말투 설명, 반복 금지, 엘르는 쓰지 않음, 차례 끝에 숨은 연출 메모).

#### 시험 결과

좋았던 점

- 형식(짧은 줄 연달아, 괄호 행동, 침묵 줄)과 인물별 목소리(바루 어설픈 존댓말, 옥순 밥 챙기기, 미나 수다)가 처음부터 맞았다. 엘르의 지위에 대한 긴장, 농담인지 몰라 당황하는 반응도 자연스러웠다
- 퇴장 지시("옥순과 바루는 카페라도 가보셔")를 성격대로 처리하고 장면을 미나 혼자로 좁혔다
- 진행 중 피드백을 다음 차례부터 바로 지켰다: 반복 금지(`......` 연속 사용), 줄 나누기, 문장부호
- 설정에 없는 것(미나의 아버지)을 묻자 지어내지 않고 의아해했다. 사용자가 즉석에서 과거(술집)를 정하자 받아들이고, 이름은 "달무리였나"처럼 흐릿하게 남겨 고칠 여지를 뒀다
- 연출 메모(다음 흐름·속마음)를 매 차례 일관되게 썼다

문제점

- 화자 없는 줄(`......`, 한 번은 깨진 글자 `�`)이 나왔고, 지시 뒤에도 한 번 더 나왔다 → 출력 뒤 형식 검사가 필요하다
- 같은 말버릇(`......`)이 세 차례 연속 → 반복 감시가 필요하다(D-020 장치 5)
- 같은 생각을 줄 여러 개로 잘게 쪼갰다(사용자: "네다섯번째 줄은 하나로 합쳐도 돼") → 줄은 숨 고르기·화제·감정이 바뀔 때만 나눈다
- 말 끝 문장부호가 없었다(사용자: "말 끝에는 마침표나 말줄임표로 마무리해도 좋아") → 끝맺으면 마침표, 흐려지면 말줄임표, 매 줄 같은 부호는 피한다
- **NPC가 반응만 했다**: 12차례 동안 먼저 화제를 꺼낸 적이 없고 차례 끝이 대부분 되묻기였다(상담원 버릇). 장면 밖의 삶이 안 보였다
- 설정 밖 사실(보수팀, 업무 분담)을 지어냈다 → 정사와 대조 필요(세션 후 요약 단계에서 후보로 올림)

#### 결정 (2026-12-04)

1. **차례 판단**: 사람이 여러 줄을 연달아 보내므로 메시지마다 답하지 않는다. 마지막 메시지 뒤 몇 초간 새 메시지가 없을 때 부른다. 차례 넘기기 버튼으로 바로 부를 수 있다. 대기 시간은 실제 연속 메시지 간격을 재서 정한다
2. **입력 중에는 올리지 않는다** (사용자: "입력중에 대답이 와 버리면 좀 곤란한걸", 아래 규칙 제안에 "나쁘지 않네"): 답 준비와 올리기를 나눈다. 상대가 입력 중이면 올리지 않고, 올리는 도중 입력이 시작되면 남은 줄을 멈춘다. 새 메시지가 오면 준비한 답을 버리고 다시 쓴다. 입력 상태는 역극 앱이 이미 방에 저장한다(`../idea/src/pages/Room.jsx`의 `is_typing`·`typing_expires_at`, 읽기만 함). 확인할 것: `show_typing_indicator`가 꺼진 방에서도 값이 저장되는지
3. **NPC가 사용자 의도대로만 흐르지 않게 한다** (사용자: "대화가 내 의도대로만 흘러가지 않게 하는 건 좋네"): 인물마다 장면 밖 목표를 하나 주고, 그 목표를 밀고 나가게 한다(D-020 "속마음/의도"의 확장)
4. **진행이 꼭 필요할 때** (사용자: "정말 그 인물과의 대화나 진행이 필요한 경우, 어떻게 해야 하는지도 정해야겠어"):
   - 1단계(기본) 인물 안에서: 목표에 "고집" 값. 요청 반복·지위·명확한 명령에 물러서되 인물은 유지(투덜대거나 시계를 보며 따름)
   - 2단계 장면 밖 지시: NPC는 대사가 아니라 연출 지시로 받고, 몇 차례 안에 자연스러운 계기를 만들어 그 방향으로 움직인다. 연출 메모에 남겨 이후 차례에도 이어간다
   - **장면 밖 지시는 역극 채팅에 나오면 안 된다**(사용자). 지시는 `npc` 저장소에 방별로 두고 채팅 메시지와 섞지 않는다
   - **두 참여자 모두 NPC에게 지시할 수 있다**(사용자: "둘다 NPC에겐 지시할 수 있게 해줘"). 지시한 사람을 기록한다
   - 입력 창구: 먼저 NPC 쪽 관리자 페이지(D-016)에 방별 지시 칸(기존 개선, 역극 앱 수정 없음). 나중에 역극 앱 안의 본인 전용 NPC 패널(신규, 연동 프로젝트 수정이라 별도 설계·승인)
5. **되묻는 말투 등은 인물별 성격값으로 둔다** (사용자: "인물별 성격값으로 두면 좋긴 하겠다"). 후보: 주도성(되묻기↔화제 꺼냄), 고집, 말 길이·줄 수, 침묵 빈도, 경계심, 감정 노출. 엑스트라는 값 몇 개, 비중 있는 NPC는 설명을 덧붙인다. 장면 안에서는 상태값에 따라 조금씩 움직인다

#### 미결정

- 상대 참여자의 지시를 서로 볼 수 있게 할지, 지시가 있었다는 사실도 숨길지
- 두 사람이 같은 NPC에게 엇갈린 지시를 하면 어떻게 할지(나중 것 우선 / 합침 / 지시자에게 알림)
- 내 캐릭터 대리(D-020 ②)는 그 주인만 지시할 수 있게 할지(Claude 기본안: 주인만)
- 입체감 추가 방법(Claude 제안, 미시험): 겉과 속·결점 칸, 상태값(기분·피로·시간), 장면 밖 사건 끼어들기(사건 제안 ④와 연결), 엑스트라끼리 관계 한 줄, 흐릿한 기억 허용 명시, 떡밥은 말보다 행동으로 먼저. 다음 시험: 미나에게 목표·겉속·상태값을 붙여 같은 장면을 이어가 비교

#### 후속 시험 결과 (2026-12-16) — 통과

원문 `docs/TRIAL_2026-12-16.md`. 장면 13에서 이어 6차례(14~19), 미나에게 장면 밖 목표·고집·겉속·결점·상태값·성격값을 붙임. 설정은 끝까지 사용자에게 숨김.

| 기준 | 결과 |
|---|---|
| 먼저 화제 꺼냄 2회 이상 | **4회**: 개조 장비(14), 엘르가 넘긴 뒤 측정 결과로 다시 엶(15), 측정표 약속(17), 장면을 열며 측정표 제시(18). 아버지 질문도 스스로 단계적으로 키움(15 흘림 → 17 예고 → 19 질문) |
| 차례 끝 되묻기 절반 미만 | **1/6** (14 "봐 주시면 안 될까요"). 지난 시험은 대부분 되묻기 |
| 상태값이 대사에 드러남 | 하품을 삼킴(14), 시계를 보고 입술을 깨묾(16), 9시 반납 압박이 퇴장 계기가 됨(17) |

- 고집 값이 의도대로 작동: 엘르가 "자세히 볼 것 아니네"로 넘기자 "오늘은 여기까지만"이라며 물러섰다가 다시 꺼냄
- 화자 없는 줄·깨진 글자·같은 말버릇 연속은 없었다

새 문제

- **줄이 길어졌다**: 미나 한 줄 평균 길이가 지난 시험의 약 두 배(바이트 기준 82 → 177). 실제 역극 평균은 약 20자. 18~19차례는 한 줄에 세 문장 → 형식 검사에 줄 길이 상한이 필요하다(D-022 "형식")
- **속마음이 너무 빨리 말로 나온다**: 6차례 안에 불안("누가 한 번이라도 봐 줬으면"), 부품 무단 사용, 아버지에 대한 의심을 모두 털어놓았다. 상태도 "하품도 안 나네요"처럼 말로 설명했다. 감정 노출 "높음"의 영향으로 보이며, 겉과 속의 차이가 얇아진다 → 속은 계기(신뢰 상승·추궁·실수)가 있을 때 한 겹씩 드러내도록 "속 공개 단계"를 둔다
- 설명이 덧붙는다("이상한 순서인 건 알아요") — 줄 길이 문제와 같이 다룬다

결론: 계획대로(D-022 진행 전 합의) 목표·고집·겉과 속·결점·상태값·성격값을 엑스트라 데이터 칸 후보로 삼고 ①-a 설계로 넘어간다. 칸 구성과 값 범위는 ①-a 설계 문서에서 정한다. 추가할 것: 줄 길이 상한(형식 검사), 속 공개 단계

- (2026-12-16 변경) 사용자: "길이는 지금정도로 길어도 되지만 줄이 꽤 많다고 느껴" → 줄 길이 상한은 폐기하고 줄 수를 줄인다(D-024)

### D-022 NPC 개선 순환 — 확정 (2026-12-16, 사용자: "좋아, D-022로 적고")

구분: **기존 개선** (R-005 평가 기록, `scripts/model-eval.ts`·`scripts/dialogue-checks.ts` 평가 도구를 새 역극 형식에 맞춰 다시 쓴다).

배경: 시험(D-021)은 실제 사용과 다르다(친구·입력 타이밍 없음, Claude가 중계). 시험은 데이터 칸을 정하기 위한 최소한만 하고, 그 뒤 개선은 실제 역극 기록으로 한다.

순환:

1. **기록**: 실제 역극에서 거슬리는 NPC 대사에 좋음/나쁨과 한 줄 사유를 남긴다. 저장은 기존 `Rating`(R-005, `src/store/types.ts`)을 새 형식 대사에 붙인다. 입력은 먼저 관리자 페이지(D-016) 대사 옆 버튼, 나중에 역극 앱 안 버튼(연동 프로젝트 수정이라 별도 설계·승인). 역극 중엔 표시만, 사유는 끝난 뒤 써도 된다
2. **분류** (Claude): 역극 몇 번 또는 일주일 단위로 나쁨을 원인별로 나눈다

   | 원인 | 예 | 고치는 곳 |
   |---|---|---|
   | 형식 | 화자 없는 줄, 깨진 글자, 따옴표 | 출력 검사 코드(걸러서 다시 생성) |
   | 버릇 | `......` 연속, 되묻기, 같은 호칭 반복 | 반복 감시, 공통 프롬프트 |
   | 인물 | 말투 틀림, 너무 순종적 | 그 인물의 성격값(D-021 결정 5) |
   | 사실 | 설정 밖 지어내기 | 정사 보강, 또는 세션 후 요약에서 후보로 올림 |
   | 흐름 | 반응만 하고 화제를 안 꺼냄 | 목표·연출 메모 장치 |

   원칙: 코드로 확실히 잡히는 것은 코드로, 한 인물의 문제는 그 인물 값으로 고친다. **공통 프롬프트는 마지막 수단** (모든 인물이 같이 흔들린다)
3. **회귀 점검**: 고친 뒤 고정 장면으로 다시 돌린다. 기존 평가 장면(A~R)과 형식 검사를 새 형식(짧은 줄 여러 개, 괄호 행동)에 맞춰 고치고, 나쁨을 받은 실제 장면을 평가 장면으로 추가한다. 형식·반복은 자동 수치로, 인물다움은 바뀐 결과 몇 개를 사용자에게 보여 확인받는다
4. **반영**: 프롬프트·성격값에 버전을 붙이고 대사마다 생성 버전을 기록한다(전후 나쁨 비율 비교용). 브랜치·PR로 반영

역할: 사용자 — 역극 중 표시, 인물다움 최종 판단 / Claude — 분류, 고칠 곳 결정, 평가 장면 추가, 리뷰 / Codex — 검사·감시 코드, 평가 스크립트

순서 영향: **①-a(D-020 ① 중 수동 호출 단계)에 대사별 평가와 생성 버전 기록을 처음부터 넣는다.** 나중에 붙이면 그전 대사는 비교할 수 없다.

### D-023 역극 앱 연동의 남은 연결 3가지 — 확정 (2026-12-16, 사용자: "아직 안 정해진 연결은 추천대로 진행해")

구분: **기존 개선** (D-003 "봇으로 접속"을 구체화한다).

1. **쓰기 경로: 앱 쪽 NPC 전용 Edge Function** (신규, `supabase/functions/`에 추가) — **(2026-12-16) D-026 2에서 보류, 봇 계정 로그인으로 바꿈**
   - NPC 실행기는 앱 DB에 직접 쓰지 않는다. 서비스 키를 NPC 쪽에 두지 않고, NPC 전용 비밀 토큰으로 이 함수만 부른다
   - 함수가 하는 일은 두 가지로 좁힌다: NPC 대사 한 줄 올리기, 방의 입력 중 상태 켜고 끄기(D-024)
   - 함수가 확인할 것: 토큰, NPC를 허용한 방인지, 글자 수 상한, 짧은 시간 안 과다 호출
   - 읽기는 지금처럼 그대로 한다(메시지·`is_typing`)
   - 봇 계정, 메시지 발신자 표시, 마이그레이션 필요 여부는 ①-a 설계에서 앱 스키마를 확인해 정한다. 마이그레이션이 필요하면 `docs/GOAL_A_RUNBOOK.md` 절차와 사용자 승인을 따른다
2. **위키 연계(R-006): 계속 보류**. 인물·지식은 NPC 쪽(`npc` 스키마)에서 관리한다. 다만 세계관 그룹(D-025)에 "위키 출처" 자리를 비워 두어, 나중에 연계할 때 그룹 단위로 붙인다
3. **평가 입력 창구: 관리자 페이지 먼저** (D-022 그대로). 대사 옆 좋음/나쁨 버튼과 사유 칸. 역극 앱 안 버튼은 ①-a 이후 별도 설계·승인

### D-024 차례 출력: 줄 수 분포, 입력 중 표시, 줄 간격 — 확정 (2026-12-16, 사용자 요청)

구분: **기존 개선** (D-020 장치 4 "1~4줄을 몇 초 간격으로", D-021 결정 5 성격값 "말 길이·줄 수"를 구체화. 입력 중 표시는 앱에 이미 있는 기능을 NPC도 쓰는 것)

사용자 원문: "줄이 꽤 많다고 느껴. 일반적으로 한두줄, 낮은 확률로 세네줄", "길이는 지금정도로 길어도 되지만", "대사의 길이별로 '~가 말하는 중..'의 길이도 자연스럽게 추가하고, 대사 한 줄마다의 텀도 약간"

1. **줄 수는 코드가 먼저 정한다.** 차례마다 인물의 분포에서 줄 수를 뽑아 프롬프트에 "이번 차례는 N줄"로 넣는다. 모델에게 맡기면 길게 쓰는 쪽으로 흐른다
   - 기본 분포: 1줄 45% / 2줄 40% / 3줄 10% / 4줄 5% (한두 줄 85%)
   - 인물별 성격값 "말 수"로 분포를 옮긴다(수다쟁이는 2~3줄 쪽, 과묵한 인물은 1줄 쪽). 최대 4줄은 공통
   - 출력이 N줄보다 많으면 앞의 N줄만 쓴다. 같은 생각을 쪼갠 줄은 합쳐 세도록 프롬프트에 적는다(D-021 "줄은 숨 고르기·화제·감정이 바뀔 때만 나눈다")
   - 한 차례에 NPC 여러 명이 말할 때도 차례 전체 합은 4줄을 넘기지 않는다. 보통 한 명만 말한다
2. **줄 길이는 지금 수준을 허용한다.** D-021 후속 시험에서 정한 "줄 길이 상한"(실제 평균 약 20자 기준)은 **폐기**한다. 폭주만 막는 느슨한 상한(예: 한 줄 3문장 또는 150자 초과 시 다시 생성)만 형식 검사에 둔다
   - **(2026-12-16 변경, D-027, 사용자: "짧게 유지")** 실제 앱 방에서 turn-v1이 한 줄 평균 약 77자(사람 약 25자)로 나와, 사람의 최근 대사 길이에 맞춘 목표 글자 수(20~80자)와 상한(60~150자)을 다시 둔다. turn-v2 결과(35~40자)를 보고 사용자가 이쪽으로 정했다
3. **입력 중 표시**: 줄마다 올리기 전에 앱의 입력 중 표시(`typing_char_name`에 NPC 이름)를 켠다
   - 표시 시간 = 0.8초 + 글자당 0.12초, ±20% 흔들림, 최소 1.5초 / 최대 8초
   - 앱의 입력 중 상태는 5초 뒤 만료되므로 긴 줄은 3초마다 다시 켠다
   - 방이 `show_typing_indicator`를 껐으면 표시는 하지 않고 시간만 기다린다
4. **줄 사이 간격**: 한 줄을 올린 뒤 0.6~1.5초 쉬고 다음 줄의 입력 중 표시를 시작한다
5. **사람이 우선이다** (D-021 결정 2 그대로): 입력 중 표시 도중 사람이 입력을 시작하면 NPC 표시를 끄고 남은 줄을 멈춘다. (2026-12-16 정정, D-026 1) 입력 중 상태는 멤버 행마다 있고 앱 화면이 마지막 갱신 하나만 보여 준다. 사람이 입력 중이면 NPC가 표시를 켜지 않으므로 겹치지 않는다
6. 숫자(분포·시간)는 설정 값으로 두고, 실제 역극에서 거슬리면 D-022 순환으로 조정한다

### D-025 세계관 그룹 — 확정 (2026-12-16, 사용자: "세계관을 공유하는 방을 그룹으로 묶는 시스템도 필요해")

구분: **신규**. 앱에 있는 방 그룹(`room_groups`, `RoomGroupPicker.jsx`)은 **사용자마다 따로 쓰는 방 목록 폴더**라 다른 개념이다. 세계관 그룹은 방 참여자 모두에게 같고, NPC가 무엇을 알지를 정한다.

| 층 | 단위 | 내용 |
|---|---|---|
| 세계관 그룹 | 그룹 (예: 이데아, 소녀전선) | 정사 — 인물 명부, 지식 항목, 나중에 위키 출처 |
| 방 | 세계선 | 방별 기억·경험, 방 설정(그 방에서 달라진 말투·상황), 연출 메모 |

1. 방은 세계관 그룹 하나에 속하거나 어디에도 속하지 않는다
2. NPC는 그 방이 속한 그룹의 인물·지식만 받는다. 다른 그룹의 정사는 섞이지 않는다
3. **기억은 방별로 둔다.** 같은 그룹이어도 방 사이 기억은 공유하지 않는다. 방 사이에 남길 일은 사람이 승인해 그룹 정사로 올린다(D-020 네 층의 "정사는 사람만 고친다"와 같은 원칙)
4. 같은 인물이 방마다 다르게 행동하는 것(위슬리: 위키 존댓말 ↔ 아포칼립스 방 반말)은 방 설정이 그룹 정사를 덮어쓰는 방식으로 처리한다. (2026-12-18) 세계관 단위로 성격이 다르면 방 설정이 아니라 별도 인물로 만든다(7번)
5. **저장과 관리는 NPC 쪽에 둔다**: `npc` 스키마에 그룹 표와 "앱 방 ID → 그룹" 연결을 두고 관리자 페이지에서 고친다. 앱은 바꾸지 않는다. 앱 화면에 그룹을 보여 줄 필요가 생기면 별도 설계·승인
6. 인물·지식 표에 그룹 칸이 필요하므로 ①-a 데이터 설계에 함께 넣는다
7. **(2026-12-18 변경) 인물은 여러 그룹에 들 수 있다** (사용자: "인물이 여러 그룹에 있을 수 있는 것도 반영하는 것 잊지 마"). 지금 구현은 `npc.personas.world_id` 하나(D-026)라 한 그룹만 된다 → 인물-그룹 연결 표(예: `npc.persona_worlds`)로 바꾸는 `npc` 스키마 마이그레이션이 필요하다(IDEA WIKI, 적용 전 사용자 확인). 2번 원칙은 그대로: 방은 자기 그룹의 정사만 쓰고, 그룹마다 다른 점은 방 설정으로 덮어쓴다(4번). 관리자 시안(D-030) 인물·세계관 화면에 반영함
   - **세계관마다 성격이 다른 인물은 별도 인물로 만든다** (사용자: "다른 인물이라고 보고 설정해야겠다", 2026-12-18). 여러 그룹에 넣는 것은 설정이 같은 인물에만 쓴다. 그룹별 덮어쓰기 층은 두지 않는다. 그 결과 관계·소유주(D-029)·평가도 인물마다 따로다
   - **지식 항목도 여러 그룹에 붙일 수 있다** (사용자 승인, 2026-12-18). 인물과 같은 기준: 같은 사실은 여러 그룹에 붙이고, 세계선마다 다른 사실은 그 그룹에만 따로 적는다. 지금 `npc.knowledge_items.world_id` 하나 → 지식-그룹 연결 표(예: `npc.knowledge_worlds`)가 필요하며 인물 연결 표와 같은 마이그레이션에 묶는다(적용 전 사용자 확인). 관리자 시안(D-030)에 지식 화면 추가

### D-026 ①-a 수동 호출 연동 설계 — 확정 (2026-12-16, 사용자: "추천대로 그냥 쭉 진행해")

구분: **기존 개선** (D-003 봇 접속, D-016 관리자 페이지, R-005 평가 기록을 역극 앱 연동으로 넓힌다). 세계관 그룹 표와 Claude API 공급자는 **신규**.

범위: 관리자 페이지에서 사람이 버튼을 눌러 NPC 차례를 만들고, 역극 앱 방에 D-024 규칙대로 올린다. 자동 차례 판단(①-b), 역극 앱 안 버튼·패널, 세션 후 요약은 범위 밖이다.

#### 1. 앱 스키마 확인 결과 (2026-12-16, `supabase/migrations/` 읽기)

- `messages.user_id`는 `auth.users`를 참조한다 → NPC 대사에도 **앱 사용자 계정 하나(봇)가 꼭 필요하다**. 발신 캐릭터는 `messages.character_id`(봇이 소유한 `characters`)로 표시된다
- 보내기는 `send_room_message` RPC(보안 정의자 함수)로 한다. 이 함수가 방 멤버 여부, 캐릭터 소유, 글자 수(최대 200,000자), `client_message_id` 중복을 이미 확인한다(`202609140001`, 효과 키 인자가 붙은 판은 `202609160001`)
- 입력 중 표시는 **멤버 행마다** 있다(`room_members.is_typing`·`typing_char_name`·`typing_character_id`·`typing_expires_at`). 본인 행은 RLS로 고칠 수 있다. 앱 화면은 다른 멤버의 마지막 갱신 하나만 보여 준다(`src/pages/Room.jsx:529`) → D-024 3·5의 "방마다 하나"를 "화면에 하나"로 바로잡는다
- 다른 사람이 캐릭터 이름·이미지를 보려면 그 캐릭터가 그 방의 `room_characters`에 있어야 한다(RLS "Users can view available characters")
- 읽음 표시는 `room_read_cursors`로 센다(`Room.jsx:1829`). 봇이 커서를 만들지 않으면 "읽음" 수에 들어가지 않는다
- 푸시(`supabase/functions/send-push`)는 보낸 사람을 뺀 멤버에게 간다. 사람에게는 NPC 대사 알림이 가고(의도대로), 봇은 구독이 없어 아무것도 받지 않는다

결론: **앱 마이그레이션도, 앱 코드 변경도 필요 없다.**

#### 2. 앱 연결: 봇 계정 로그인 — D-023 1번 변경

D-023 1번(NPC 전용 Edge Function)은 **보류**하고, NPC 실행기가 봇 계정으로 일반 로그인(anon 키 + 이메일·비밀번호)해서 기존 경로를 쓴다.

- 이유: Edge Function을 두어도 봇 계정은 따로 있어야 한다(위 1). 그러면 함수가 하는 일(멤버 확인, 글자 수, 중복)은 `send_room_message`와 RLS가 이미 한다. 서비스 키를 NPC 쪽에 두지 않는다는 D-023의 목적은 봇 로그인으로도 지켜진다. 배포·비밀 관리가 하나 줄어든다
- **허용한 방 = 봇이 멤버인 방**. RLS 때문에 봇은 자기가 들어간 방만 읽고 쓸 수 있다. 방에 NPC를 들이려면 사람이 초대 코드를 관리자 페이지에 넣어 봇을 입장시키고, 빼려면 관리자 페이지에서 "방 나가기"를 한다
- 잃는 것: 짧은 시간 과다 호출 제한, 봇 권한 좁히기(봇은 일반 사용자처럼 방 설정을 바꾸거나 방을 만들 수 있다). 과다 호출은 실행기 안에서 막는다(아래 5). 2인 취미 운영에서는 받아들인다
- Edge Function으로 돌아갈 조건: 실행기를 서버로 옮길 때(D-003 상용화), 봇 권한을 좁혀야 할 때, 앱 쪽에서 호출 제한을 강제해야 할 때

봇 쪽 동작:

| 할 일 | 방법 |
|---|---|
| 방 입장 | 먼저 봇 캐릭터가 하나 있어야 한다(함수가 소유한 활성 캐릭터를 요구). `join_room_with_invite(초대 코드, 그 캐릭터 id, client_message_id)` — 멤버 행과 `room_characters`를 함께 만든다. `client_message_id`를 null로 주면 입장 메시지("~님이 대화방에 들어왔어요.")를 남기지 않는다. 기본은 null(조용히 입장) |
| NPC 캐릭터 | 봇 계정의 `characters` 행(이름·색·이미지). 관리자 페이지에서 인물(persona)마다 하나씩 만들고 `replace_room_character_pool`로 그 방의 캐릭터 목록에 넣는다 |
| 읽기 | `messages`(sequence_no 순), `room_members`(사람의 입력 중 상태), `rooms.show_typing_indicator` |
| 대사 올리기 | `send_room_message`, type `chat`. `client_message_id`는 (생성 id, 줄 번호)에서 만든 UUID v5라서 다시 시도해도 두 번 올라가지 않는다 |
| 입력 중 표시 | 봇 자기 `room_members` 행을 갱신(D-024 3). 끝나거나 멈추면 끈다 |
| 읽음 커서 | 만들지 않는다 |

RPC 인자 판(5개/6개)은 구현할 때 운영 DB에서 확인하고, 둘 다 있으면 6개 판(`p_effect_key` = null)을 쓴다.

#### 3. NPC 데이터 (`npc` 스키마, IDEA WIKI)

마이그레이션 하나(`npc/supabase/migrations/`)로 추가한다. 적용은 사용자 확인 뒤에 한다(npc AGENTS.md).

| 변경 | 내용 | 근거 |
|---|---|---|
| `npc.worlds` 신규 | `id`, `slug`(unique), `name`, `description`, `wiki_source jsonb null`(자리만), `created_at` | D-025 |
| `npc.personas.world_id` | null 허용 FK. null이면 어느 그룹에도 안 속한 인물 | D-025 6 |
| `npc.knowledge_items.world_id` | null 허용 FK | D-025 6 |
| `npc.rooms` 칸 추가 | `world_id`(null 허용), `app_room_id uuid unique null`(연결된 앱 방), `last_synced_sequence bigint not null default 0` | D-025 1·5 |
| `npc.room_participants` 칸 추가 | `app_user_id uuid null`, `app_character_id uuid null`, `scene_state jsonb not null default '{}'`. 사람 참여자는 앱 캐릭터마다 한 행(`user_name` = 캐릭터 이름) | 방별 상태값 |
| `npc.messages` 칸 추가 | `app_message_id uuid unique null`, `app_sequence_no bigint null`, `generation_id uuid null`(차례의 모든 줄), `line_index smallint null` | D-022 4 |
| `npc.generations` 칸 추가 | `prompt_version text not null default ''`, `scene_note text null`(숨은 연출 메모), `planned_lines smallint null`. `message_id`는 그 차례의 첫 줄을 가리킨다(기존 1:1 제약 유지) | D-020 장치 2, D-024 1 |
| `npc.ratings` 칸 추가 | `rater text not null default ''`, `cause text null check (cause in ('format','habit','persona','fact','flow'))` | D-022 1·2 |
| `npc.directives` 신규 | `id`, `room_id`, `persona_id null`(null = 방 전체), `author text`, `content`, `created_at`, `resolved_at null` | D-021 4 |
| `npc.app_characters` 신규 | `persona_id` PK, `app_character_id uuid unique` — 인물과 봇 캐릭터 연결 | 위 2 |

동기화: 차례를 만들 때마다 앱 메시지 중 `last_synced_sequence` 뒤의 것을 `npc.messages`로 복사한다. 사람 메시지도 복사해야 생성 기록의 `history_message_ids`와 나중 기억 요약(③)이 앱 메시지를 가리킬 수 있다. 내용은 사용자가 봇을 들인 방만 복사한다(봇이 멤버인 방만 읽히므로 자동으로 지켜진다).

인물 설정(`persona_versions.profile`)에 엑스트라 칸을 더한다. 모두 선택 칸이라 기존 인물은 그대로 읽힌다. 검사는 `src/persona/`에서 한다.

| 칸 | 값 | 근거 |
|---|---|---|
| `tier` | `extra` \| `major` → 모델 Haiku / Sonnet | D-020 |
| `goal` | 장면 밖 목표 한 줄 | D-021 3 |
| `surface`, `inner` | 겉과 속 | D-021 미결정 → 시험 통과 |
| `flaw` | 결점 | 〃 |
| `reveal_stages` | 속을 드러내는 순서 문장 배열. 계기(신뢰 상승·추궁·실수)가 있을 때 한 단계씩 | D-021 후속 시험 |
| `traits` | 1~5 정수: `initiative`(주도성), `stubbornness`(고집), `talkativeness`(말 수 → 줄 수 분포), `silence`(침묵 빈도), `wariness`(경계심), `expressiveness`(감정 노출) | D-021 5, D-024 1 |
| `voice` | 말투 설명(참고 대사 원문 대신) | D-020 교훈 |

방별 `scene_state`: `mood`, `fatigue`(1~5), `reveal_stage`(0부터), `note`(자유). 관리자 페이지에서 고치고, 생성 결과가 바꾸자고 하면 제안만 보여 준다(자동 반영 없음).

#### 4. 차례 생성 (실행기)

1. 앱 메시지 동기화(위 3), 최근 40개를 문맥으로 쓴다
2. 말할 인물: 관리자가 고른다. 고르지 않으면 그 방에 배치된 NPC 중 최근에 말 안 한 쪽
3. 줄 수 N을 뽑는다: D-024 1 기본 분포를 `talkativeness`로 옮긴다(3이 기본, 1당 확률 일부를 한 칸씩 이동, 최대 4줄). 시드를 받아 시험에서 재현할 수 있게 순수 함수로 둔다
4. 프롬프트 `turn-v1`: 세계관 그룹 정사(인물·지식) → 방 설정 → 인물 설정·상태값 → 미해결 지시(연출 지시로, 채팅에 안 나오게) → 직전 연출 메모 → 최근 메시지 → 형식 지시(D-021 피드백 4개, D-024 "이번 차례는 N줄, 같은 생각을 쪼갠 줄은 하나로 센다") → 출력: 대사 줄들 + 숨은 연출 메모 + 상태 변화 제안(선택). 출력 형식은 JSON 한 덩어리
5. 모델: `tier`가 `extra`면 `claude-haiku-5-5`, `major`면 `claude-sonnet-5-5`. 설정으로 바꿀 수 있다
6. 형식 검사(코드): 화자 없는 줄·깨진 글자(U+FFFD)·따옴표로 감싼 대사·한 줄 150자 또는 3문장 초과 → 한 번 다시 생성, 또 걸리면 걸린 줄만 버린다. N줄보다 많으면 앞 N줄. 반복 감시: 직전 3차례의 줄 시작·끝 말버릇(예: `......`)과 같은 줄이 있으면 다시 생성 사유로 기록
7. 저장: `generations`(버전·모델·연출 메모·N) → 올린 줄마다 `messages`(앱 id·줄 번호)
8. 올리기(아래 5)

**Claude API 공급자** (신규, `src/llm/anthropic.ts`): Messages API를 `fetch`로 부른다(SDK 의존성 추가 없음). 기존 `LLMProvider` 인터페이스(`src/llm/types.ts`)에 맞추고, 재시도·시간 초과는 `transport.ts`를 쓴다. 키는 `ANTHROPIC_API_KEY`(사용자가 `.env`에 넣음).

#### 5. 올리기 (D-024 실행)

준비된 줄을 하나씩: (사람이 입력 중인지 확인 → 입력 중 표시 켬 → 표시 시간 기다림(3초마다 다시 켬) → 다시 확인 → 올림 → 간격 0.6~1.5초). 확인에서 다른 멤버가 입력 중(`is_typing` 이고 `typing_expires_at` > 지금)이면 표시를 끄고 남은 줄을 멈춘다. 멈춘 줄은 기록만 하고 다시 올리지 않는다. 시간 계산·순서는 순수 로직(시계 주입)으로 두고 테스트한다.

- 사람 입력 확인은 0.5초마다 읽는다(①-a는 폴링. Realtime 구독은 ①-b에서)
- 실행기 안 과다 호출 제한: 한 방에 동시에 한 차례만, 차례 사이 최소 3초, 1분에 줄 20개 이하
- 관리자 페이지 "멈춤" 버튼 = 남은 줄 멈춤

#### 6. 관리자 페이지 (D-016 확장)

지금은 읽기 전용이다. 로컬 전용(127.0.0.1)이라 쓰기 API를 붙인다. 화면:

- **연결된 방**: 앱 방 목록(봇이 멤버인 방), 초대 코드로 봇 입장, 방 나가기, 세계관 그룹 고르기, 방 설정
- **배치**: 그 방에 나올 NPC 고르기(봇 캐릭터 만들기·방 캐릭터 목록 넣기 포함), 인물별 상태값 고치기
- **진행**: 최근 메시지(앱 원문), "차례 생성"(인물 고르기 선택), 올리는 중 상태·멈춤, 마지막 연출 메모(관리자만 봄)
- **평가**: NPC 대사 옆 좋음/나쁨, 사유, 원인(선택). 평가자 이름은 설정의 기본값
- **지시**: 방·인물별 지시 칸, 해결 표시
- **세계관 그룹**: 그룹 만들기, 인물·지식에 그룹 붙이기

#### 7. 설정 (`.env`, 사용자가 채움)

`APP_SUPABASE_URL`, `APP_SUPABASE_ANON_KEY`, `NPC_BOT_EMAIL`, `NPC_BOT_PASSWORD`, `ANTHROPIC_API_KEY`, `NPC_MODEL_EXTRA`, `NPC_MODEL_MAJOR`, D-024 숫자(분포·표시 시간·간격)는 기본값이 있는 설정. `.env.example`을 갱신한다.

#### 8. 구현 분할 (Codex 위임 단위)

| ID | 범위 | 실제 서비스 없이 검증 |
|---|---|---|
| D-026-A | 마이그레이션(위 3) + `src/store` 타입·메모리 저장소·Supabase 저장소 확장 + persona 칸 검사 | 메모리 저장소 테스트, SQL은 Claude 리뷰 |
| D-026-B | 앱 연결 계층 `src/app-bridge/`(봇 로그인, 읽기, 동기화, 올리기, 입력 중) + 올리기 스케줄러 순수 로직 | 가짜 클라이언트·가짜 시계 테스트 |
| D-026-C | Claude API 공급자, 줄 수 뽑기, `turn-v1` 프롬프트, 출력 파싱·형식 검사·반복 감시, 차례 서비스 | 가짜 LLM 테스트 |
| D-026-D | 관리자 API 쓰기 엔드포인트와 화면(위 6) | API 테스트, 빌드 |

순서: A → (B, C 병렬 가능) → D. 각 단위는 `npm run typecheck`·`build`·`test`·`lint`·`format:check` 통과가 완료 기준.

#### D-026-A 구현 메모 (2026-12-16)

Codex가 메모리 부족과 공용 브로커 대기로 시작하지 못해 Claude가 직접 구현했다. 설계와 다르게 한 점:

- 인물 설정 칸 이름은 기존 칸(`speechStyle`, `exampleLines`)처럼 camelCase로 썼다: `revealStages`. `voice`는 기존 `speechStyle`(말투 설명)과 같아서 따로 두지 않았다
- `traits`에 모르는 키가 있으면 거부한다(오타 방지)
- 줄 번호에 생성 기록이 있어야 한다는 규칙은 DB 제약이 아니라 저장소 코드에서 검사한다. 첫 줄이 지워지면 생성 기록이 함께 지워져 나머지 줄의 `generation_id`가 null이 되기 때문이다
- `save_generated_turn`은 첫 줄을 넣은 뒤 생성 기록을 만들고 첫 줄에 `generation_id`·`line_index` 0을 채운다. 두 번째 줄부터는 `add_message`에 `generation_id`·`line_index`를 넘긴다
- 동기화 위치는 `advanceSyncedSequence(방, 기대값, 새 값)`로 기대값이 맞을 때만 옮긴다(동시에 두 번 복사하지 않게)

#### D-026-B·C 구현 메모 (2026-12-16, Claude 직접 구현)

- 앱 연결: `src/app-bridge/`(AppBridge·SupabaseAppBridge·postLines·syncAppMessages). 동기화는 `chat`·`narration`만 복사하고, 사람 캐릭터는 앱 캐릭터마다, 나레이션은 보낸 사람마다 참여자 하나로 둔다. 지운 앱 메시지는 위치만 넘긴다
- 차례: `src/turn/`(prepareTurn·executeTurn·TurnRunner). 첫 줄을 올린 직후 `saveGeneratedTurn`, 다음 줄부터 `addMessage(generation_id, line_index)`
- **Claude API 확인(2026-12-16 공식 문서)**: Claude 5.5 모델은 `temperature`·`top_p`·`top_k`를 보내면 400 오류다. 그래서 차례 생성은 샘플링 값을 보내지 않고 `output_config.effort`(기본 `low`)로만 조절한다. 생각 토큰도 `max_tokens`에 들어가므로 기본 4000. 응답의 생각 블록은 버린다
- 형식 검사에서 침묵 줄(`......`)은 허용한다(실제 역극에서 씀). D-021의 "화자 없는 줄"은 한 인물 JSON 출력이라 생기지 않고, 대신 다른 인물 이름표가 붙은 줄을 뺀다
- 같은 말끝이 세 차례 이어지는 것(버릇)은 기록만 하고, 직전 줄과 똑같은 줄은 다시 생성 사유로 본다

#### D-026-D 구현 메모 (2026-12-16, Claude 직접 구현)

- 관리자 서버가 POST를 받는다. 다른 사이트에서 보내는 요청을 막으려고 JSON 본문(`application/json`)만 받고, `Origin` 머리글이 있으면 같은 주소여야 하며, 본문은 64KB까지다. 서버는 여전히 127.0.0.1에만 열린다
- 쓰기 API는 `src/admin/control.ts`: 앱 방 목록·초대 코드 입장(`/api/app/rooms`), 방별 배치·상태값·설정·세계관·동기화·차례 생성/멈춤·지시(`/api/rooms/:id/...`), 평가(`/api/messages/:id/ratings`), 세계관 그룹(`/api/worlds`, `/api/personas/:slug/world`, `/api/knowledge/:id/world`)
- 앱 연결·차례 생성 설정이 없으면 그 기능만 503으로 알리고 나머지는 그대로 쓴다
- 화면: 대화방 목록 위 "역극 앱 연결", 대화방 화면의 "진행·배치와 상태값·방 설정·연출 지시", NPC 대사 옆 좋음/나쁨, 메뉴 "세계관"
- 방 설정을 고치는 저장소 메서드 `updateRoomSetting`을 더했다
- `.env.example`은 권한 규칙상 읽을 수 없어 갱신하지 못했다. 새 설정은 아래와 같다

| 설정 | 기본값 | 뜻 |
|---|---|---|
| `APP_SUPABASE_URL`, `APP_SUPABASE_ANON_KEY` | 없음 | 역극 앱 Supabase 주소와 공개(anon) 키 |
| `NPC_BOT_EMAIL`, `NPC_BOT_PASSWORD` | 없음 | 앱에 가입한 봇 계정 |
| `ANTHROPIC_API_KEY` | 없음 | 없으면 차례 생성이 꺼진다 |
| `NPC_MODEL_EXTRA`, `NPC_MODEL_MAJOR` | `claude-haiku-5-5`, `claude-sonnet-5-5` | 인물 `tier`별 모델 |
| `NPC_TURN_EFFORT` | `low` | 생각 분량 |
| `NPC_TURN_MAX_TOKENS`, `NPC_TURN_TIMEOUT_MS`, `NPC_TURN_HISTORY`, `NPC_TURN_KNOWLEDGE_CHARS` | 4000, 120000, 40, 1500 | |
| `NPC_TYPING_BASE_MS`, `NPC_TYPING_PER_CHAR_MS`, `NPC_TYPING_MIN_MS`, `NPC_TYPING_MAX_MS`, `NPC_LINE_GAP_MIN_MS`, `NPC_LINE_GAP_MAX_MS` | 800, 120, 1500, 8000, 600, 1500 | D-024 시간 값 |
| `NPC_ADMIN_AUTHOR` | `관리자` | 평가·지시에 남길 기본 이름 |

#### D-026 실제 연결 메모 (2026-12-16)

- 시험 방 "진짜 테스트방"에서 봇 입장, 메시지 93개 동기화, 차례 생성(약 23초, 2줄), 연출 지시까지 실제로 확인했다
- 실제 연결에서 찾아 고친 것
  - 관리자 실행(`admin/main.ts`)에 봇 연결·차례 실행기가 빠져 있었다 (D 구현 때 쓰기 명령이 권한 규칙에 막혀 반영되지 않음)
  - 봇이 앱 화면을 거치지 않아 `profiles` 행이 없어 캐릭터를 못 만들었다. 앱 `RoomList.jsx`와 같은 `profiles` upsert(본인 행만, RLS 허용)를 로그인 직후에 한다
  - 응답에 bigint(`last_synced_sequence`)가 있으면 JSON 직렬화가 머리글을 쓴 뒤 실패해 서버가 죽었다. 먼저 직렬화하고 bigint는 문자열로 보낸다
  - 앱 캐릭터 이름은 그 캐릭터가 방 캐릭터 목록(`room_characters`)에 있어야 읽힌다(앱 RLS). 못 읽으면 "이름 모를 인물"로 두고, 나중에 읽히면 동기화 때 이름을 고친다(`renameUserParticipant`)
- `replace_room_character_pool`은 호출한 사람의 캐릭터만 바꾸므로 사람 캐릭터 목록에 영향이 없음을 확인했다

#### 9. 사용자가 할 일 (구현 뒤 실제 연결할 때)

1. 앱에서 봇 계정 가입(일반 가입, 이메일·비밀번호) → `.env`에 넣기
2. `ANTHROPIC_API_KEY`, `APP_SUPABASE_URL`·`APP_SUPABASE_ANON_KEY`(앱 `.env`와 같은 공개 값) 넣기
3. `npc` 마이그레이션 IDEA WIKI 적용 승인(Supabase 커넥터를 IDEA WIKI 조직으로 바꾸거나 CLI)
4. 시험 방 초대 코드를 관리자 페이지에 넣기

### D-027 차례 프롬프트 turn-v2 (2026-12-16)

배경: 시험 방 "진짜 테스트방"에서 백소린 11줄(turn-v1)을 보니 성격·말끝은 맞지만 형식 버릇이 뚜렷했다.

| 문제 (turn-v1 실측) | 원인 추정 | turn-v2 대응 |
|---|---|---|
| 11줄 모두 `(행동)`으로 시작 | 형식 지시가 행동 표기법만 알려 주고 빈도는 말하지 않음 | 행동은 차례당 최대 1줄, 말만으로 충분하면 쓰지 않음. 검사 `action_heavy`(재생성) |
| 평균 약 77자(최대 135자), 사람은 약 25자 | 길이 기준 없음, 상한 150자 | 사람의 최근 줄 길이로 목표 글자 수를 정해 프롬프트에 준다. 상한도 목표에 맞춰 줄인다 |
| 등대 신호·서쪽 수로 5줄, 소품 나침반 6줄 | 연출 메모가 "~로 전환할 계획"을 다음 차례로 넘겨 밀어붙임 | 메모는 "참고만, 상대가 다른 데로 가면 버린다". 출력 메모는 계획이 아니라 관찰·속마음. 최근 차례 소재·소품 반복 금지 |
| 지식을 억지로 끼워 넣음 | "아는 것"을 쓰라는 신호로 읽음 | 상대가 묻거나 상황이 필요할 때만 꺼낸다 |
| 말투 설정의 비유 습관이 거의 안 나옴 | 말투가 인물 정보 목록 속 한 줄 | 형식보다 말투 설정을 우선한다고 명시 |

1. 목표 글자 수: 최근 사람 대사(나레이션 제외, 최대 6줄)의 중앙값 × 1.5를 20~80자로 자른다. 사람 대사가 없으면 40자. 형식 검사 상한은 목표 × 2.5를 60~150자로 자른다
2. `action_heavy`: 괄호로 시작하는 줄이 2줄 이상이고 절반을 넘으면 재생성. 한 줄짜리 차례는 대상 아님
3. 버전 선택 `NPC_TURN_PROMPT`(기본 `turn-v2`, `turn-v1` 가능). 생성 기록 `prompt_version`에 남는다
4. 비교 도구 `npm run turn:compare -- <NPC 방 ID> [인물 slug] [줄 수]`: 같은 방·같은 줄 수로 v1·v2를 만들어 출력만 한다. 앱에 올리지 않고 저장하지도 않는다(동기화는 한다)

**비교 결과 (2026-12-16, 진짜 테스트방, 백소린, haiku·effort low)**: 같은 장면(구토 직후)으로 4회

| | turn-v1 | turn-v2 (최종 문구) |
|---|---|---|
| 행동 머리말 | 5줄 중 5줄 | 5줄 중 0줄 |
| 한 줄 길이 | 65~93자 | 35~40자 (목표 20자, 상한 60자) |
| 말투 비유 | "공구가 흔들리면 손이 먼저 떨리는 것처럼" 1회 | "작업대 붙잡고 있으면" 등 자연스럽게 |
| 메모 | "다음 흐름은 ~ 응답을 받는 것" (계획) | 속마음만 ("체면이 상했지만 걱정 끼치기 싫어") |

- 첫 v2 문구는 "계획은 쓰지 않는다"를 메모를 비우라는 뜻으로 읽어 메모가 매번 비었다. "scene_note는 비우지 않는다"를 따로 적어 고쳤다
- 행동을 "많아야 한 줄"로만 두면 첫 줄에 늘 하나씩 붙었다. "대부분의 차례는 말만으로 충분하다"를 더해 사라졌다
- 남은 것: "정박 줄" 같은 장면 소재는 상대가 화제를 안 바꾸면 계속 나온다(이번 장면에선 자연스러운 범위). "......하, 미안."처럼 첫머리가 비슷해지는지 실제 대화에서 더 본다

### D-028 ①-b 자동 차례 — 설계 (2026-12-16, 사용자: "바로 설계 들어가자", 대답 시점: "부르면 빨리, 아니면 천천히")

구분: **기존 개선** (D-021 결정 1·2 "차례 판단"을 구현한다. ①-a의 차례 준비·올리기(`src/turn/`)를 그대로 쓰고 "언제 부를지"만 더한다). 역극 앱 코드·스키마는 바꾸지 않는다.

#### 1. 근거

- 앱 기록(채팅·나레이션 약 1만2천 개, 시간 간격만 집계, 2026-12-16): 같은 사람의 연속 메시지 간격 중앙값 16초 / 75% 30초 / 90% 48초, 8초를 넘는 비율 70%. 다른 사람이 받아치는 간격 중앙값 31초
- 앱의 입력 중 상태는 키를 누르는 동안만 켜지고 마지막 입력 5초 뒤 꺼진다(`Room.jsx` `handleTyping`). **손을 멈추고 고민하는 시간은 신호가 없다**
- 방의 `show_typing_indicator`가 꺼져 있으면 앱이 입력 상태를 아예 저장하지 않는다(`Room.jsx:852`). 그런 방은 조용한 시간만으로 판단한다
- 생성은 2~3초(haiku, effort low), 올리기 전 입력 중 표시 2~5초(D-024)

#### 2. 차례를 부르는 조건 (모두 만족)

1. 그 방의 자동 차례가 켜져 있다
2. 마지막 NPC 차례 뒤에 **사람의 새 메시지**(채팅·나레이션, 봇이 아닌 멤버)가 있다. NPC끼리는 자동으로 주고받지 않는다(무한 대화 방지, 자율 행동은 D-004 3단계)
3. 지금 **아무 사람도 입력 중이 아니다**
4. 마지막 사람 메시지 뒤 **조용한 시간**이 기준을 넘었다
   - **부름**: 마지막 사람 메시지(연속으로 보낸 묶음 전체)에 배치된 NPC 이름·다른 이름이 있거나, 마지막 메시지가 물음표로 끝나면 **8초**
   - **그 밖**: **20초**
   - 입력 중 표시가 꺼진 방: 각각 15초 / 30초 (입력 신호가 없으므로 길게)
   - 숫자는 설정 값(`NPC_AUTO_QUIET_CALLED_MS` 등)으로 두고 3번 기록으로 조정한다(D-022 순환)
5. 과다 호출 제한(①-a `TurnRunner`의 3초 간격·분당 20줄)에 걸리지 않는다. 추가로 방마다 시간당 자동 차례 60회 상한

#### 3. 기록해서 숫자 조정

- 자동 방에서 사람 메시지 뒤 "조용해진 시각 → 같은 사람이 다시 입력을 시작한 시각"을 잰다. 이 값이 기준보다 짧은 비율이 "끼어들 뻔한 비율"이다
- 일주일 모아 관리자 화면에 보여 주고(중앙값·75%·90%) 기준을 다시 정한다
- 기록은 이 PC의 파일(`npc/data/auto-timing.jsonl`, `data/`는 이미 저장소 제외)에 시간 값만 남긴다. 대사 내용은 넣지 않는다

#### 4. 준비 중·올리는 중 규칙 (D-021 결정 2 그대로)

- 준비(생성) 중 새 사람 메시지가 오면 준비한 답을 버리고 조건을 처음부터 다시 본다
- 준비가 끝났는데 사람이 입력 중이면 올리지 않고 기다린다. 기다리는 사이 새 메시지가 오면 버린다. 30초 넘게 입력이 이어지면 버린다
- 올리는 도중 사람이 입력을 시작하면 남은 줄을 멈춘다(①-a `postLines`). 멈춘 줄은 다시 올리지 않는다

#### 5. 누가 말하나

- 한 차례에 NPC 한 명(D-024 1)
- 순서: ① 마지막 사람 메시지 묶음에서 이름이 불린 NPC(여럿이면 마지막에 불린 쪽) ② 그 사람과 가장 최근에 말을 주고받은 NPC ③ 가장 오래 말하지 않은 NPC(①-a 기본)

#### 6. 켜고 끄기

- 관리자 페이지 대화방 화면의 "자동 차례" 스위치. **기본 꺼짐**
- 켤 때 지금까지의 메시지는 답하지 않는다(켠 뒤 들어온 사람 메시지부터)
- 관리자 서버를 다시 켜면 모두 꺼진 상태로 시작한다(저장하지 않음 → 마이그레이션 없음, 실수로 켜진 채 남지 않음)
- 전체 멈춤 버튼: 모든 방의 자동 차례와 진행 중인 차례를 멈춘다
- 수동 "차례 생성" 버튼은 그대로 쓴다(바로 부르기, D-021 결정 1의 "차례 넘기기")

#### 7. 구현

- 감시는 폴링으로 한다: 자동이 켜진 방마다 1.5초마다 새 메시지(`listMessagesAfter`)와 입력 중(`othersTyping`)을 읽는다. 기준이 8초 이상이라 1.5초 지연은 문제없고, Realtime 재연결 처리가 필요 없다. 방이 늘어 부담이 되면 Realtime으로 바꾼다(D-026 7의 "Realtime은 ①-b"를 이 근거로 미룸)
- 새 모듈 `src/auto/`: 방별 상태 기계(대기 → 조용함 대기 → 준비 → 올림 대기 → 올림), 가짜 시계·가짜 앱으로 시험
- `prepareTurn`에 화자 지정을 넘기고, "준비 뒤 새 메시지 확인"을 위해 준비 시점의 마지막 앱 순번을 돌려준다
- 관리자 API: `POST /api/rooms/:id/auto` (`{ "on": true }`), `POST /api/auto/stop-all`, 방 진행 상태에 자동 상태(무엇을 기다리는지, 남은 초) 추가
- 화면: 진행 칸에 스위치와 "사람 입력 대기 / 조용해지길 기다림 12초 남음 / 준비 중 / 올리는 중" 표시, 기록 통계

#### 8. 범위 밖

- 역극 앱 안의 차례 넘기기 버튼, NPC끼리 자동 대화, 앱 방 자동 발견(봇 입장은 지금처럼 초대 코드), 서버 이전

#### 9. 실제 시험 결과 (2026-12-17)

- 시험 방에서 켜 봤다. 사용자: "8초 20초 너무 길긴 하다. 역시 대사하라고 지시하는 게 낫네"
- 기준을 줄이면 사람이 다음 줄을 쓰는 중에 끼어든다(같은 사람 연속 간격 중앙값 16초). 기다림과 끼어듦을 동시에 없앨 수 없어서, 사람이 있는 방은 **직접 지시(지정 화자 차례)를 기본**으로 한다 → D-029
- 자동 차례는 기본 꺼짐 그대로 병합해 둔다. 사람이 없는 방·NPC끼리 대화(D-004 3단계)에서 다시 검토한다

### D-029 앱 안 NPC 메뉴 — 초안 (2026-12-17, 설계 전 결정만 기록)

> **2026-12-28 변경**: "누르면 바로 발화", 꾹 눌러 지시, A2 레일은 D-032로 바뀌었다. 소유주와 요청을 앱 DB에 두는 결정은 유지한다.

구분: **신규** (앱에는 NPC를 다루는 화면이 없다. D-028 8의 "역극 앱 안의 차례 넘기기 버튼"을 다룬다). 앱 코드(`Room.jsx`)를 바꾸므로 운영 배포에 영향이 있다. D-028을 마친 뒤 설계한다.

#### 사용자 결정

- **소유권**: NPC 한 인물에 소유주 한 명만 둔다. 메뉴에서 누를 수 있는 것은 내 NPC뿐이다
- **조작**: 누르면 그 NPC가 바로 발화(지정 화자로 차례 생성), 꾹 누르면 지시문 입력 창
- **모양**: 시안 A2 "떠 있는 알약" — 헤더 아래 왼쪽에 뜨는 세로 레일. 경계선 없음, 작은 원형 프로필(약 34px), 위가 짙고 아래로 옅어지는 반투명 그라데이션 배경. 닫힘 상태는 왼쪽 가장자리의 가는 손잡이 막대(탭하거나 오른쪽으로 끌어 열기). 말하는 NPC는 원 바깥 빛 고리
- 시안 캔버스: https://claude.ai/artifact/19aRo4FqShxGrXEr3oLHdi (A2 · A2 꾹 눌러 지시 · 닫힘 손잡이)

#### 결정 (2026-12-18)

- **NPC 서버는 사용자 PC의 관리자 서버**(`npm run admin`, 127.0.0.1)다. 앱·친구 기기는 직접 부를 수 없으므로 앱 → 서버 신호는 Supabase를 거친다
- **소유주와 발화·지시 요청을 모두 앱 DB(IDEA)에 둔다** (사용자: "둘다 앱 db에 둬"). Broadcast 대신 요청 테이블을 쓰면 RLS(`auth.uid()`)가 보낸 사람을 보증하므로 "소유주만 자기 NPC에 요청" 을 DB에서 막을 수 있다. PC가 꺼져 있을 때 들어온 요청은 대기한다(처리·만료 규칙은 설계 때 정함)
- 앱 스키마가 바뀐다(D-026의 "앱 마이그레이션 없음"과 다름). 기존 마이그레이션은 고치지 않고 새 파일을 추가하며, 운영 적용은 `docs/GOAL_A_RUNBOOK.md` 절차와 사용자 승인을 거친다
- 서버가 켜져 있는지는 Realtime Presence로 알린다(요청 전달만 테이블로 바꿈)

#### 미정 (설계 때 정한다)

- 요청 테이블 모양, 대기 요청의 만료 시간, 서버가 꺼져 있을 때 메뉴 표시(숨김 vs "꺼짐" 표시 + 대기 허용)
- 소유주 지정 방법(누가 어디서 정하나: 관리자 페이지 vs 앱)
- 다른 사람의 NPC를 흐리게 보여 줄지 숨길지
- 지시 창의 "지시하고 말하기" 버튼(Claude가 덧붙임) 유지 여부
- 왼쪽 가장자리 스와이프가 iOS Safari 뒤로 가기 제스처와 겹치는 문제(손잡이 탭으로 여는 것을 기본으로)

#### 세부 설계 — 제안 (2026-12-18, 위 미정에 추천값을 넣음. 확정 전)

앱 스키마 확인: `characters.user_id`가 소유자(NPC 캐릭터는 봇 소유), `room_characters(room_id, user_id, character_id)`는 RLS상 본인 행만 읽힌다(`202607280001`). 그래서 앱 사람은 봇의 방 캐릭터 목록을 직접 못 읽는다 → 메뉴에 필요한 정보는 아래 RPC로 준다.

**1. 앱 테이블 (새 앱 마이그레이션 하나, RUNBOOK 절차)**

| 표 | 칸 |
|---|---|
| `npc_character_owners` | `character_id` PK FK `characters`(cascade), `owner_user_id` FK `auth.users`(cascade), `updated_at` |
| `npc_requests` | `id` uuid PK, `room_id` FK `rooms`(cascade), `character_id` FK `characters`(cascade), `requester_id` FK `auth.users`, `kind` (`speak` \| `direct` \| `direct_speak`), `content text null`(지시, 500자 이하), `status` (`pending` \| `taken` \| `done` \| `failed` \| `expired` \| `canceled`), `error text null`, `created_at`, `taken_at`, `finished_at`. 색인 `(status, created_at)` |

RLS: 두 표 모두 직접 쓰기 금지(insert/update/delete 정책 없음). 읽기는
- owners: `owner_user_id = auth.uid()` 또는 그 캐릭터의 `characters.user_id = auth.uid()`(봇)
- requests: `requester_id = auth.uid()` 또는 캐릭터 소유자(봇)

쓰기는 보안 정의자 RPC만 (기존 `send_room_message` 방식):

| RPC | 누가 | 하는 일 |
|---|---|---|
| `set_npc_owner(character_id, owner_user_id null)` | 캐릭터 소유자(봇) | 소유주 지정·해제. 소유주가 그 캐릭터가 있는 방의 멤버인지는 보지 않는다(방이 여럿일 수 있음) |
| `list_my_room_npcs(room_id)` | 방 멤버 | 이 방 `room_characters`에 있고 내가 소유주인 캐릭터의 id·이름·색·이미지 |
| `request_npc_turn(room_id, character_id, kind, content)` | 방 멤버 | 확인: 내가 방 멤버, 내가 소유주, 캐릭터가 이 방 목록에 있음, kind·content 길이. 같은 사람·같은 방에 `pending`/`taken` 요청이 있으면 거부(연타 방지). 요청 id 반환 |
| `cancel_npc_request(id)` | 요청자 | `pending`일 때만 `canceled` |
| `claim_npc_requests()` | 봇 | 봇 소유 캐릭터의 `pending` 중 만료 안 된 것을 `taken`으로 바꾸며 반환(`for update skip locked`). 만료된 것은 `expired`로 |
| `finish_npc_request(id, status, error)` | 봇 | `taken` → `done`/`failed` |

만료: `speak`·`direct_speak`는 **2분**(역극 흐름에서 늦은 발화는 어색함), `direct`(말 없이 지시만)는 **24시간**. 서버가 꺼져 있어도 요청은 남고, 켜지면 만료 안 된 것만 처리한다.

**2. NPC 서버 처리** (`src/app-bridge/` 확장, 새 모듈 `src/requests/`)

- 2초마다 `claim_npc_requests()` 폴링(D-028 7과 같은 이유로 Realtime 대신). 앱 방 → NPC 방은 `npc.rooms.app_room_id`, 캐릭터 → 인물은 `npc.app_characters`
- `speak`: 지정 화자로 차례 생성(`TurnRunner`, 기존 과다 호출 제한 그대로). 올리기·입력 중 표시는 D-024 그대로
- `direct`: `npc.directives`에 넣는다(작성자 = 요청자 앱 닉네임). 말하지 않음
- `direct_speak`: 지시 넣고 바로 차례 생성
- 결과를 `finish_npc_request`로 남긴다. 실패 사유는 짧게(`busy`, `not_connected`, `generation_failed`)
- 소유주 지정은 관리자 페이지 인물 화면의 "소유주"(D-030 시안에 있음): 연결된 방 멤버 목록에서 고르면 그 인물의 앱 캐릭터에 `set_npc_owner`. 인물별이라 별도 인물(D-025 7)은 소유주도 따로

**3. 서버 켜짐 표시**

- 봇이 앱 Realtime 채널 `npc-server`에 Presence로 참여(`{ bot: true }`). 앱은 같은 채널을 구독해 봇 사용자 id가 보이면 "켜짐"
- 꺼짐일 때 메뉴: 프로필은 흐리게 보여 주고 상단에 "NPC 서버 꺼짐". 누르면 "지시만 남기기"(direct)만 가능, 발화는 막는다(2분 안에 켜질 가능성이 낮으므로)
- Presence는 아무 로그인 사용자나 흉내 낼 수 있지만 표시용일 뿐이고 요청 권한은 RPC가 지킨다

**4. 앱 화면** (`Room.jsx`는 최소만)

- 새 파일 `src/features/npc/`: `useNpcMenu(roomId)`(RPC·Presence·내 요청 상태), `NpcRail.jsx`(시안 A2), `NpcDirectSheet.jsx`(꾹 눌러 지시: 입력 + "지시만" / "지시하고 말하기")
- `Room.jsx`는 레일을 한 곳에 끼우기만 한다. 내 NPC가 없는 방에서는 레일을 그리지 않는다(다른 사람 NPC는 보여 주지 않음 → 미정 "흐리게 vs 숨김"은 **숨김**)
- 요청 뒤 상태: 프로필 원에 "대기 중" 고리 → NPC 입력 중 표시가 오면 기존 화면이 보여 줌 → `done`/`failed`는 짧은 토스트(실패만)
- 열기: 손잡이 **탭**이 기본. 끌어 열기는 가장자리 16px 밖에서 시작할 때만(iOS 뒤로 가기와 겹침 회피)
- `docs/FEATURE_MAP.md`에 NPC 메뉴 추가

**5. 구현 분할 — 제안**

| ID | 범위 | 검증 |
|---|---|---|
| D-029-A | 앱 마이그레이션(위 1) 파일만. 운영 적용은 사용자 승인 후 RUNBOOK | SQL Claude 리뷰. `test:rls`는 실제 DB가 필요해 실행 안 함 |
| D-029-B | NPC 서버: 요청 폴링·처리, Presence, 소유주 지정 API·화면 | 가짜 앱 클라이언트 테스트, npc 검증 명령 |
| D-029-C | 앱: `src/features/npc/` + `Room.jsx` 연결 | `npm run check`, 로직 테스트(요청 상태·만료 표시) |

순서: D-030(관리자 화면 개편, 소유주 칸이 들어갈 자리) 뒤에 A → B·C. 앱 배포(C 병합)는 A가 운영 DB에 적용된 뒤에만(그 전에 배포하면 RPC가 없어 메뉴가 실패). C는 RPC가 없으면 레일을 그리지 않게 해 순서 실수에도 앱이 깨지지 않게 한다.

### D-030 관리자 페이지 디자인 개편 — 초안 (2026-12-18, 시안 단계)

구분: **기존 개선** (관리자 페이지 `web/`). D-029보다 먼저 한다(D-029의 소유주 지정 화면을 새 디자인에 넣기 위해).

- 시안 캔버스: https://claude.ai/artifact/DsdeH1w5So4dVj8YEPhJuu
- **사용자 결정**: 시안 B "대화 중심"(어두운 메신저형, 가운데 대화 + 아래 입력 + 오른쪽 서랍 탭)을 고른다. **휴대폰에서도 쓴다** — 모바일은 서랍을 아래 시트로(시안 "B 모바일")
- 휴대폰에서 쓰려면 관리자 서버가 `127.0.0.1` 밖에서 열려야 한다. 지금 관리자 페이지에는 로그인이 없고 서버에 봇 계정·Claude API 키가 있으므로 **접근 보호(비밀번호·토큰 등)를 먼저 설계**해야 한다(D-016의 127.0.0.1·Host 검사 결정을 바꾸는 일)
- 나머지 화면 B 스타일 시안 완료(2026-12-18): 인물·관계도·세계관·지식 항목(새 메뉴 "지식", D-025 7). 미정이던 시안 범위는 닫는다

#### 접근 보호 — 제안 (2026-12-18, 사용자가 "합리적이라고 생각하는 작업을 쭉 진행"으로 맡김. 확정 전)

추천: **같은 Wi-Fi(사설망)에서만 열고, 첫 접속 때 한 번 짝짓기(긴 토큰) → 쿠키**. 외부 터널은 범위 밖.

- 이유: 휴대폰 사용 장면은 집에서 PC를 켜 둔 채 역극할 때다. 외부 공개(터널)는 서버에 봇 계정·Claude API 키가 있어 위험이 크고, 밖에서의 조작은 D-029 앱 메뉴가 맡는다
- 기본은 지금처럼 127.0.0.1. 설정 `NPC_ADMIN_LAN=1`일 때만 사설 주소(10/8, 172.16/12, 192.168/16)에도 연다. 그 밖의 원격 주소는 연결 즉시 끊는다
- **짝짓기**: LAN 모드로 켜면 PC 콘솔에 짝짓기 주소(`http://<사설IP>:5174/#/pair?code=...`)와 QR을 찍는다. 코드는 켤 때마다 새로 만들고 5분·1회용. 휴대폰이 열면 서버가 기기 토큰(32바이트 무작위)을 발급해 `HttpOnly; SameSite=Strict` 쿠키로 준다. 토큰 해시는 이 PC 파일(`npc/data/admin-devices.json`)에 기기 이름과 함께 저장
- 127.0.0.1에서 온 요청은 지금처럼 토큰 없이 허용(PC 자신)
- LAN 요청은 모든 `/api/*`와 화면에 쿠키 필요. 없거나 틀리면 401과 "PC 콘솔의 짝짓기 주소로 여세요" 안내 화면
- 기존 방어 유지: POST는 JSON만, `Origin` 같은 주소, 64KB. Host 검사는 허용 목록을 `localhost`·`127.0.0.1`·현재 사설 IP로 넓힌다(DNS 리바인딩 방지는 유지)
- 관리자 화면 "설정 → 기기": 짝지은 기기 목록·해제. PC에서만 보인다
- 평문 HTTP: 같은 Wi-Fi 안에서 엿볼 수 있는 위험은 2인 취미 운영에서 받아들인다(공용 Wi-Fi에서는 LAN 모드를 켜지 않는다고 화면에 적음). 필요해지면 자체 서명 인증서를 검토

#### 화면 개편 구현 분할 — 제안 (Codex 위임 단위)

| ID | 범위 | 검증 |
|---|---|---|
| D-030-A | 디자인 토큰을 B 팔레트로(`web/src/theme.ts`·`styles.css`), 공용 머리글·메뉴(지식 포함)·버튼·입력 컴포넌트. 라이트/다크 옵션(D-016)은 B 기본을 다크로 하고 라이트는 같은 구조의 밝은 토큰 | `npm run build`, 테마 테스트 |
| D-030-B | 대화방 화면을 B 구조로: 가운데 대화 + 아래 입력, 오른쪽 서랍 탭(지시/상태값/자동/설정). 768px 아래에서는 서랍이 아래 시트 | 빌드, 휴대폰 폭 수동 확인 |
| D-030-C | 인물·관계도·세계관 화면 B 스타일. 그룹 칩은 D-031 뒤에 여러 개로(그 전에는 하나) | 빌드 |
| D-030-D | 지식 화면(신규): 목록·거르기·편집·새 항목·삭제, 파일 가져오기(기존 CLI 가져오기 로직 재사용). 관리자 API `/api/knowledge` CRUD 추가. "아는 인물" 미리보기는 기존 공개 범위 계산(D-007) 함수가 있으면 쓰고, 없으면 뺀다 | API 테스트, 빌드 |
| D-030-E | 접근 보호(위) | 서버 테스트(사설/공인 주소, 쿠키 유무, 짝짓기 1회용·만료) |

순서: A → B·C·D(병렬 가능) → E. E는 사용자가 접근 보호 제안을 확정한 뒤.

### D-031 인물·지식의 여러 세계관 그룹 — 제안 (2026-12-18, D-025 7의 데이터 설계)

구분: **기존 개선** (D-026 3의 `world_id` 한 칸을 연결 표로 바꾼다).

`npc` 마이그레이션 하나(`npc/supabase/migrations/2026121801xxxx_npc_multi_world.sql`, IDEA WIKI). 적용 전 사용자 확인.

| 변경 | 내용 |
|---|---|
| `npc.persona_worlds` 신규 | `persona_id` FK(cascade), `world_id` FK(cascade), PK 둘 다. `created_at` |
| `npc.knowledge_worlds` 신규 | `knowledge_item_id` FK(cascade), `world_id` FK(cascade), PK 둘 다. `created_at` |
| 옮기기 | 기존 `personas.world_id`·`knowledge_items.world_id`가 null이 아닌 행을 연결 표로 복사 |
| 옛 칸 | 같은 마이그레이션에서 지우지 않는다. 코드가 연결 표로 바뀐 것을 확인한 뒤 다음 마이그레이션에서 지운다(되돌리기 쉽게) |
| `rooms.world_id` | 그대로 하나(방은 한 그룹) |

코드:
- 저장소 `setPersonaWorld`·`setKnowledgeWorld` → `setPersonaWorlds(id, worldIds[])`·`setKnowledgeWorlds(id, worldIds[])`(전체 교체). 타입의 `world_id` → `world_ids: string[]`
- 차례 생성(`src/turn/service.ts`): 방 그룹의 지식 = `world_ids`에 방 `world_id`가 든 항목. 그룹 없는 방은 지금처럼 그룹 없는 항목만
- 관리자 API: `PUT /api/personas/:slug/worlds`, `PUT /api/knowledge/:id/worlds` (`{ "world_ids": [...] }`). 옛 엔드포인트는 같은 PR에서 지운다(관리자 화면만 씀)
- 검증: 메모리 저장소 테스트, 차례 지식 거르기 테스트. SQL은 Claude 리뷰

순서: D-031 → D-030-C(그룹 칩 여러 개).

### D-032 대사 후보 고르기 — 확정 (2026-12-28, 관리자 시험판 구현. 앱 화면은 시험 뒤)

구분: **신규**. 기존 차례 생성(D-026·D-027)과 올리기(D-024)를 다시 쓴다.

#### 1. 배경과 결정

- 자동 차례(D-028)는 기다리면 늦고 줄이면 끼어든다. 사용자: "사실 어떻게 해도 타이밍은 자연스레 맞출 수가 없는 것 같아"
- 그래서 타이밍은 사람이 정한다. 사용자: "한 두세개 정도의 대사를 만들어주고, 내가 캐릭터별 대사 리스트를 연 다음, 마음에 드는게 있으면 눌러서 올리는거지!"
- **D-029의 "누르면 바로 발화"를 "후보를 열어 고르면 발화"로 바꾼다.** 자동 차례는 꺼 둔 채 남긴다
- 순서: 관리자 페이지 시험판 → 쓸 만한 후보가 나오는지 확인 → 앱 화면

#### 2. 후보

- 한 번에 3개(`NPC_CANDIDATE_COUNT`, 2~5). 써 보기 전의 추정이라 기록(5)을 보고 바꾼다
- 한 번의 호출로 함께 만들고 태도를 서로 다르게 한다(예: 받아주기·밀어내기·화제 돌리기). 프롬프트 `pick-v1` = turn-v2의 인물·말투 규칙 + 후보 형식
- 후보 하나는 한 차례 전체(1~4줄 묶음). 줄 수는 후보마다 D-024 분포로 뽑고, 모두 같으면 하나를 바꾼다
- 형식 검사에서 줄이 빠질 후보는 묶음이 어긋나므로 통째로 버린다. 남은 후보가 둘보다 적을 때만 한 번 더 부른다
- 다시 만들면 이전 후보를 되풀이하지 않게 알려 주고, 이전 묶음도 계속 고를 수 있다(인물마다 5묶음)
- "이번 후보에만 줄 지시"는 저장하지 않는다. 이어지는 연출 지시(D-026)와 다르다
- 인물을 열 때 만든다. 미리 만들어 두기는 안 쓰는 후보에도 비용이 들어 보류

#### 3. 올리기

- 누르면 1.5초 동안 취소할 수 있고, 그 뒤 묶음을 한 줄씩 올린다. 첫 줄은 바로, 다음 줄부터 입력 중 표시와 간격(D-024)
- 상대가 입력을 시작해도 끝까지 올린다(D-021 결정 2의 예외, 사람이 고른 대사이기 때문). `멈춤`으로 남은 줄을 취소한다
- 고쳐서 올릴 수 있다. 줄을 바꾸면 말풍선이 나뉜다(최대 6줄, 줄마다 500자)
- 한 묶음에서 하나만 올린다. 한 줄도 못 올렸으면 다시 고를 수 있고, 일부라도 올라갔으면 새로 만들어야 한다(중복 방지)
- 분당 줄 수 상한은 그대로 두되 묶음을 자르지 않고 거절한다. 차례 사이 최소 간격은 보지 않는다

#### 4. 낡은 후보

- 만든 뒤 앱 방에 새 메시지가 있으면 흐리게 하고 다시 만들기를 권한다. 막지는 않는다

#### 5. 고른 기록

- `npc/data/candidate-picks.jsonl`(저장소 제외, PC마다 따로): 후보 전체, 고른 번호, 고친 줄, 지시, 낡음 여부, 건너뜀. 사람의 대화는 넣지 않는다
- D-022 개선 순환의 평가 자료로 쓴다. 관리자 화면에는 묶음·고름·고침 횟수만 보인다
- 후보는 서버 메모리에만 있어 다시 켜면 사라진다. DB 변경 없음

#### 6. 구현

- `src/turn/service.ts` `prepareCandidates`, `src/turn/candidates.ts` `CandidateDesk`, `TurnRunner.post`, `postLines`의 `picked`
- API: `GET·POST /api/rooms/:id/candidates`, `POST /api/rooms/:id/candidates/pick`, `GET /api/candidates/stats`
- 화면: `web/src/candidates.tsx` (대화방 화면 맨 위 "대사 후보")

#### 7. 앱 화면 — 방향 결정 (2026-12-28), 구현 전

- 시안: https://claude.ai/artifact/LVsjvveQX5j4qaPcrcRTKK
- 프로필 레일(A2)과 아래 메뉴를 나누지 않고 **왼쪽에서 당겨 여는 패널 하나**로 합친다. 사용자: "사이드에서 당겨 열 수 있게 하자"
- 평소에는 손잡이만 보인다. 당기거나 눌러서 열고, 밀거나 ✕로 닫는다. 후보를 고르면 저절로 닫힌다
- 패널은 헤더 바로 아래에 붙여 최근 대사를 가리지 않는다. 위에서 NPC를 바꾸고 마지막에 본 NPC를 먼저 보인다
- 키보드가 있으면 내리지 않고 후보만 짧게 줄인다(여러 줄은 ` / `로 이음). 쓰던 메시지는 남긴다
- 지시는 패널 안 입력 칸으로 준다(꾹 누르기 없음)
- 확인할 것: 아이폰의 왼쪽 가장자리 뒤로 가기와 겹치는지. 겹치면 손잡이를 안쪽으로 옮긴다
- 앱 → 서버 신호는 D-029의 앱 DB 요청 방식을 바탕으로 하되, 후보를 주고받는 표와 권한은 앱 단계에서 다시 설계한다

#### 8. 실제 Claude 시험과 모델 결정 (2026-12-28)

- **대사 후보 모델은 Sonnet 5.6** (사용자 결정: "그래 소넷 5.6으로 바꾸고 병합해줘"). 인물 비중(`tier`)과 상관없이 쓴다. 설정 `NPC_MODEL_PICK`으로 바꾼다(예: `claude-haiku-5-5`). 자동 차례의 모델(엑스트라 Haiku 5.5, 주요 Sonnet 5.5)은 그대로
- 시험 도구: `npm run candidates:try -- <방 ID> <slug> [--sets N] [--drop N] [--note 지시]`. 올리지 않고 출력만 한다. `--drop`은 최근 줄을 빼고 그 앞 순간에서 만든다. 인자 없이 부르면 방 목록
- 비교: 시험 방 백소린의 세 순간, effort low, 모델마다 6묶음. 5명 14상황 예시는 Sonnet만 돌렸다

| | Haiku 5.5 | Sonnet 5.6 |
|---|---|---|
| 연기 | 무난함, 같은 화제로 돌아감, 가끔 자기 질문에 자기가 답함 | 성격·말투가 살아 있고 태도가 뚜렷이 갈림 |
| 묶음당 시간 | 4.1~9.6초 | 6.3~9.6초 |
| 묶음당 비용 | 약 $0.0009 | 약 $0.016 (하루 30묶음이면 월 약 $14) |

- 시험에서 찾아 고친 것(`pick-v2`):
  - 마지막 말이 자기 말이면 상대가 답한 것처럼 썼다 → 이어 말하라고 따로 지시. Haiku에서는 가끔 남는다
  - 1줄로 정한 후보도 2줄로 썼다 → 출력 예시에 후보마다 줄 칸을 그려 준다
  - 다시 만들어도 같은 후보가 나왔다 → 이미 보여 준 줄이 든 후보는 버린다(후보가 2개만 남을 수 있음)
  - Sonnet이 비유를 거의 모든 후보에 썼다 → 눈에 띄는 말버릇은 후보 전체에서 한 번만
- `NPC_TURN_EFFORT=none`은 이제 Haiku에서 생각을 실제로 끈다(`thinking: disabled`). Sonnet 5.5·5.6은 끌 수 없어 low로 보낸다
- 아직 모르는 것: 대화가 길어질 때 말버릇이 되풀이되는지, 실제로 얼마나 고르고 고치는지(5의 기록으로 확인)

## 요구사항 (2026-11-30 사용자 정리)

사용자가 직접 정리한 요구사항이다.

| ID | 요구사항 | 구분 | 상태 |
|---|---|---|---|
| R-001 | 시뮬레이션에서 NPC를 불러올 때 2명 이상을 불러와 함께 대화할 수 있다. 사용자도 대화에 낄 수 있다 | 신규 | 확정 |
| R-002 | 관리자(사용자)가 GUI로 세계에 이벤트(뉴스, 유행, 사건·사고, 소문, 질병 등)를 일으킬 수 있다. 이벤트에는 기간·종료가 있다 | 신규 | 확정 |
| R-003 | NPC의 성격, 설정, 지역, 소속 등을 설정할 수 있다 | 기존 개선 (D-004의 인물 설정에 지역·소속 추가) | 확정 |
| R-004 | NPC가 모든 이벤트에 영향을 받지는 않는다 | 신규 | 확정 |
| R-005 | NPC 상호작용 기록에 좋음/나쁨 평가와 사유를 남길 수 있다 | 신규 | 확정 |
| R-006 | 이데아 위키 내용을 세계 지식으로 쓴다. 단, 모든 일반인이 위키 내용을 다 아는 것은 아니다 | 기존 개선 (D-004는 위키를 인물 설정 출처로만 검토) | **보류** — 위키 연계는 당장 하지 않음 |
| R-007 | GUI에서 캐릭터 목록, 캐릭터 사이 관계, 캐릭터별 프로필 페이지를 볼 수 있다 | 기존 개선 (인물 설정·`relationships`는 D-014에 있음. GUI 표시는 신규) | 확정 (2026-11-30) |
| R-008 | GUI에서 NPC들의 대화를 실시간으로 지켜볼 수 있다 | 신규 (지금은 CLI로만 대화를 본다) | 확정 (2026-11-30) |
| R-009 | GUI에서 날씨를 조정할 수 있고, NPC가 날씨에 영향을 받는다 | 신규 (세계 상태 개념이 아직 없다) | 확정 (2026-11-30) |
| R-010 | 세계관을 공유하는 방을 그룹으로 묶는다 (D-025) | 신규 (앱의 방 그룹은 개인 목록 폴더라 다른 개념) | 확정 (2026-12-16) |

R-007~R-009 사용자 원문 (2026-11-30): "최종적으로는 캐릭터 목록, 관계, 프로필 페이지, 대화 지켜보기, 이벤트 발생, 날씨 조정 등을 GUI로 보면서 할 수 있어야 해." 최종 목표이며 구현 순서는 따로 정한다.

### D-007 지식 공개 범위 모델 — 확정

R-004와 R-006은 같은 문제("누가 무엇을 아는가")라서 한 구조로 푼다.

- 이벤트와 세계 지식을 모두 **지식 항목**으로 다룬다. 당장은 이 프로젝트 안에서 관리하고, 위키 연계(R-006)는 보류한다. 나중에 위키를 붙일 때 위키 문서도 같은 지식 항목으로 들여온다
- 지식 항목마다 공개 범위를 둔다: 상식(모두) / 지역 / 소속 / 비공개(특정 인물만)
- NPC는 자기 지역·소속(R-003)에 맞는 항목만 프롬프트에 받는다
- 이벤트는 범위 안의 NPC에게 바로 전달되고, 소문처럼 퍼지는 이벤트는 NPC끼리 대화할 때 범위 밖으로 전파될 수 있다
- 범위 안에 있어도 영향 정도는 NPC 성격·관심사에 따라 달라질 수 있다 (예: 유행에 무관심한 인물)
- 이벤트는 시작·종료 시점을 가진다(R-002). 종료된 이벤트는 현재 상황에서 빠지고, NPC 기억에는 지난 일로 남는다
- 따라서 지역·소속 필드는 D-004 1단계(대화)부터 인물 설정에 넣는다

### D-008 관리자 GUI: 이 프로젝트의 로컬 웹 페이지 — 확정

- R-002(이벤트 발생), R-003(인물 설정 편집), R-005(평가 입력)를 한 관리자 페이지에서 처리한다
- (2026-11-30 추가) R-007(캐릭터 목록·관계·프로필), R-008(대화 지켜보기), R-009(날씨 조정)도 같은 관리자 페이지에 둔다. "등"이라 했으므로 세계를 보고 조작하는 기능은 이 페이지로 모은다
- `../idea`는 다른 사용자도 쓰는 앱이라 관리자 기능을 넣지 않고, 이 프로젝트 안에 로컬 웹 페이지로 둔다
- 기술은 사용자가 익숙한 React + Vite를 후보로 한다

### D-009 다자 대화 — 확정

- R-001을 위해 D-004 1단계 대화를 처음부터 "여러 참여자가 있는 대화방" 구조로 만든다. 참여자는 NPC 여러 명과 사용자(선택)다. 1:1은 NPC 1명 + 사용자인 경우다
- 사용자가 없는 대화방(NPC끼리 대화)도 같은 구조로 처리한다
- 매 턴 다음 화자를 정하는 단계가 필요하다. 8GB 환경에서는 LLM 호출이 순서대로 일어나므로 참여 NPC 수에 따라 응답이 느려진다

### D-010 평가 활용 — 확정

R-005의 평가는 세 가지 용도로 쓴다.

1. **기록**: 상호작용 로그(대화방, 참여자, 발화, 당시 프롬프트·모델 이름)와 평가(좋음/나쁨, 사유)를 함께 저장한다
2. **나쁜 예 프롬프트**: 나쁨 평가와 사유를 해당 NPC(또는 전체)의 "피할 예"로 프롬프트에 넣는다. 프롬프트 길이를 고려해 최근·관련 항목만 고른다
3. **파인튜닝 데이터**: 나중에 학습 데이터로 내보낼 수 있도록, 로그는 처음부터 입력(프롬프트)과 출력(발화)을 구분해 저장한다

- 로그와 평가는 개인 데이터라 저장소에 넣지 않는다 (D-006의 기억 데이터와 같은 취급)

## 참고

- 유사 사례의 모델과 개인 PC 적용성: `docs/REFERENCES.md`
