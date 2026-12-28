import { createHash, randomUUID } from 'node:crypto';
import type { Random } from '../app-bridge/pacing.js';
import type { PacingConfig } from '../app-bridge/pacing.js';
import { postLines } from '../app-bridge/poster.js';
import type { Clock, PostResult } from '../app-bridge/poster.js';
import { syncAppMessages } from '../app-bridge/sync.js';
import type { AppBridge } from '../app-bridge/types.js';
import { filterKnowledge } from '../knowledge/filter.js';
import type { ChatResponse, LLMProvider } from '../llm/types.js';
import type { SceneState } from '../persona/types.js';
import type {
  DialogueParticipant,
  GeneratedTurn,
  Message,
  MessageId,
  NpcStore,
  Room,
} from '../store/types.js';
import { checkLines } from './check.js';
import type { LineProblem } from './check.js';
import { DEFAULT_PICK_MODEL } from './config.js';
import type { TurnConfig } from './config.js';
import { pickCandidateLineCounts, pickLineCount } from './lines.js';
import { parseCandidatesOutput, parseTurnOutput } from './parse.js';
import {
  buildTurnPrompt,
  maxLineChars,
  PICK_PROMPT_VERSION,
  targetLineChars,
  TURN_PROMPT_FORMAT,
  TURN_PROMPT_VERSION,
} from './prompt.js';
import type { HistoryLine, TurnPromptInput, TurnPromptVersion } from './prompt.js';

type NpcParticipant = Extract<DialogueParticipant, { persona_id: string }>;

export interface TurnDeps {
  store: NpcStore;
  bridge: AppBridge;
  llm: LLMProvider;
  config: TurnConfig;
  pacing: PacingConfig;
  now?: () => Date;
  random?: Random;
  clock?: Clock;
}

export interface PreparedTurn {
  turnId: string;
  room: Room;
  speaker: NpcParticipant;
  appCharacterId: string;
  lines: string[];
  plannedLines: number;
  sceneNote: string | null;
  stateSuggestion: SceneState | null;
  problems: LineProblem[];
  attempts: number;
  snapshot: GeneratedTurn['snapshot'];
  generation: GeneratedTurn['generation'];
}

export interface TurnResult {
  prepared: PreparedTurn;
  post: PostResult;
  /** 저장된 생성 기록 ID. 첫 줄도 못 올렸으면 null. */
  generationId: string | null;
}

function nameOf(participant: DialogueParticipant): string {
  return participant.persona ? participant.persona.version.profile.name : participant.user_name!;
}

/** 한 번에 만든 대사 후보 묶음 (D-032). */
export interface PreparedCandidates {
  speaker: NpcParticipant;
  /** 만들 때까지 본 앱 메시지의 마지막 순번. 이보다 새 메시지가 있으면 낡은 후보다. */
  baseSequence: bigint;
  candidates: { stance: string; prepared: PreparedTurn }[];
}

interface TurnContext {
  room: Room;
  speaker: NpcParticipant;
  appCharacterId: string;
  recentMessages: Message[];
  recentLines: string[];
  targetChars: number;
  prompt: Omit<TurnPromptInput, 'plannedLines' | 'version' | 'candidates'>;
}

/** 앱 메시지를 가져오고 화자와 프롬프트 재료를 모은다. */
async function loadTurnContext(
  deps: TurnDeps,
  input: { roomId: string; personaId?: string },
): Promise<TurnContext> {
  const { store, bridge, config } = deps;
  const now = deps.now ?? (() => new Date());
  const initial = await store.getRoom(input.roomId);
  if (!initial) throw new Error('대화방을 찾을 수 없습니다.');
  if (!initial.app_room_id) throw new Error('앱 방에 연결되지 않은 대화방입니다.');
  await syncAppMessages(store, bridge, initial);
  const room = (await store.getRoom(input.roomId))!;

  const participants = await store.listParticipants(room.id);
  const cast = participants.filter(
    (row): row is NpcParticipant => row.persona_id !== null && row.left_at === null,
  );
  if (cast.length === 0) throw new Error('이 방에 배치된 NPC가 없습니다.');
  const messages = await store.listMessages(room.id);
  const speaker = input.personaId
    ? cast.find((row) => row.persona_id === input.personaId)
    : pickQuietest(cast, messages);
  if (!speaker) throw new Error('이 방에 배치되지 않은 인물입니다.');
  const appCharacter = (await store.listAppCharacters()).find(
    (row) => row.persona_id === speaker.persona_id,
  );
  if (!appCharacter) throw new Error('이 인물의 앱 캐릭터가 아직 없습니다.');

  const profile = speaker.persona.version.profile;
  const worlds = room.world_id ? await store.listWorlds() : [];
  const world = worlds.find((row) => row.id === room.world_id) ?? null;
  const knowledge = filterKnowledge(
    (await store.listKnowledgeItems()).filter((item) => item.world_id === room.world_id),
    { slug: speaker.persona.slug, profile },
    now(),
    config.knowledgeChars,
  );
  const directives = (await store.listDirectives(room.id)).filter(
    (row) => row.persona_id === null || row.persona_id === speaker.persona_id,
  );
  const names = new Map(participants.map((row) => [row.id, nameOf(row)]));
  const recentMessages = messages.slice(-config.historyMessages);
  const history: HistoryLine[] = recentMessages.map((message) => {
    const participant = participants.find((row) => row.id === message.participant_id);
    const narration = participant?.persona_id === null && participant.app_character_id === null;
    return {
      speaker: names.get(message.participant_id) ?? '?',
      content: message.content,
      narration,
      own: message.participant_id === speaker.id,
    };
  });
  const own = messages.filter((message) => message.participant_id === speaker.id);
  const lastFirstLine = own.filter((message) => message.line_index === 0).at(-1);
  const lastSceneNote = lastFirstLine
    ? ((await store.getGeneration(lastFirstLine.id))?.scene_note ?? null)
    : null;
  const recentLines = own.slice(-12).map((message) => message.content);
  const humanLines = recentMessages
    .filter((message) => {
      const participant = participants.find((row) => row.id === message.participant_id);
      return participant?.persona_id === null && participant.app_character_id !== null;
    })
    .map((message) => message.content);
  const targetChars = targetLineChars(humanLines);
  return {
    room,
    speaker,
    appCharacterId: appCharacter.app_character_id,
    recentMessages,
    recentLines,
    targetChars,
    prompt: {
      world,
      roomSetting: room.setting,
      profile,
      sceneState: speaker.scene_state,
      knowledge,
      directives,
      lastSceneNote,
      history,
      targetChars,
    },
  };
}

/**
 * 차례를 준비한다 (D-026 4): 앱 메시지 동기화 → 화자·줄 수 → 프롬프트 → 생성 → 형식 검사.
 * 형식 문제로 다시 생성할 일이 있으면 한 번만 더 부른다.
 */
export async function prepareTurn(
  deps: TurnDeps,
  input: {
    roomId: string;
    personaId?: string;
    /** 비교용: 설정 대신 이 버전·줄 수로 만든다 (D-027 4). */
    promptVersion?: TurnPromptVersion;
    plannedLines?: number;
  },
): Promise<PreparedTurn> {
  const { llm, config } = deps;
  const random = deps.random ?? Math.random;

  const context = await loadTurnContext(deps, input);
  const { room, speaker, appCharacterId, recentMessages, recentLines, targetChars } = context;
  const version = speaker.persona.version;
  const profile = version.profile;
  const promptVersion = input.promptVersion ?? config.promptVersion ?? TURN_PROMPT_VERSION;
  const v2 = promptVersion === 'turn-v2';

  const plannedLines = input.plannedLines ?? pickLineCount(profile.traits?.talkativeness, random);
  const prompt = buildTurnPrompt({ ...context.prompt, plannedLines, version: promptVersion });
  const model = profile.tier === 'major' ? config.modelMajor : config.modelExtra;

  let response: ChatResponse | undefined;
  let feedback = '';
  let result: ReturnType<typeof checkLines> | undefined;
  let output: ReturnType<typeof parseTurnOutput> | undefined;
  let attempts = 0;
  while (attempts < 2) {
    attempts += 1;
    response = await llm.chat({
      messages: [
        { role: 'system', content: prompt.system },
        { role: 'user', content: prompt.user + feedback },
      ],
      model,
      maxTokens: config.maxTokens,
      reasoningEffort: config.effort,
      timeoutMs: config.timeoutMs,
    });
    try {
      output = parseTurnOutput(response.content);
    } catch (error) {
      if (attempts >= 2) throw error;
      feedback = '\n\n(이전 출력이 JSON이 아니었다. JSON 객체 하나만 출력한다.)';
      continue;
    }
    result = checkLines(output.lines, {
      planned: plannedLines,
      speakerName: profile.name,
      recentLines,
      ...(v2 ? { maxChars: maxLineChars(targetChars), limitActions: true } : {}),
    });
    if (!result.retry || attempts >= 2) break;
    feedback = `\n\n(이전 출력의 문제: ${result.problems
      .map((problem) => problem.detail)
      .join(', ')}. 고쳐서 다시 출력한다.)`;
  }
  if (!result || !output || !response) throw new Error('차례를 만들지 못했습니다.');
  if (result.lines.length === 0) {
    throw new Error('형식 검사를 통과한 줄이 없습니다. 다시 시도해 주세요.');
  }

  const content = `${prompt.system}\n\n---\n\n${prompt.user}`;
  return {
    turnId: randomUUID(),
    room,
    speaker,
    appCharacterId,
    lines: result.lines,
    plannedLines,
    sceneNote: output.sceneNote,
    stateSuggestion: output.stateSuggestion,
    problems: result.problems,
    attempts,
    snapshot: { content, sha256: createHash('sha256').update(content).digest('hex') },
    generation: {
      persona_version_id: version.id,
      history_message_ids: recentMessages.map((message) => message.id),
      memory_ids: [],
      prompt_format: TURN_PROMPT_FORMAT,
      prompt_version: promptVersion,
      provider: llm.name,
      model: response.model,
      options: response.options,
      finish_reason: response.finishReason,
      usage: response.usage ?? null,
      latency_ms: Math.max(0, Math.round(response.latencyMs)),
      raw_content: response.content,
      scene_note: output.sceneNote,
      planned_lines: plannedLines,
    },
  };
}

/** 후보에서 이 문제가 난 줄은 빠지므로, 묶음이 어긋난 후보는 통째로 버린다. */
const brokenKinds = new Set<LineProblem['kind']>([
  'broken_char',
  'other_speaker',
  'too_long',
  'repeat',
]);
const maxCandidateLines = 4;

/**
 * 같은 순간의 대사 후보를 여러 개 만든다 (D-032). 올리지 않는다.
 * 쓸 만한 후보가 둘보다 적을 때만 한 번 더 부른다.
 */
export async function prepareCandidates(
  deps: TurnDeps,
  input: { roomId: string; personaId: string; note?: string; avoid?: string[][] },
): Promise<PreparedCandidates> {
  const { llm, config } = deps;
  const random = deps.random ?? Math.random;
  const context = await loadTurnContext(deps, input);
  const { room, speaker, recentMessages, targetChars } = context;
  const version = speaker.persona.version;
  const profile = version.profile;
  const count = config.candidateCount ?? 3;
  const lineCounts = pickCandidateLineCounts(count, profile.traits?.talkativeness, random);
  const prompt = buildTurnPrompt({
    ...context.prompt,
    plannedLines: lineCounts[0]!,
    candidates: {
      lineCounts,
      ...(input.note ? { note: input.note } : {}),
      ...(input.avoid ? { avoid: input.avoid } : {}),
    },
  });
  const content = `${prompt.system}\n\n---\n\n${prompt.user}`;
  const snapshot = { content, sha256: createHash('sha256').update(content).digest('hex') };

  // 이미 보여 준 줄도 되풀이로 본다. 침묵 줄("......")은 다시 나와도 된다.
  const shown = (input.avoid ?? []).flat().filter((line) => /[^.…\s]/.test(line));
  const shownLines = [...shown, ...context.recentLines];
  const candidates: PreparedCandidates['candidates'] = [];
  let feedback = '';
  for (let attempt = 1; attempt <= 2 && candidates.length < 2; attempt += 1) {
    const response = await llm.chat({
      messages: [
        { role: 'system', content: prompt.system },
        { role: 'user', content: prompt.user + feedback },
      ],
      model: config.modelPick ?? DEFAULT_PICK_MODEL,
      maxTokens: config.maxTokens,
      reasoningEffort: config.effort,
      timeoutMs: config.timeoutMs,
    });
    let outputs: ReturnType<typeof parseCandidatesOutput>;
    try {
      outputs = parseCandidatesOutput(response.content);
    } catch (error) {
      if (attempt >= 2 && candidates.length === 0) throw error;
      feedback = '\n\n(이전 출력을 읽지 못했다. 정해진 모양의 JSON 객체 하나만 출력한다.)';
      continue;
    }
    const rejected: string[] = [];
    for (const [index, output] of outputs.entries()) {
      if (candidates.length >= count) break;
      const result = checkLines(output.lines, {
        planned: maxCandidateLines,
        speakerName: profile.name,
        recentLines: shownLines,
        maxChars: maxLineChars(targetChars),
        limitActions: true,
      });
      const broken = result.problems.filter((problem) => brokenKinds.has(problem.kind));
      const key = result.lines.join('\n');
      if (broken.length > 0 || result.lines.length === 0) {
        rejected.push(...broken.map((problem) => problem.detail));
        continue;
      }
      if (candidates.some((row) => row.prepared.lines.join('\n') === key)) continue;
      const plannedLines = lineCounts[index] ?? result.lines.length;
      candidates.push({
        stance: output.stance,
        prepared: {
          turnId: randomUUID(),
          room,
          speaker,
          appCharacterId: context.appCharacterId,
          lines: result.lines,
          plannedLines,
          sceneNote: output.sceneNote,
          stateSuggestion: output.stateSuggestion,
          problems: result.problems,
          attempts: attempt,
          snapshot,
          generation: {
            persona_version_id: version.id,
            history_message_ids: recentMessages.map((message) => message.id),
            memory_ids: [],
            prompt_format: TURN_PROMPT_FORMAT,
            prompt_version: PICK_PROMPT_VERSION,
            provider: llm.name,
            model: response.model,
            options: response.options,
            finish_reason: response.finishReason,
            usage: response.usage ?? null,
            latency_ms: Math.max(0, Math.round(response.latencyMs)),
            raw_content: response.content,
            scene_note: output.sceneNote,
            planned_lines: plannedLines,
          },
        },
      });
    }
    feedback = `\n\n(이전 출력의 문제: ${rejected.join(', ') || '후보가 모자라거나 서로 같다'}. 고쳐서 다시 출력한다.)`;
  }
  if (candidates.length === 0) {
    throw new Error('형식 검사를 통과한 후보가 없습니다. 다시 시도해 주세요.');
  }
  return { speaker, baseSequence: room.last_synced_sequence, candidates };
}

function pickQuietest(cast: NpcParticipant[], messages: Message[]): NpcParticipant {
  const lastSpoke = new Map<string, MessageId>();
  for (const message of messages) lastSpoke.set(message.participant_id, message.id);
  return [...cast].sort((a, b) => {
    const left = lastSpoke.get(a.id) ?? -1n;
    const right = lastSpoke.get(b.id) ?? -1n;
    return left < right ? -1 : left > right ? 1 : 0;
  })[0]!;
}

/** 준비한 차례를 앱에 올리고 줄마다 저장한다 (D-026 4-7·8, 5). */
export async function executeTurn(
  deps: TurnDeps,
  prepared: PreparedTurn,
  options: {
    cancelled?: () => boolean;
    picked?: boolean;
    /** 앱이 한 줄을 받은 직후, 저장하기 전에 부른다. */
    onLine?: () => void;
  } = {},
): Promise<TurnResult> {
  const { store, bridge } = deps;
  const { room, speaker } = prepared;
  const appRoom = await bridge.getRoom(room.app_room_id!);
  if (!appRoom) throw new Error('봇이 이 앱 방의 멤버가 아닙니다.');
  let generationId: string | null = null;

  const post = await postLines({
    bridge,
    appRoomId: appRoom.id,
    speaker: { characterId: prepared.appCharacterId, characterName: nameOf(speaker) },
    turnId: prepared.turnId,
    lines: prepared.lines,
    showTyping: appRoom.show_typing_indicator,
    pacing: deps.pacing,
    ...(deps.clock ? { clock: deps.clock } : {}),
    ...(deps.random ? { random: deps.random } : {}),
    ...(options.cancelled ? { cancelled: options.cancelled } : {}),
    ...(options.picked ? { picked: true } : {}),
    onPosted: async (index, appMessage) => {
      options.onLine?.();
      const link = {
        room_id: room.id,
        participant_id: speaker.id,
        content: appMessage.content,
        app_message_id: appMessage.id,
        app_sequence_no: appMessage.sequence_no,
      };
      if (index === 0) {
        const last = (await store.listMessages(room.id)).at(-1)?.id ?? null;
        const saved = await store.saveGeneratedTurn({
          message: link,
          snapshot: prepared.snapshot,
          generation: prepared.generation,
          expectedLastMessageId: last,
        });
        generationId = saved.generation.id;
      } else {
        await store.addMessage({ ...link, generation_id: generationId, line_index: index });
      }
    },
  });
  return { prepared, post, generationId };
}
