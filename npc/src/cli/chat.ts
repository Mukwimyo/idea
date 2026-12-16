import { stdin, stdout } from 'node:process';
import { createInterface } from 'node:readline/promises';
import { parseArgs, styleText } from 'node:util';
import type { NpcConfig } from '../config.js';
import { RoomService } from '../dialogue/room-service.js';
import { chooseSpeaker, participantName } from '../dialogue/speaker.js';
import { loadLLMConfig, OpenAICompatibleProvider } from '../llm/index.js';
import type { DialogueParticipant, Message, NpcStore, Room } from '../store/types.js';
import { parseChatCommand } from './chat-command.js';
import type { ChatCommand } from './chat-command.js';
import { findPersona, printError, runCli } from './common.js';
import { listMemories, memoryDisabled, showMemories } from './memory.js';
import { seedMemoryStore } from './seed.js';

const usage =
  '사용법은 npm run chat -- new --title <제목> --setting <상황> --npc <slug> [--npc <slug> ...] [--user <이름>], npm run chat -- open <방 ID>, 또는 npm run chat -- rooms 입니다.';

async function createRoom(args: string[], store: NpcStore): Promise<Room> {
  const options = {
    title: { type: 'string' },
    setting: { type: 'string' },
    npc: { type: 'string', multiple: true },
    user: { type: 'string' },
  } as const;
  let values;
  try {
    ({ values } = parseArgs({ args, options }));
  } catch {
    throw new Error(usage);
  }
  const { title, setting, user, npc } = values;
  if (
    !title?.trim() ||
    setting === undefined ||
    !npc?.length ||
    (user !== undefined && !user.trim())
  ) {
    throw new Error(usage);
  }
  if (new Set(npc).size !== npc.length) throw new Error('같은 인물을 두 번 지정할 수 없습니다.');
  const personas = await store.listPersonas();
  const selected = npc.map((slug) => findPersona(personas, slug));
  const room = await store.createRoom(title, setting);
  for (const persona of selected) {
    await store.addParticipant(room.id, { persona_id: persona.id, user_name: null });
  }
  if (user) await store.addParticipant(room.id, { persona_id: null, user_name: user });
  return room;
}

function showMessage(
  message: Message,
  participants: DialogueParticipant[],
  memoryCount?: number,
): void {
  const author = participants.find(({ id }) => id === message.participant_id);
  const memory = memoryCount === undefined ? '' : styleText('dim', ` · 기억 ${memoryCount}`);
  console.log(
    `[${message.id}] ${author ? participantName(author) : '알 수 없는 참여자'}: ${message.content}${memory}`,
  );
}

type MemoryCommand = Extract<ChatCommand, { kind: 'memory' | 'remember' | 'leave' | 'quit' }>;

export async function handleMemoryCommand(
  command: MemoryCommand,
  roomId: string,
  store: Pick<NpcStore, 'listParticipants' | 'listMemories' | 'leaveParticipant'>,
  enabled: boolean,
  flush: RoomService['flushMemory'],
): Promise<void> {
  if (!enabled && command.kind !== 'leave') {
    console.log(memoryDisabled);
    return;
  }
  if (command.kind === 'remember' || command.kind === 'quit') {
    await flush(roomId);
    return;
  }
  const matches = (await store.listParticipants(roomId)).filter(
    (member) =>
      (command.kind !== 'leave' || member.left_at === null) &&
      [
        participantName(member),
        member.persona?.slug,
        ...(member.persona?.version.profile.aliases ?? []),
      ].includes(command.name),
  );
  if (command.kind === 'memory') {
    const ids = new Set(matches.flatMap(({ persona_id }) => (persona_id ? [persona_id] : [])));
    const [personaId] = ids;
    if (ids.size !== 1 || !personaId) {
      throw new Error('기억을 볼 NPC를 한 명으로 지정해 주세요. slug로도 지정할 수 있습니다.');
    }
    showMemories((await listMemories(store, personaId)).slice(0, 10));
    return;
  }
  const [participant] = matches;
  if (matches.length !== 1 || !participant) {
    throw new Error('나갈 참여자를 한 명으로 지정해 주세요. NPC는 slug로도 지정할 수 있습니다.');
  }
  await store.leaveParticipant(roomId, participant.id);
  console.log(`${participantName(participant)} 퇴장`);
  if (participant.persona_id === null) return;
  if (enabled) await flush(roomId, participant.persona_id);
  else console.log(memoryDisabled);
}

function summaryStatus(): () => void {
  let shown = false;
  return () => {
    if (shown) return;
    console.log('(기억 정리 중…)');
    shown = true;
  };
}

async function converse(room: Room, store: NpcStore, config: NpcConfig): Promise<void> {
  const roomId = room.id;
  let service: RoomService | undefined;
  const roomService = () =>
    (service ??= new RoomService(store, new OpenAICompatibleProvider(loadLLMConfig()), config));
  const flush: RoomService['flushMemory'] = (id, personaId) =>
    roomService().flushMemory(id, personaId, summaryStatus());
  async function generate(count: number, speaker?: string): Promise<void> {
    for (let index = 0; index < count; index++) {
      const { message, memoryCount } = await roomService().runTurn(roomId, {
        ...(speaker ? { speaker } : {}),
        onMemorySummary: summaryStatus(),
      });
      showMessage(
        message,
        await store.listParticipants(roomId),
        config.memory.enabled ? memoryCount : undefined,
      );
    }
  }

  console.log(`${room.title} (${roomId})`);
  if (room.setting) console.log(room.setting);
  const participants = await store.listParticipants(roomId);
  for (const message of await store.listMessages(roomId)) showMessage(message, participants);
  if (room.closed_at !== null) {
    console.log('이미 닫힌 대화방입니다.');
    return;
  }
  console.log('대화 명령은 /next, /who, /rate, /memory, /remember, /leave, /join, /quit 입니다.');

  const rl = createInterface({ input: stdin, output: stdout, prompt: '> ' });
  try {
    if (stdin.isTTY) rl.prompt();
    for await (const line of rl) {
      try {
        const command = parseChatCommand(line);
        if (command.kind === 'quit') {
          await handleMemoryCommand(command, roomId, store, config.memory.enabled, flush).catch(
            printError,
          );
          break;
        }
        if (command.kind === 'memory' || command.kind === 'remember' || command.kind === 'leave') {
          await handleMemoryCommand(command, roomId, store, config.memory.enabled, flush);
        } else if (command.kind !== 'empty') {
          const members = await store.listParticipants(roomId);
          const active = members.filter(({ left_at }) => left_at === null);
          const user = active.find(({ persona }) => persona === null);
          switch (command.kind) {
            case 'message': {
              if (!user) throw new Error('사용자가 없는 방입니다. /next로 대화를 진행해 주세요.');
              const message = await store.addMessage({
                room_id: roomId,
                participant_id: user.id,
                content: command.content,
              });
              showMessage(message, members);
              await generate(1);
              break;
            }
            case 'next':
              if (user) throw new Error('사용자가 있는 방에서는 발화를 입력해 주세요.');
              await generate(command.count);
              break;
            case 'who': {
              const speaker = chooseSpeaker(active, [], command.name);
              if (!speaker) throw new Error('지정한 이름으로 참여 중인 NPC를 찾을 수 없습니다.');
              await generate(1, speaker.id);
              break;
            }
            case 'rate': {
              const history = await store.listMessages(roomId);
              const npcIds = new Set(
                members.filter(({ persona_id }) => persona_id !== null).map(({ id }) => id),
              );
              const message = history.findLast(
                ({ id, participant_id }) =>
                  npcIds.has(participant_id) && (command.id === undefined || command.id === id),
              );
              if (!message) throw new Error('이 대화방에서 평가할 NPC 발화를 찾을 수 없습니다.');
              await store.addRating({
                message_id: message.id,
                verdict: command.verdict,
                reason: command.reason,
              });
              console.log(`[${message.id}] 평가를 저장했습니다.`);
              break;
            }
            case 'join': {
              const persona = findPersona(await store.listPersonas(), command.slug);
              if (active.some(({ persona_id }) => persona_id === persona.id)) {
                throw new Error('이미 대화방에 참여 중인 인물입니다.');
              }
              await store.addParticipant(roomId, { persona_id: persona.id, user_name: null });
              console.log(`${persona.slug} 입장`);
              break;
            }
          }
        }
      } catch (error) {
        printError(error);
      }
      if (stdin.isTTY) rl.prompt();
    }
  } finally {
    rl.close();
  }
}

export async function runChat(args: string[], store: NpcStore, config: NpcConfig): Promise<void> {
  const [command, ...rest] = args;
  if (command === 'rooms' && !rest.length) {
    const rooms = await store.listRooms();
    if (!rooms.length) console.log('저장된 대화방이 없습니다.');
    for (const room of rooms) {
      console.log(`${room.id} · ${room.title}${room.closed_at ? ' · 닫힘' : ''}`);
    }
    return;
  }
  if (command === 'new') {
    await converse(await createRoom(rest, store), store, config);
    return;
  }
  if (command === 'open' && rest.length === 1 && rest[0]) {
    const room = await store.getRoom(rest[0]);
    if (!room) throw new Error('대화방을 찾을 수 없습니다.');
    await converse(room, store, config);
    return;
  }
  throw new Error(usage);
}

if (import.meta.main) {
  await runCli(async (args, store, config) => {
    if (config.store === 'memory') {
      const { personas, knowledge } = await seedMemoryStore(store);
      console.log(
        `메모리 모드: 인물 ${personas}명, 지식 ${knowledge}개를 examples/·data/에서 불러왔습니다.`,
      );
    }
    await runChat(args, store, config);
  });
}
