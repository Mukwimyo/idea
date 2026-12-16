export type LLMErrorKind =
  'invalid_request' | 'network' | 'timeout' | 'aborted' | 'http' | 'invalid_response';

export class LLMError extends Error {
  readonly kind: LLMErrorKind;
  declare readonly status?: number;
  readonly retryable: boolean;

  constructor(kind: LLMErrorKind, message: string, options?: ErrorOptions & { status?: number }) {
    super(message, options);
    this.name = 'LLMError';
    this.kind = kind;

    const status = kind === 'http' ? options?.status : undefined;
    if (status !== undefined) this.status = status;
    this.retryable =
      kind === 'network' ||
      kind === 'timeout' ||
      status === 408 ||
      status === 429 ||
      (status !== undefined && status >= 500 && status < 600);
  }
}
