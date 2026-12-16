export interface PersonaProfile {
  name: string;
  aliases?: string[];
  summary: string;
  region: string;
  affiliations: string[];
  personality: string;
  speechStyle: string;
  background: string;
  interests?: string[];
  relationships?: { slug: string; description: string }[];
  exampleLines?: string[];
}
