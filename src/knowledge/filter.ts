import type { PersonaProfile } from '../persona/types.js';
import type { KnowledgeItem } from '../store/types.js';

export function formatKnowledgeItem(item: KnowledgeItem): string {
  return `- ${item.title}: ${item.content}`;
}

export function isKnowledgeVisible(
  item: KnowledgeItem,
  slug: string,
  profile: Pick<PersonaProfile, 'region' | 'affiliations'>,
): boolean {
  switch (item.visibility) {
    case 'public':
      return true;
    case 'region':
      return item.scope.includes(profile.region);
    case 'affiliation':
      return profile.affiliations.some((affiliation) => item.scope.includes(affiliation));
    case 'private':
      return item.scope.includes(slug);
  }
}

export function filterKnowledge(
  items: readonly KnowledgeItem[],
  persona: { slug: string; profile: Pick<PersonaProfile, 'region' | 'affiliations'> },
  now: Date,
  knowledgeCharBudget: number,
): KnowledgeItem[] {
  const time = now.getTime();
  const eligible = items.filter(
    (item) =>
      isKnowledgeVisible(item, persona.slug, persona.profile) &&
      (item.starts_at === null || Date.parse(item.starts_at) <= time) &&
      (item.ends_at === null || time < Date.parse(item.ends_at)),
  );
  eligible.sort(
    (a, b) =>
      Date.parse(b.starts_at ?? b.created_at) - Date.parse(a.starts_at ?? a.created_at) ||
      (a.id < b.id ? -1 : Number(a.id > b.id)),
  );

  const selected: KnowledgeItem[] = [];
  let remaining = knowledgeCharBudget;
  for (const item of eligible) {
    const length = formatKnowledgeItem(item).length + (selected.length > 0 ? 1 : 0);
    if (length > remaining) break;
    selected.push(item);
    remaining -= length;
  }
  return selected;
}
