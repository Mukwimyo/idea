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
  let mentioned: NpcParticipant | undefined;
  let firstMention = Infinity;
  let oldest: NpcParticipant | undefined;
  for (const npc of npcs) {
    if (npc.persona_id === lastPersonaId) continue;
    const { profile } = npc.persona.version;
    for (const name of [profile.name, ...(profile.aliases ?? [])]) {
      const position = lastMessage?.content.indexOf(name) ?? -1;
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
  return mentioned ?? oldest ?? npcs[0];
}
