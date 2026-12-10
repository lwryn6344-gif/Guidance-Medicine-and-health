import type { UIStrings } from '../data/languages';

export class FriendlyApiError extends Error {
  code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
  }
}

export function isOverloadedOrRawError(raw: string): boolean {
  const lower = raw.toLowerCase();
  return (
    lower.includes('503') ||
    lower.includes('429') ||
    lower.includes('502') ||
    lower.includes('504') ||
    lower.includes('service_overloaded') ||
    lower.includes('unavailable') ||
    lower.includes('overloaded') ||
    lower.includes('high demand') ||
    lower.includes('resource_exhausted') ||
    lower.includes('rate limit') ||
    lower.includes('rate_limit') ||
    lower.includes('too many requests') ||
    lower.includes('quota') ||
    lower.includes('unable to complete') ||
    lower.includes('تعذر إتمام') ||
    lower.includes('لا يمكن إكمال') ||
    lower.includes('{"') ||
    lower.includes('error":') ||
    lower.includes('"code"')
  );
}

export function formatFriendlyApiError(err: unknown, t: UIStrings): string {
  if (err instanceof FriendlyApiError && err.code === 'SERVICE_OVERLOADED') {
    return t.serviceOverloadedError;
  }
  const msg = err instanceof Error ? err.message : String(err || '');
  if (!msg || isOverloadedOrRawError(msg)) {
    return t.serviceOverloadedError;
  }
  return t.genericAiError;
}

const CLIENT_RETRY_DELAY_MS = 2000;
const MAX_CLIENT_RETRIES = 2;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function postGeminiJson<T>(
  url: string,
  body: unknown,
  t: UIStrings,
  options?: {
    onRetry?: (attempt: number) => void;
  }
): Promise<T> {
  let lastError: unknown;

  for (let attempt = 0; attempt <= MAX_CLIENT_RETRIES; attempt++) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      let data: Record<string, unknown> = {};
      try {
        data = (await res.json()) as Record<string, unknown>;
      } catch {
        throw new FriendlyApiError(t.serviceOverloadedError, 'SERVICE_OVERLOADED');
      }

      if (!res.ok) {
        const code = typeof data.code === 'string' ? data.code : undefined;
        const rawMsg = typeof data.error === 'string' ? data.error : '';
        const isRetryable =
          res.status === 429 ||
          res.status === 503 ||
          res.status === 502 ||
          res.status === 504 ||
          res.status === 500 ||
          code === 'SERVICE_OVERLOADED' ||
          code === 'INTERNAL_ERROR' ||
          isOverloadedOrRawError(rawMsg);

        if (isRetryable && attempt < MAX_CLIENT_RETRIES) {
          options?.onRetry?.(attempt + 1);
          await sleep(CLIENT_RETRY_DELAY_MS);
          continue;
        }

        if (isRetryable || !rawMsg) {
          throw new FriendlyApiError(t.serviceOverloadedError, 'SERVICE_OVERLOADED');
        }
        throw new FriendlyApiError(rawMsg, code);
      }

      return data as T;
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err || '');
      const isRetryable =
        (err instanceof FriendlyApiError && err.code === 'SERVICE_OVERLOADED') ||
        err instanceof TypeError ||
        isOverloadedOrRawError(msg);

      if (isRetryable && attempt < MAX_CLIENT_RETRIES && navigator.onLine) {
        options?.onRetry?.(attempt + 1);
        await sleep(CLIENT_RETRY_DELAY_MS);
        continue;
      }

      if (err instanceof FriendlyApiError) {
        throw err;
      }
      throw new FriendlyApiError(formatFriendlyApiError(err, t), 'SERVICE_OVERLOADED');
    }
  }

  throw lastError instanceof FriendlyApiError
    ? lastError
    : new FriendlyApiError(t.serviceOverloadedError, 'SERVICE_OVERLOADED');
}
