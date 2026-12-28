import { once } from 'node:events';
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { loadAppBridgeConfig } from '../app-bridge/config.js';
import { SupabaseAppBridge } from '../app-bridge/supabase.js';
import { loadAutoConfig } from '../auto/config.js';
import { AutoWatcher } from '../auto/watcher.js';
import type { TimingRecord } from '../auto/watcher.js';
import { runCliWithConfig } from '../cli/common.js';
import { loadAdminPort } from '../config.js';
import { AnthropicProvider } from '../llm/anthropic.js';
import { createNpcStore } from '../store/index.js';
import { loadTurnConfig } from '../turn/config.js';
import { CandidateDesk } from '../turn/candidates.js';
import type { PickRecord } from '../turn/candidates.js';
import { TurnRunner } from '../turn/runner.js';
import type { TurnDeps } from '../turn/service.js';
import { ADMIN_HOST, createAdminServer } from './server.js';

/** 자동 차례 시간 기록 (D-028 3). data/는 저장소에 넣지 않는다. */
const timingFile = resolve('data', 'auto-timing.jsonl');
/** 고른 후보 기록 (D-032 5). */
const pickFile = resolve('data', 'candidate-picks.jsonl');

async function readRecords<T>(file: string): Promise<T[]> {
  try {
    const text = await readFile(file, 'utf8');
    return text
      .split('\n')
      .filter((line) => line.trim())
      .flatMap((line) => {
        try {
          return [JSON.parse(line) as T];
        } catch {
          return [];
        }
      });
  } catch {
    return [];
  }
}

function appendRecord(file: string, record: unknown) {
  void mkdir(dirname(file), { recursive: true })
    .then(() => appendFile(file, `${JSON.stringify(record)}\n`))
    .catch(() => {});
}

await runCliWithConfig(async (_args, config) => {
  const port = loadAdminPort();
  const store = createNpcStore(config);
  const appConfig = loadAppBridgeConfig();
  const turnConfig = loadTurnConfig();
  const bridge = appConfig ? await SupabaseAppBridge.connect(appConfig) : undefined;
  const turnDeps: TurnDeps | undefined =
    bridge && appConfig && turnConfig
      ? {
          store,
          bridge,
          llm: new AnthropicProvider({
            apiKey: turnConfig.apiKey,
            model: turnConfig.modelExtra,
            timeoutMs: turnConfig.timeoutMs,
            maxTokens: turnConfig.maxTokens,
            effort: turnConfig.effort,
          }),
          config: turnConfig,
          pacing: appConfig.pacing,
        }
      : undefined;
  const runner = turnDeps ? new TurnRunner(turnDeps) : undefined;
  const candidates =
    turnDeps && runner
      ? new CandidateDesk(turnDeps, runner, {
          records: await readRecords<PickRecord>(pickFile),
          onRecord: (record) => appendRecord(pickFile, record),
        })
      : undefined;
  const auto =
    bridge && runner
      ? new AutoWatcher({
          store,
          bridge,
          runner,
          config: loadAutoConfig(),
          timings: await readRecords<TimingRecord>(timingFile),
          onTiming: (record) => appendRecord(timingFile, record),
        })
      : undefined;
  const server = createAdminServer(store, undefined, {
    ...(bridge ? { bridge } : {}),
    ...(runner ? { runner } : {}),
    ...(auto ? { auto } : {}),
    ...(candidates ? { candidates } : {}),
    defaultAuthor: process.env.NPC_ADMIN_AUTHOR?.trim() || '관리자',
  });
  await once(server.listen(port, ADMIN_HOST), 'listening');
  console.log(`NPC 관리자 서버가 열렸습니다. http://${ADMIN_HOST}:${port}`);
  if (!bridge) console.log('역극 앱 연결 설정이 없어 앱 연결 기능은 꺼져 있습니다.');
  else if (!runner)
    console.log(
      '역극 앱에 봇으로 연결했습니다. ANTHROPIC_API_KEY가 없어 차례 생성은 꺼져 있습니다.',
    );
  else
    console.log('역극 앱에 봇으로 연결했습니다. 대사 후보·차례 생성·자동 차례를 쓸 수 있습니다.');
  if (auto) {
    auto.run().catch((error: unknown) => {
      console.error('자동 차례 감시가 멈췄습니다.', error instanceof Error ? error.message : error);
    });
  }
});
