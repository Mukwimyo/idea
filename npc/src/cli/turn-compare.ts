import { loadAppBridgeConfig } from '../app-bridge/config.js';
import { SupabaseAppBridge } from '../app-bridge/supabase.js';
import { AnthropicProvider } from '../llm/anthropic.js';
import { loadTurnConfig } from '../turn/config.js';
import { turnPromptVersions } from '../turn/prompt.js';
import { prepareTurn } from '../turn/service.js';
import { runCli } from './common.js';

const usage = '사용법: npm run turn:compare -- <NPC 방 ID> [인물 slug] [줄 수 1~4]';

/**
 * 같은 방·같은 줄 수로 프롬프트 버전별 차례를 만들어 출력만 한다 (D-027 4).
 * 앱에 올리지 않고 저장하지도 않는다. 앱 메시지 동기화는 한다.
 */
await runCli(async (args, store) => {
  const [roomId, slug, linesArg] = args;
  if (!roomId) throw new Error(usage);
  const plannedLines = linesArg ? Number(linesArg) : 2;
  if (!Number.isInteger(plannedLines) || plannedLines < 1 || plannedLines > 4) {
    throw new Error(usage);
  }
  const appConfig = loadAppBridgeConfig();
  const turnConfig = loadTurnConfig();
  if (!appConfig || !turnConfig) {
    throw new Error('앱 연결 설정과 ANTHROPIC_API_KEY가 필요합니다.');
  }
  const personaId = slug
    ? (await store.listPersonas()).find((row) => row.slug === slug)?.id
    : undefined;
  if (slug && !personaId) throw new Error(`인물을 찾을 수 없습니다: ${slug}`);

  const bridge = await SupabaseAppBridge.connect(appConfig);
  const llm = new AnthropicProvider({
    apiKey: turnConfig.apiKey,
    model: turnConfig.modelExtra,
    timeoutMs: turnConfig.timeoutMs,
    maxTokens: turnConfig.maxTokens,
    effort: turnConfig.effort,
  });
  const deps = { store, bridge, llm, config: turnConfig, pacing: appConfig.pacing };

  for (const promptVersion of turnPromptVersions) {
    const prepared = await prepareTurn(deps, {
      roomId,
      ...(personaId ? { personaId } : {}),
      promptVersion,
      plannedLines,
    });
    console.log(`\n=== ${promptVersion} · ${prepared.speaker.persona.version.profile.name} ===`);
    for (const line of prepared.lines) console.log(`[${[...line].length}자] ${line}`);
    console.log(`메모: ${prepared.sceneNote ?? '(없음)'}`);
    if (prepared.problems.length > 0) {
      console.log(`검사: ${prepared.problems.map((problem) => problem.detail).join(', ')}`);
    }
    console.log(`시도 ${prepared.attempts}회 · ${prepared.generation.latency_ms}ms`);
  }
});
