# D-002 후보 모델 비교 계획

`docs/DESIGN.md` D-002의 실행 계획이다. 결과도 이 파일에 적는다.

## 후보 (2026-11-30 웹 조사, 2차 자료 기준)

| 후보 | 크기 | 근거 | 주의 |
|---|---|---|---|
| Qwen3 8B (`qwen3:8b`) | 8B | 한국어를 포함한 다국어 지원, 8GB 권장 모델로 자주 언급 | 생각 모드(thinking)가 기본으로 켜질 수 있다. 끄는 방법(`/no_think` 등)을 확인한다 |
| EXAONE (LG AI Research) 7.8B급 | 7.8B | 한국어·영어 이중 언어 모델이라 존대·뉘앙스가 강하다는 평 | 비상업(NC) 라이선스일 수 있다. 취미 운영은 괜찮지만 상용화(D-001) 때는 바꿔야 한다. Ollama 태그를 확인한다 |
| Gemma 계열 12B (선택, 12GB PC 전용) | 12B | 균형형으로 언급. Q4 기준 7.6~8GB | 8GB PC에서는 컨텍스트까지 넣으면 넘칠 가능성이 크다. D-002 기본값 후보가 아니라 "12GB 선택 모델" 후보 |
| Llama 3.1 8B (`llama3.1:8b`, 대조군) | 8B | 영어권 역극 기본값, 파인튜닝 모델이 많다 | 한국어 품질 근거 없음. 비교 기준점으로만 쓴다 |

- 모델 이름·태그는 `ollama pull` 전에 ollama.com에서 확인한다(자료마다 표기가 다르다)
- 8GB 기준(D-002)을 확인하려면 5060 PC에서도 최종 후보를 한 번 돌린다

## 방법

- D-014가 끝나면 `NPC_STORE=memory`와 `examples/` 인물로 같은 장면을 모델마다 돌린다(`LLM_MODEL`만 바꾼다)
- 장면 3개: ① 사용자와 1:1 대화 ② NPC 2명 + 사용자 ③ NPC끼리 대화(`/next 6`)
- 모델·장면마다 3회씩 생성한다(온도 0.8)
- 사용자가 발화마다 `/rate`로 좋음/나쁨과 사유를 남긴다(R-005 기록이 그대로 비교 자료가 된다)

## 기준

| 기준 | 확인 방법 |
|---|---|
| 한국어 자연스러움 | 사용자 평가 |
| 말투 일관성 (존댓말·반말, 말버릇) | 사용자 평가 |
| 설정 준수 (모르는 것을 아는 척하지 않음) | `[아는 것]`에 없는 질문을 장면에 넣는다 |
| 다른 인물 대사 침범 | `generations.raw_content`가 채워진 비율(응답 다듬기가 잘라 낸 비율) |
| 응답 속도 | `latency_ms` 중앙값. 첫 호출(모델 로딩)은 뺀다 |
| VRAM | `ollama ps`, `nvidia-smi` |
| 컨텍스트 길이 | D-012 "알려진 제약". 긴 대화에서 앞부분을 잊는지 확인하고 `OLLAMA_CONTEXT_LENGTH`를 정한다 |

## 결과

### 준비 중 확인한 것 (2026-11-30, 3060 PC, Ollama 0.40.19)

- 받은 모델: `qwen3:8b`(Q4_K_M, VRAM 5.6GB), `exaone3.5:7.8b`. 기본 컨텍스트는 VRAM 기준 4096으로 잡힌다
- **`qwen3:8b`는 `LLM_REASONING_EFFORT=none`이 필요하다.** 없으면 생각이 300토큰을 다 써 대답이 비거나 잘린다(D-012 "생각 분량")
- `qwen3:8b` 첫 대화(Supabase 저장 포함): 말투(윤해온 반말)·지식(잔교 보수)·이름 언급 화자 고르기가 동작했다. 생각 모드를 켰을 때 대답에 일본어(「眯して」)가 섞인 적이 있다 → 비교 기준에 "다른 언어 섞임"을 추가한다
- **Windows에서 curl로 시험하지 않는다.** Git Bash의 curl은 한글 인자를 깨뜨려 보내 모델이 엉뚱한 대답을 한다. 시험은 Node(`fetch`)나 CLI로 한다

## 출처

- [Ollama Models List 2026: Best Models by VRAM](https://computingforgeeks.com/ollama-models-cheat-sheet/)
- [로컬 AI·LLM 순위·추천 2026: VRAM 등급별 비교](https://www.promptquorum.com/ko/local-llms)
- [2026 AI 모델 현황 총정리](https://www.data-dynamics.io/ja/blog/ai-model-landscape)
- [Ollama 로컬 LLM 한국어 답변 품질 실측 비교](https://jakeinsight.com/ko/ai/2026-04-05-ollama-%EB%A1%9C%EC%BB%AC-llm-m3-%EB%A7%A5%EB%B6%81-%ED%95%9C%EA%B5%AD%EC%96%B4-%EB%8B%B5%EB%B3%80-%ED%92%88%EC%A7%88-gpt4omini-%EC%8B%A4%EC%B8%A1-%EB%B9%84%EA%B5%90-2025/)
- [Best Local LLMs in November 2026 (Dev Repository)](https://dev-repository.com/en/best-local-llm-8b-35b-vram-guide/)
