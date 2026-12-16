import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Memory } from '../memory/types.js';
import type { DialogueParticipant, Persona } from '../store/types.js';
import { parseChatCommand } from './chat-command.js';
import { handleMemoryCommand } from './chat.js';
import { memoryDisabled, runMemory } from './memory.js';

const persona: Persona = {
  id: 'persona-1',
  slug: 'yun-haeon',
  current_version_id: 'v1',
  world_id: null,
  created_at: '2026-11-01T00:00:00Z',
  archived_at: null,
};

function memory(number: number, archived = false): Memory {
  return {
    id: `id-${number}`,
    persona_id: persona.id,
    room_id: 'room',
    kind: 'episode',
    content: `대화 기록 ${number}`,
    importance: 3,
    about: [],
    first_message_id: null,
    last_message_id: null,
    embedding: null,
    embedding_model: null,
    model: 'test',
    prompt_format: 'm1',
    created_at: new Date(Date.UTC(2026, 10, number)).toISOString(),
    archived_at: archived ? '2026-11-30T00:00:00Z' : null,
  };
}

function fakeStore(memories: Memory[] = []) {
  return {
    listPersonas: vi.fn(async () => [persona]),
    listMemories: vi.fn(async () => memories),
    archiveMemory: vi.fn(async () => {}),
    listParticipants: vi.fn<() => Promise<DialogueParticipant[]>>(),
    leaveParticipant: vi.fn(),
  };
}

const npc: DialogueParticipant = {
  id: 'npc',
  room_id: 'room',
  persona_id: persona.id,
  user_name: null,
  app_user_id: null,
  app_character_id: null,
  scene_state: {},
  joined_at: persona.created_at,
  left_at: null,
  persona: {
    slug: persona.slug,
    version: {
      id: 'v1',
      persona_id: persona.id,
      version: 1,
      created_at: persona.created_at,
      profile: {
        name: '윤해온',
        aliases: ['해온'],
        summary: '등대지기',
        region: '해무항',
        affiliations: [],
        personality: '',
        speechStyle: '',
        background: '',
      },
    },
  },
};

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

describe('기억 관리 CLI', () => {
  it('인물 slug로 최신순 목록을 보고 --all이 있으면 보관된 기억도 본다', async () => {
    const store = fakeStore([memory(1), memory(3, true), memory(2)]);
    await runMemory(['list', persona.slug], () => store, true);
    expect(store.listMemories).toHaveBeenCalledWith(persona.id);
    expect(console.log).toHaveBeenCalledTimes(2);
    expect(console.log).toHaveBeenNthCalledWith(1, expect.stringContaining('id-2'));
    expect(console.log).toHaveBeenNthCalledWith(2, expect.stringContaining('id-1'));
    await runMemory(['list', persona.slug, '--all'], () => store, true);
    expect(console.log).toHaveBeenNthCalledWith(3, expect.stringMatching(/id-3.*보관됨/));
    expect(console.log).not.toHaveBeenCalledWith(expect.stringContaining('중요도'));
  });

  it('forget은 본문을 수정하지 않고 보관 API를 호출한다', async () => {
    const store = fakeStore();
    await runMemory(['forget', 'id-1'], () => store, true);
    expect(store.archiveMemory).toHaveBeenCalledExactlyOnceWith('id-1');
    expect(store.listMemories).not.toHaveBeenCalled();
  });

  it.each([
    ['list'],
    ['list', 'yun-haeon', '--unknown'],
    ['list', 'yun-haeon', '--all', '--all'],
    ['forget', '--all'],
    ['forget', 'id-1', '--all'],
  ])('잘못된 인수는 사용법을 표시한다 (%j)', async (...args) => {
    await expect(runMemory(args, fakeStore, true)).rejects.toThrow('사용법');
  });

  it('기억 기능이 꺼지면 저장소 조회와 보관 없이 안내한다', async () => {
    const getStore = vi.fn(fakeStore);
    await runMemory(['list', persona.slug], getStore, false);
    await runMemory(['forget', 'id-1'], getStore, false);
    expect(getStore).not.toHaveBeenCalled();
    expect(console.log).toHaveBeenCalledWith(memoryDisabled);
  });
});

describe('대화 중 기억 명령', () => {
  it('별칭으로 인물을 찾아 보관한 기억을 제외한 최신 10개를 표시한다', async () => {
    const store = fakeStore(
      Array.from({ length: 13 }, (_, index) => memory(index + 1, index === 12)),
    );
    store.listParticipants.mockResolvedValue([npc, { ...npc, id: 'old', left_at: '2026-11-02' }]);
    const command = parseChatCommand('/memory 해온');
    if (command.kind !== 'memory') throw new Error('기억 명령이 아닙니다.');
    const flush = vi.fn();
    await handleMemoryCommand(command, 'room', store, true, flush);
    expect(store.listMemories).toHaveBeenCalledExactlyOnceWith(persona.id);
    expect(console.log).toHaveBeenCalledTimes(10);
    expect(console.log).toHaveBeenNthCalledWith(1, expect.stringMatching(/^id-12 · /));
    expect(console.log).toHaveBeenNthCalledWith(10, expect.stringMatching(/^id-3 · /));
    expect(flush).not.toHaveBeenCalled();
  });

  it.each(['remember', 'quit'] as const)('/%s는 방 전체를 요약한다', async (kind) => {
    const store = fakeStore();
    const flush = vi.fn();
    await handleMemoryCommand({ kind }, 'room', store, true, flush);
    expect(flush).toHaveBeenCalledExactlyOnceWith('room');
  });

  it('/leave는 퇴장을 기록한 뒤 해당 NPC의 기억을 요약한다', async () => {
    const store = fakeStore();
    store.listParticipants.mockResolvedValue([npc]);
    const flush = vi.fn(async () => {
      expect(store.leaveParticipant).toHaveBeenCalledExactlyOnceWith('room', npc.id);
    });
    await handleMemoryCommand({ kind: 'leave', name: '해온' }, 'room', store, true, flush);
    expect(flush).toHaveBeenCalledExactlyOnceWith('room', persona.id);
  });

  it('기억 기능이 꺼지면 기억 작업 없이 안내하고 NPC는 퇴장한다', async () => {
    const store = fakeStore();
    store.listParticipants.mockResolvedValue([npc]);
    const flush = vi.fn();
    await handleMemoryCommand({ kind: 'memory', name: '해온' }, 'room', store, false, flush);
    await handleMemoryCommand({ kind: 'remember' }, 'room', store, false, flush);
    await handleMemoryCommand({ kind: 'quit' }, 'room', store, false, flush);
    await handleMemoryCommand({ kind: 'leave', name: '해온' }, 'room', store, false, flush);
    expect(store.listParticipants).toHaveBeenCalledTimes(1);
    expect(store.listMemories).not.toHaveBeenCalled();
    expect(flush).not.toHaveBeenCalled();
    expect(store.leaveParticipant).toHaveBeenCalledExactlyOnceWith('room', npc.id);
    expect(
      vi
        .mocked(console.log)
        .mock.calls.flat()
        .filter((line) => line === memoryDisabled),
    ).toHaveLength(4);
  });
});
