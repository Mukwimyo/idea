import type { LLMConnectionConfig } from './config.js';
import { LLMError } from './errors.js';
import { requestJson } from './transport.js';

export interface EmbeddingProvider {
  embed(texts: string[]): Promise<number[][]>;
}

export class OpenAICompatibleEmbeddingProvider implements EmbeddingProvider {
  constructor(
    private readonly config: LLMConnectionConfig & { model: string },
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async embed(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    const result = (await requestJson(
      this.config,
      this.fetchImpl,
      '/embeddings',
      { method: 'POST', body: JSON.stringify({ model: this.config.model, input: texts }) },
      this.config.timeoutMs,
    )) as { data?: unknown } | null;
    if (!Array.isArray(result?.data) || result.data.length !== texts.length) {
      throw new LLMError('invalid_response', 'LLM 응답의 임베딩 개수가 입력과 다릅니다.');
    }
    const vectors = new Map<number, number[]>();
    let dimensions: number | undefined;
    for (const item of result.data as ({ index?: unknown; embedding?: unknown } | null)[]) {
      const index = item?.index;
      const vector = item?.embedding;
      if (
        typeof index !== 'number' ||
        !Number.isInteger(index) ||
        index < 0 ||
        index >= texts.length ||
        vectors.has(index) ||
        !Array.isArray(vector) ||
        vector.length === 0 ||
        (dimensions !== undefined && vector.length !== dimensions) ||
        !vector.every((value: unknown) => typeof value === 'number' && Number.isFinite(value))
      ) {
        throw new LLMError('invalid_response', 'LLM 응답에 유효하지 않은 임베딩이 있습니다.');
      }
      dimensions = vector.length;
      vectors.set(index, vector);
    }
    return [...vectors.entries()].sort(([a], [b]) => a - b).map(([, vector]) => vector);
  }
}
