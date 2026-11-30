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

### D-005 언어: Node.js + TypeScript — 확정

- 연동할 두 앱이 JavaScript + Supabase라서 `supabase-js`를 그대로 쓰고, 나중에 코드를 공유하기 쉽다
- Ollama와 OpenAI 호환 API는 HTTP 호출이라, Python 전용 AI 라이브러리가 꼭 필요하지 않다
- 자율 행동은 상태가 복잡해지므로 타입 검사가 있는 TypeScript를 쓴다 (두 앱은 JavaScript)

### D-006 두 PC 작업 환경 — 확정

- git + GitHub 비공개 저장소로 코드를 동기화한다
- 모델 파일, 기억 데이터, `.env`는 저장소에 넣지 않는다. 각 PC에서 `ollama pull <모델>`로 받는다
- 설정 예시는 `.env.example`에 두고, 쓰는 모델 이름은 설정 파일에 고정한다
- Node 버전은 `.nvmrc` 또는 `package.json`의 `engines`로 고정한다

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
