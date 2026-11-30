# 참고 사례: AI 에이전트 게임·시뮬레이션 (2026-11-30 조사)

개인 PC 기준: RTX 3060 12GB / RTX 5060 8GB (`DESIGN.md` 전제 조건)

| 사례 | 사용 모델 | 실행 위치 | 개인 PC 적용 |
|---|---|---|---|
| inZOI 스마트 조이 | NVIDIA ACE: Mistral-NeMo-Minitron 0.5B (VRAM 약 1GB) | 게임 PC 안 (온디바이스) | 구조는 참고할 만함. 모델은 비공개 SDK라 그대로 쓸 수 없음 |
| Suck Up! | 공개 안 됨 | 개발사 서버로 추정 | 상용 게임이라 코드 없음. 기획만 참고 |
| Mantella (스카이림) | 기본: OpenRouter의 Gemma 2 9B(무료). 로컬은 KoboldCpp 등 | 클라우드 기본, 로컬 선택 | 가능. 9B급은 8GB에서 동작. 작은 모델은 긴 대화·기억 요약에 약하다는 경고 있음 |
| CHIM / MinAI (스카이림) | OpenRouter 권장 | 클라우드 | 지원 종료, SkyrimNet으로 이전 |
| SkyrimNet (스카이림) | OpenRouter 또는 OpenAI 호환 API. 예시는 DeepSeek V3 | 클라우드 권장 | 로컬 API를 연결할 수는 있으나 큰 모델 기준으로 설계됨 |
| Mindcraft (마인크래프트) | 클라우드 여러 종 + Ollama. 전용 파인튜닝 모델 Andy-4 제공 | 둘 다 | 가능. Ollama 지원, TypeScript가 아닌 JavaScript(Node) 구현 |
| Project Sid (Altera) | GPT-4o (일부 보도는 GPT-4) | 클라우드 | 불가. 수백~1000명 동시 실행은 개인 PC 범위 밖 |
| AI Town (a16z) | 기본 llama3 (Ollama) + 임베딩 mxbai-embed-large | 로컬 가능 | 가장 적합. TypeScript + Convex. Generative Agents 구조를 구현 |

## 이 프로젝트에 주는 시사점

- **소수 NPC + 로컬 7~9B는 실제로 쓰이는 조합이다.** Mantella, Mindcraft, AI Town이 이 규모에서 로컬 모델을 지원한다
- **자율 행동에는 작은 모델도 쓸 수 있다.** inZOI는 0.5B 모델로 일정과 행동을 정한다. 대사 생성(큰 모델)과 행동 결정(작은 모델)을 나눌 수 있다
- **기억 요약이 작은 모델의 약점이다** (Mantella 문서의 경고). 기억 요약과 회상은 품질을 따로 시험한다
- **NPC 수가 비용을 정한다.** Project Sid처럼 많은 NPC가 동시에 생각하면 개인 PC로는 감당할 수 없다. NPC 수를 적게 두고, 매 tick마다 모든 NPC가 LLM을 부르지 않도록 설계한다
- **AI Town 코드를 구조 참고 1순위로 둔다.** 같은 TypeScript이고, 기억·반성(reflection)·계획 구조가 들어 있다. 코드를 가져올 때는 라이선스를 확인한다

## 출처

- [NVIDIA: ACE autonomous characters in inZOI](https://www.nvidia.com/en-us/geforce/news/nvidia-ace-naraka-bladepoint-inzoi-launch-this-month/)
- [PC Gamer: inZOI ACE VRAM 1GB](https://www.pcgamer.com/hardware/graphics-cards/with-nvidia-ace-taking-up-1-gb-of-vram-in-inzoi-team-green-will-need-to-up-its-memory-game-if-ai-npcs-take-off-in-pc-gaming)
- [OpenAI 커뮤니티: Suck Up! 개발자 글](https://community.openai.com/t/vampire-game-where-you-convince-llm-to-let-you-in/604295)
- [Mantella 설치 문서](https://art-from-the-machine.github.io/Mantella/pages/installation.html)
- [MinAI 저장소 (지원 종료 공지)](https://gh.r-mj.com/MinLL/MinAI)
- [SkyrimNet 기능 개요](https://goncalo22.github.io/SkyrimNet-GamePlugin/Features/overview)
- [Mindcraft README](https://raw.githubusercontent.com/mindcraft-bots/mindcraft/develop/README.md)
- [Mindcraft (UCI 소개)](https://sites.uci.edu/kolbynottingham/2024/10/30/mindcraft)
- [Project Sid 보도 (livedoor)](https://news.livedoor.com/article/detail/27681965/)
- [AI Town 저장소](https://github.com/a16z-infra/ai-town/)
