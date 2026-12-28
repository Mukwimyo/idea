import { parseArgs } from 'node:util';
import { loadAppBridgeConfig } from '../app-bridge/config.js';
import { SupabaseAppBridge } from '../app-bridge/supabase.js';
import { AnthropicProvider } from '../llm/anthropic.js';
import { loadTurnConfig } from '../turn/config.js';
import { prepareCandidates } from '../turn/service.js';
import { runCli } from './common.js';

const usage =
  '사용법: npm run candidates:try -- <NPC 방 ID> <인물 slug> [--sets 1~5] [--drop 뺄 줄 수] [--note 지시]';

/**
 * 실제 Claude로 대사 후보를 만들어 출력만 한다 (D-032).
 * 앱에 올리지 않고 고른 기록에도 남기지 않는다. 앱 메시지 동기화는 한다.
 * --drop은 최근 줄을 빼고 그 앞 순간에서 만든다. 인자가 없으면 앱에 연결된 방과 배치된 인물을 보여준다.
 */
await runCli(async (args, store) => {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      sets: { type: 'string', default: '1' },
      drop: { type: 'string', default: '0' },
      note: { type: 'string' },
    },
  });
  const [roomId, slug] = positionals;
  const { note } = values;
  if (!roomId) {
    for (const room of await store.listRooms()) {
      if (!room.app_room_id) continue;
      const slugs = (await store.listParticipants(room.id)).flatMap((row) =>
        row.persona && row.left_at === null ? [row.persona.slug] : [],
      );
      console.log(
        `${room.id} · ${room.title ?? '(이름 없음)'} · ${slugs.join(', ') || '인물 없음'}`,
      );
    }
    return;
  }
  const sets = Number(values.sets);
  const drop = Number(values.drop);
  if (!slug || !Number.isInteger(sets) || sets < 1 || sets > 5) throw new Error(usage);
  if (!Number.isInteger(drop) || drop < 0) throw new Error(usage);
  const appConfig = loadAppBridgeConfig();
  const turnConfig = loadTurnConfig();
  if (!appConfig || !turnConfig) {
    throw new Error('앱 연결 설정과 ANTHROPIC_API_KEY가 필요합니다.');
  }
  const personaId = (await store.listPersonas()).find((row) => row.slug === slug)?.id;
  if (!personaId) throw new Error(`인물을 찾을 수 없습니다: ${slug}`);

  const bridge = await SupabaseAppBridge.connect(appConfig);
  const llm = new AnthropicProvider({
    apiKey: turnConfig.apiKey,
    model: turnConfig.modelExtra,
    timeoutMs: turnConfig.timeoutMs,
    maxTokens: turnConfig.maxTokens,
    effort: turnConfig.effort,
  });
  if (drop > 0) {
    const listMessages = store.listMessages.bind(store);
    store.listMessages = async (id) => (await listMessages(id)).slice(0, -drop);
  }
  const last = (await store.listMessages(roomId)).at(-1);
  console.log(`마지막 말: ${last?.content ?? '(없음)'}`);
  const deps = { store, bridge, llm, config: turnConfig, pacing: appConfig.pacing };

  let avoid: string[][] = [];
  for (let set = 1; set <= sets; set += 1) {
    const started = Date.now();
    const { candidates } = await prepareCandidates(deps, {
      roomId,
      personaId,
      ...(note ? { note } : {}),
      ...(avoid.length > 0 ? { avoid } : {}),
    });
    const elapsed = ((Date.now() - started) / 1000).toFixed(1);
    const { generation, attempts } = candidates.at(-1)!.prepared;
    console.log(
      `\n=== 묶음 ${set} · ${generation.model} · 전체 ${elapsed}초(생성 ${(generation.latency_ms / 1000).toFixed(1)}초, 시도 ${attempts}회) · 토큰 ${JSON.stringify(generation.usage)} ===`,
    );
    for (const { stance, prepared } of candidates) {
      console.log(`[${stance}] (예정 ${prepared.plannedLines}줄)`);
      for (const line of prepared.lines) console.log(`  ${[...line].length}자 ${line}`);
      for (const problem of prepared.problems) console.log(`  검사: ${problem.detail}`);
    }
    // 화면에서 "다시 만들기"를 누를 때처럼 최근 두 묶음을 되풀이하지 않게 한다.
    avoid = [...candidates.map((row) => row.prepared.lines), ...avoid].slice(0, 6);
  }
});
