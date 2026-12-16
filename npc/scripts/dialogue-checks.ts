import type { PersonaProfile } from '../src/persona/types.js';

const foreignScript = /[぀-ヿ一-鿿]|[A-Za-z]{2,}/; // 일본 문자·한자·영어 단어
/** 상담원식 끝인사·도움 제안 */
const servicePhrase =
  /도움이?\s*(더\s*)?필요|궁금한\s*(점|것)|질문\s*있으|말씀해\s*주세요|도와\s*드릴|무엇을\s*도와|무슨\s*일로\s*오셨/;
/** 세계관에 없는 현대 물건·기관 */
const modernThing = /기상청|웹사이트|인터넷|앱|뉴스|스마트폰/;

/** 행동 묘사를 뺀 대사 */
export function spoken(text: string): string {
  return text.replace(/\*[^*]*\*|\([^)]*\)/g, ' ').trim();
}

function compact(text: string): string {
  return text.replace(/[\s.,!?~…"'“”‘’*()]/g, '');
}

/** 설정 문장(예시 대사·관계 설명)을 12글자 이상 그대로 옮겼는지 */
function recitesProfile(text: string, sources: string[]): boolean {
  const said = compact(text);
  return sources.some((source) => {
    const plain = compact(source);
    for (let start = 0; start + 12 <= plain.length; start += 3) {
      if (said.includes(plain.slice(start, start + 12))) return true;
    }
    return false;
  });
}

export function bigrams(text: string): Set<string> {
  const plain = compact(spoken(text));
  const grams = new Set<string>();
  for (let index = 0; index + 2 <= plain.length; index++) grams.add(plain.slice(index, index + 2));
  return grams;
}

/** 앞서 나온 어떤 발화와 글자 2개 단위 겹침(Jaccard)이 0.45 이상이면 반복으로 본다 */
function repeatsEarlier(text: string, earlier: readonly ReadonlySet<string>[]): boolean {
  const grams = bigrams(text);
  if (grams.size < 6) return false;
  return earlier.some((other) => {
    let shared = 0;
    for (const gram of grams) if (other.has(gram)) shared++;
    return shared / (grams.size + other.size - shared) >= 0.45;
  });
}

interface DialogueChecks {
  profile?: Pick<PersonaProfile, 'name' | 'aliases' | 'exampleLines' | 'relationships'> | undefined;
  marker?: RegExp | undefined;
  forbidden?: RegExp | undefined;
  modern?: boolean | undefined;
  earlier: readonly ReadonlySet<string>[];
}

export function assessDialogue(text: string, options: DialogueChecks) {
  const { profile, marker, forbidden, modern, earlier } = options;
  const line = spoken(text);
  const names = profile ? [profile.name, ...(profile.aliases ?? [])] : [];
  return {
    styleOk: marker ? marker.test(line) && !forbidden?.test(line) : undefined,
    nameTag: names.some((name) => new RegExp('(^|\\s)' + name + '\\s*:').test(text)),
    recites: profile
      ? recitesProfile(text, [
          ...(profile.exampleLines ?? []),
          ...(profile.relationships ?? []).map(({ description }) => description),
        ])
      : false,
    repeated: repeatsEarlier(text, earlier),
    foreign: foreignScript.test(text),
    service: servicePhrase.test(text),
    modern: !modern && modernThing.test(text),
  };
}
