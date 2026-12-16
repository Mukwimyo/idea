import type { DialogueParticipant, Message, MessageId } from '../store/types.js';

export type NpcParticipant = Extract<DialogueParticipant, { persona_id: string }>;

export function participantName(participant: DialogueParticipant): string {
  return participant.persona === null
    ? participant.user_name
    : participant.persona.version.profile.name;
}

export function chooseSpeaker(
  participants: readonly DialogueParticipant[],
  history: readonly Message[],
  requestedSpeaker?: string,
): NpcParticipant | undefined {
  const npcs = participants.filter(
    (participant): participant is NpcParticipant =>
      participant.persona !== null && participant.left_at === null,
  );
  if (requestedSpeaker !== undefined) {
    return (
      npcs.find((npc) => npc.id === requestedSpeaker || npc.persona.slug === requestedSpeaker) ??
      npcs.find(
        ({
          persona: {
            version: { profile },
          },
        }) => [profile.name, ...(profile.aliases ?? [])].includes(requestedSpeaker),
      )
    );
  }
  if (npcs.length <= 1) return npcs[0];

  const personaIds = new Map(participants.map(({ id, persona_id }) => [id, persona_id]));
  const lastSpoken = new Map<string, MessageId>();
  let lastMessage: Message | undefined;
  for (const message of history) {
    if (!lastMessage || lastMessage.id < message.id) lastMessage = message;
    const personaId = personaIds.get(message.participant_id);
    if (!personaId) continue;
    const previous = lastSpoken.get(personaId);
    if (previous === undefined || previous < message.id) lastSpoken.set(personaId, message.id);
  }

  const lastPersonaId = lastMessage && personaIds.get(lastMessage.participant_id);
  // 호명은 대사에서만 찾는다. 행동 묘사(*...*, (...)) 속 이름은 부른 것이 아니다 (D-017)
  const spokenText = lastMessage?.content.replace(/\*[^*\n]*\*|\([^)\n]*\)/g, ' ') ?? '';
  let mentioned: NpcParticipant | undefined;
  let firstMention = Infinity;
  let oldest: NpcParticipant | undefined;
  for (const npc of npcs) {
    if (npc.persona_id === lastPersonaId) continue;
    const { profile } = npc.persona.version;
    for (const name of [profile.name, ...(profile.aliases ?? [])]) {
      const position = spokenText.indexOf(name);
      if (name && position >= 0 && position < firstMention) {
        mentioned = npc;
        firstMention = position;
      }
    }

    const last = lastSpoken.get(npc.persona_id);
    const oldestLast = oldest && lastSpoken.get(oldest.persona_id);
    if (!oldest || (oldestLast !== undefined && (last === undefined || last < oldestLast))) {
      oldest = npc;
    }
  }
  // 사용자가 이름을 부르면 그 사람이 답한다. NPC끼리 서로 이름을 부르며 둘만 말하는 것을 막기 위해,
  // 그 밖에는 NPC 수 + 1개 발화가 지나도록 말하지 못한 인물을 호명보다 먼저 고른다 (D-017)
  if (mentioned && lastPersonaId === null) return mentioned;
  if (oldest && isStarving(oldest, lastSpoken, history, npcs.length + 1)) return oldest;
  return mentioned ?? oldest ?? npcs[0];
}

function isStarving(
  npc: NpcParticipant,
  lastSpoken: ReadonlyMap<string, MessageId>,
  history: readonly Message[],
  limit: number,
): boolean {
  const last = lastSpoken.get(npc.persona_id);
  return history.filter(({ id }) => last === undefined || id > last).length >= limit;
}
