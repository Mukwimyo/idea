# 진행 상황

세션을 새로 시작하면 이 파일과 `docs/DESIGN.md`를 먼저 읽는다. 작업 단위가 끝날 때마다 갱신한다.

## 재설계 진행 중 (2026-12-03) — 여기부터 읽는다

- **방향 전환**: 사용자가 개발 배경을 설명하고(친구와 1:1 역극에 NPC 한두 명 + 자기 캐릭터 대리 + 확실한 설정 + 자아를 찾는 시뮬레이션·이벤트) 처음부터 다시 설계하기로 했다. 결정과 근거는 DESIGN **D-020**
- **모델 결정(D-020)**: 클라우드 API(종량제), 비중별로 엑스트라는 Haiku, 대리·주요 NPC는 Sonnet. Kanana는 오프라인 예비. 8GB 기준(D-002) 폐기. D-018·D-019(Kanana 끌어올리기·LoRA 학습) **중단** — 학습 재시작 안 함
- **CLOVA(HyperCLOVA X SEED 14B)**: NAVER llama.cpp(Vulkan)로 평가까지 했으나 사용자 "클로바는 못 쓰니까 버리고"로 제외(MODEL_EVAL "GGUF + NAVER llama.cpp 평가")
- **실제 역극 분석(D-020)**: 메신저형, 짧은 줄 연달아, 괄호 행동, 침묵 줄, 엑스트라는 "." 캐릭터로 즉석 연기, 방마다 세계선이 다름 → 지금 NPC 출력 형식(한 덩어리, 해설 금지)은 바꿔야 한다
- **사용자 답 대기** (D-020 후속 제안): 시뮬레이션 네 층(정사·방별 경험·성찰·막간극/사건 제안), 만드는 순서(①연동+엑스트라부터), 기억 범위(방별 vs 이데아 공유), 성찰 변화 승인 여부, 차례 방식 실험(엘르=사람, 엑스트라=Sonnet) 진행 여부
- **Supabase 커넥터**: 2026-12-03 역극 앱 조직(IDEA, `tngszaqvvcjdxntrtlvv`)으로 다시 연결해서 지금은 **IDEA WIKI가 안 보인다**. 위키(`npc` 스키마·`public.pages`)를 읽으려면 사용자가 커넥터를 IDEA WIKI 조직으로 바꿔야 한다. 커넥터는 조직 하나만 고를 수 있는 것으로 보인다
- 역극 앱 DB는 연동 프로젝트라 **읽기만** 한다(AGENTS.md). 메시지 내용은 사용자가 허락한 방만 읽는다
- 로컬 시험 자료(저장소 밖 `data/`): `data/idea-fixtures/`(위슬리·나타샤 인물, 지식, 에스타시온 엑스트라 10명)
- 3060 PC 도구(유지): `D:\DevTools\llama.cpp-hcx`(NAVER llama.cpp 빌드), `D:\DevTools\VulkanSDK`, `D:\DevTools\w64devkit`. CLOVA를 버렸으므로 지워도 된다(사용자 판단)

## 현재 (2026-12-02 기준)

- 설계: D-001~D-013 확정, D-014(D-004 1단계 설계) 확정, D-015(D-004 2단계 기억) 확정(2026-11-30), D-016(관리자 GUI 1차) 확정(2026-11-30). 요구사항 R-001~R-005 확정, R-006(위키 연계) 보류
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
- D-002 결정: `exaone3.5:7.8b`. 라이선스 제약은 사용자가 "일단 이대로" 수용(2026-11-30). `.env` 모델 설정 완료(사용자)
- 3060 PC Ollama: `D:\Ollama\app`에 설치, 모델 `D:\Ollama\models`. 설치 직후 앱이 서버를 못 띄워서 `ollama serve`를 직접 실행 중. 재부팅 후 앱이 D 경로로 서버를 띄우는지 확인 필요
- 소스 코드: `src/llm/`, `src/persona/`, `src/knowledge/`, `src/dialogue/`, `src/store/`(메모리·Supabase), `src/memory/`, `src/cli/`, `src/config.ts`. 테스트 187개 통과. `@supabase/supabase-js` 2.106.2 (첫 런타임 의존성). 진입점은 아직 LLM을 쓰지 않음
- PR #16 (D-015-B): 병합됨. 인물별 요약과 진행 저장, 기억 검색, 임베딩 공급자, 대화 프롬프트 v4, 두 저장소와 설정을 추가했다. 임베딩이 없는 후보(종료 이벤트 포함)는 bigram으로 비교한다. 기억 글자 한도는 날짜가 붙은 각 줄과 줄바꿈을 센다. 상대 시각은 경과한 24시간 단위로 표시한다. `MemoryService.flush`는 여러 묶음으로 나눠 남은 발화를 처리한다.
- PR #17 (D-015-C): 기억 관리·대화 CLI와 요약·회상 평가 스크립트를 연결했다. 대화의 `/memory`는 그 방에 참여한 적 있는 NPC를 대상으로 한다. NPC 퇴장 시에는 먼저 퇴장을 기록해 요약할 발화 범위를 확정한다.
- PR #28 (D-016-A): 읽기 전용 관리자 API·로컬 서버(`npm run admin`, 127.0.0.1:5174), `listMessages` `afterId`, `ADMIN_PORT`. 테스트 236개. 실제 Supabase로 응답 확인. 메모: D-016-B의 Vite 프록시는 `changeOrigin: true`여야 Host 검사(403)를 통과한다
- PR #29 (D-016-B): 관리자 페이지(인물 목록·프로필·관계도·대화방 지켜보기)와 시스템·라이트·다크 테마. 테스트 249개. `npm run build` 후 `npm run admin` → http://127.0.0.1:5174

- **D-019 파인튜닝 준비** (2026-12-01): 학습 세계 3개·데이터 생성기(`scripts/finetune-data.ts`)·학습 스크립트(`scripts/finetune/train.py`)·시험 서버(`scripts/hf-serve.py`). 학습 환경 `D:\DevTools\ml\venv`(PyTorch 2.11 cu128, transformers 5.24, peft, bitsandbytes)
- **D-019-D 학습 데이터 판정** (2026-12-02): 12-02에 `--runs 2`로 497개 추가 생성 → 3060 PC `data/finetune/` 5개 파일 875개. 사용자 요청으로 Claude가 사람 확인을 대신해 **491개 사용**, 384개 제외(`<시각>.exclude`, 사유는 `<시각>.exclude-reasons.txt`). 자동 거르기를 통과한 것 중에도 비밀 누설·"하오," 같은 말투 표지 낱말·지시문 섞임·3인칭 해설이 많았다. 결과와 후속 제안은 DESIGN D-019 "학습 데이터 판정 결과". Kanana 원본 가중치도 다시 받음(16GB)

## 다음 작업

1. **D-002 모델**: `exaone3.5:7.8b`로 결정(사용자). 남은 일: 5060 PC에서 확인. 라이선스 제약(연구 목적만, 출력으로 다른 모델 학습 금지 → D-010-3 영향)은 DESIGN D-002
   - (2026-11-30) NPC끼리 대화 품질 문제로 2차 비교를 했다(`docs/MODEL_EVAL.md` "2차 비교"). Claude 잠정 판단: Kanana 1.5 8B가 인물다움이 가장 낫고 Apache 2.0. **교체 여부는 사용자 결정 대기.** 3060 PC에 `cookieshake/kanana-1.5-8b-instruct-2505:Q4_K_M`, `qwen3.5:9b`를 받아 두었다
   - (2026-11-30) D-017 반복 개선 진행 중(브랜치 `claude/prompt-v7`): 프롬프트 v7~v10, 화자 고르기·응답 다듬기 보완, 평가 세계 2개(청솔골·새벽동)와 장면 D~R 추가. 결과는 `docs/MODEL_EVAL.md` "D-017 반복 개선". 남은 알려진 제약: 유도 질문 맞장구(Kanana), 비밀 지키기는 확률적, 긴 NPC 대화에서 장면을 끝내는 판단 없음(D-004 3단계에서)
   - (2026-12-01) 14B 시험(`docs/MODEL_EVAL.md` "14B 모델 시험"): qwen3:14b는 유도 질문에 강하지만 반복·인물다움이 나빠 Kanana보다 낫지 않다(Claude 판단). 5060 흉내 시 초당 약 7.5토큰. HyperCLOVA X SEED Think 14B는 Ollama가 구조를 지원하지 않아 실행 못 함 → **NAVER llama.cpp 설치 여부 사용자 결정 대기**. 3060 PC에 `qwen3:14b`, `hf.co/naver-ellm/HyperCLOVAX-SEED-Think-14B-GGUF` 받아 둠
   - (2026-12-01) D-018 Kanana 끌어올리기(브랜치 `claude/kanana-tuning`): 샘플링 설정(효과 없음, 기본 끔), 양자화(Q4 유지), **사실 짚기**(`DIALOGUE_FACT_CHECK`, 지식·비밀 항목 10/27 → 21/27). 사실 짚기는 기본 켬(2026-12-01 사용자 결정, PR로 반영). 다음 후보: 파인튜닝(LoRA)
   - 3060 PC 재부팅 뒤 Ollama 앱이 띄운 서버는 `D:\Ollama\models`를 못 읽는다(모델 0개). 앱을 끄고 `OLLAMA_MODELS=D:\Ollama\models`로 `ollama serve`를 직접 실행하면 된다. 근본 원인은 미해결
2. **프롬프트 개선**: v3 적용(v3b + 온도 0.5). 남은 문제: 지어내기 약 40%, 일부 상담원 문장. 8B 모델 한계에 가까워, 더 다듬으려면 기억(D-004 2단계)이나 12GB용 큰 모델을 검토한다 (`docs/MODEL_EVAL.md` "프롬프트 v3"
3. **D-015 기억: 마무리** (2026-11-30). D-015-E(PR #23) → 3차 평가 → D-015-F(PR #25, 대화 프롬프트 v6) → 4차 평가(`docs/MODEL_EVAL.md` "4차 결과"). 다음 날 회상만 기준 미달(사람 판정 3/5)이라 알려진 제약으로 적고 종료 기준대로 마무리. 남은 사용자 작업: 5060 PC에서 `ollama pull bge-m3`
4. **관리자 GUI 1차 (D-016)**: 사용자가 "관리자 GUI 먼저" 선택(2026-11-30). 범위는 R-007(인물 목록·프로필·관계도) + R-008(대화 지켜보기, 읽기 전용·폴링) + 라이트/다크 테마. 날씨(R-009)는 자율 행동과 함께 설계. D-016-A·B 구현 완료. 후속 과제: 인물이 수십 명이 되면 관계도(원형 배치)가 엉키므로 지역·소속별 묶기나 한 인물 중심 보기가 필요하다
5. **자율 행동(D-004 3단계)**: 사용자와 더 논의한 뒤 설계한다(2026-11-30 사용자: "그건 나랑 좀 더 고민해보자"). 논의할 질문: 수십 명일 때 인물 사이 상호작용을 어떻게 시작하나. Claude 후보안(미확정): 위치·일과로 만남을 규칙으로 정하고 LLM은 대화가 시작된 뒤에만 부름, 동시 대화 수 상한, 이벤트·날씨가 만남에 영향

## 협업 모델 (2026-11-30 사용자 지시)

- 사용자 원문: "6.2 sol + 5.5 opus로 간다"
- Codex 쪽 모델: GPT-6.2 Sol (2026-11-30 사용자 확인). Claude 쪽: Claude Opus 5.5
- Codex 위임 시 `--model gpt-6.2-sol`로 지정한다 (2026-11-30 D-015-A 위임에서 동작 확인)

## 사용자 확인 대기

- (2026-12-01) **시스템 메모리 부족으로 백그라운드 작업 3개가 강제 종료됨**: CLOVA 14B 원본 다운로드(15GB/약 28GB), Kanana 원본 다운로드(8.8GB/약 16GB), 학습 데이터 3회 생성(76개에서 중단). (2026-12-02) 사용자 "이어서 진행해줘"로 Kanana 다운로드와 데이터 생성은 다시 했다. CLOVA 14B 다운로드도 12-02 12:49에 끝났다(가중치 12/12개, 약 55GB — fp32라 예상 28GB의 두 배. 16GB RAM PC에서 불러올 때 메모리에 주의). 다운로드는 같은 명령으로 이어 받는다: `HF_HOME=D:\DevTools\ml\hf-home D:\DevTools\ml\venv\Scripts\hf.exe download <모델>`
- (2026-12-02) CLOVA 원본을 transformers 4비트로 띄워 봤으나 대사 1번에 95초, 이후 시간 초과로 평가 불가(MODEL_EVAL "원본 가중치 + transformers 4비트 시도"). 남은 길은 GGUF + NAVER llama.cpp. 사용자가 설치를 골랐다(2026-12-02). 포크(https://github.com/NAVER-Cloud-HyperCLOVA-X/llama.cpp, 배포 파일 없음)를 `D:\DevTools\llama.cpp-hcx`에 받았다. MSVC·CUDA는 C 드라이브에 깔리므로 w64devkit(gcc) + Vulkan SDK로 빌드할 계획. 사용자 확인 뒤 설치·빌드했고(Vulkan SDK는 사용자가 관리자 권한으로 `D:\DevTools\VulkanSDK`에 설치), A~R 2회 평가를 마쳤다 — MODEL_EVAL "GGUF + NAVER llama.cpp 평가". 결론(Claude): 1:1은 CLOVA가 낫고 NPC끼리 긴 대화는 반복 고리, 느리고 8GB에 안 올라감 → Kanana 유지 권장, 사용자 결정 대기. 학습(D-019)은 CLOVA 시험 때문에 시작 직후 멈춤 → `run-2026-12-02-r16.ps1`로 처음부터 다시
- (2026-12-02) V3 Lite가 `powershell -ExecutionPolicy Bypass -File …` 실행을 악성코드(`MDP.Powershell`)로 차단한다. 백그라운드 실행·감시는 bash나 PowerShell 도구에서 직접 돌린다
- (2026-12-01) CLOVA 시험은 다운로드가 끝나야 한다(`scripts/hf-serve.py ... --skip-reasoning` → `LLM_BASE_URL=http://127.0.0.1:8001/v1`로 평가). 라이선스: 출력 사용·상업 이용 가능, 단 "Powered by HyperCLOVA X" 표기, 출력으로 학습한 모델을 배포하면 이름 앞에 "HyperCLOVA X"
- (2026-12-02) 학습 데이터 판정은 Claude가 마쳤다(D-019-D). 사용자가 다시 보려면 `<시각>.exclude-reasons.txt`를 보고 `<시각>.exclude`에서 번호를 빼거나 더한다
- (2026-12-02) **첫 학습(`data/finetune/lora/2026-12-02-r16`) 중 PC가 멈춤** (1차: 57/118스텝 강제 종료, 2차: 20스텝 체크포인트 저장 도중 PC 멈춤 → `optimizer.pt` 0바이트라 `broken-checkpoint-20`으로 옮김). 조치: 옵티마이저를 `paged_adamw_8bit` → `adamw_8bit`(RAM으로 내보내지 않음), 이어 하기는 다 쓴 체크포인트만 쓴다. 다시 하려면 `data/finetune/lora/run-2026-12-02-r16.ps1` 실행(처음부터). 또 멈추면 `--max-len`을 줄이거나 다른 프로그램을 끄고 돌린다
- (2026-12-02) D-019-D 후속 제안 3가지(자동 거르기 보강, 현탁·진이룸 비밀 장면 재생성, 491개로 첫 학습) 중 무엇을 할지 사용자 결정 대기
- (2026-12-02) 3060 PC 재부팅 뒤 Ollama 문제(모델 0개)가 또 나왔다. 기존 프로세스 종료는 권한에서 거부돼 `OLLAMA_MODELS=D:\Ollama\models OLLAMA_HOST=127.0.0.1:11435`로 두 번째 서버를 띄워 생성했다. 사용자가 Ollama 앱을 껐다 켜거나 종료를 허용해야 11434가 정상화된다



- `.env`의 `DIALOGUE_TEMPERATURE=0.8`을 `0.5`로 바꾸기 (사용자 작업. `.env.example`을 복사했다면 0.8이 남아 있어 새 기본값을 덮어쓴다)

## 참고 (작업 환경)

- Codex 샌드박스에서는 `.git`이 읽기 전용이라 Codex가 커밋하지 못한다. 커밋·push는 Claude가 한다
