import { describe, expect, it } from 'vitest';
import { MemoryStore } from './memory.js';

const profile = {
  name: '해진',
  summary: '지도 제작자',
  region: '루미',
  affiliations: ['상회'],
  personality: '차분하다',
  speechStyle: '짧게 답한다',
  background: '산에서 자랐다',
};

describe('MemoryStore', () => {
  it('지정한 ID 이후의 현재 방 발화만 순서대로 읽는다', async () => {
    const store = new MemoryStore();
    const room = await store.createRoom('등대');
    const otherRoom = await store.createRoom('부두');
    const user = await store.addParticipant(room.id, { persona_id: null, user_name: '손님' });
    const otherUser = await store.addParticipant(otherRoom.id, {
      persona_id: null,
      user_name: '선원',
    });
    const first = await store.addMessage({
      room_id: room.id,
      participant_id: user.id,
      content: '안녕하세요.',
    });
    await store.addMessage({
      room_id: otherRoom.id,
      participant_id: otherUser.id,
      content: '여기는 부두.',
    });
    const second = await store.addMessage({
      room_id: room.id,
      participant_id: user.id,
      content: '불을 켤게요.',
    });

    expect(await store.listMessages(room.id)).toEqual([first, second]);
    expect(await store.listMessages(room.id, { afterId: 0n })).toEqual([first, second]);
    expect(await store.listMessages(room.id, { afterId: first.id })).toEqual([second]);
    expect(await store.listMessages(room.id, { afterId: second.id })).toEqual([]);
  });

  it('동일 slug에 버전을 추가하고 저장된 프로필을 외부 수정으로부터 보호한다', async () => {
    const store = new MemoryStore();
    const first = await store.savePersonaVersion('hejin', profile);
    const second = await store.savePersonaVersion('hejin', { ...profile, name: '해린' });
    first.profile.affiliations.push('경비대');
    expect(await store.listPersonas()).toEqual([
      expect.objectContaining({
        id: first.persona_id,
        slug: 'hejin',
        current_version_id: second.id,
      }),
    ]);
    expect([first.version, second.version]).toEqual([1, 2]);
    expect((await store.getPersonaVersion(first.id))?.profile).toEqual(profile);
  });

  it('방과 참여자의 관계를 확인하고 퇴장 전 발화를 보존한다', async () => {
    const store = new MemoryStore();
    const firstRoom = await store.createRoom('등대');
    const secondRoom = await store.createRoom('부두');
    const user = await store.addParticipant(firstRoom.id, { persona_id: null, user_name: '손님' });
    await expect(
      store.addMessage({ room_id: secondRoom.id, participant_id: user.id, content: '안녕.' }),
    ).rejects.toThrow('이 대화방의 참여자');
    const message = await store.addMessage({
      room_id: firstRoom.id,
      participant_id: user.id,
      content: '갈게.',
    });
    const left = await store.leaveParticipant(firstRoom.id, user.id);
    expect(await store.listParticipants(firstRoom.id)).toEqual([{ ...left, persona: null }]);
    expect(await store.listMessages(firstRoom.id)).toEqual([message]);
    expect(await store.listMessages(secondRoom.id)).toEqual([]);
    await expect(
      store.addMessage({ room_id: firstRoom.id, participant_id: user.id, content: '돌아왔어.' }),
    ).rejects.toThrow('대화방을 나간 참여자');
    await expect(store.addRating({ message_id: 2n, verdict: 'good' })).rejects.toThrow(
      '평가할 발화를 찾을 수 없습니다.',
    );
  });

  it('지식 범위와 기간이 잘못되면 추가하지 않는다', async () => {
    const store = new MemoryStore();
    const knowledge = {
      title: '소문',
      content: '등대가 어둡다.',
      kind: 'event',
      visibility: 'private',
    } as const;
    await expect(store.addKnowledgeItem(knowledge)).rejects.toThrow('범위를 하나 이상');
    await expect(
      store.addKnowledgeItem({
        ...knowledge,
        scope: ['hejin'],
        starts_at: '2026-11-30T12:00:00Z',
        ends_at: '2026-11-30T12:00:00Z',
      }),
    ).rejects.toThrow('시작은 종료보다 빨라야 합니다.');
    expect(await store.listKnowledgeItems()).toEqual([]);
  });
});
