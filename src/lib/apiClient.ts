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
    lower.includes('service_overloaded') ||
    lower.includes('unavailable') ||
    lower.includes('overloaded') ||
    lower.includes('high demand') ||
    lower.includes('resource_exhausted') ||
    lower.includes('429') ||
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

export async function postGeminiJson<T>(
  url: string,
  body: unknown,
  t: UIStrings
): Promise<T> {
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
    if (res.status === 503 || res.status === 429 || code === 'SERVICE_OVERLOADED') {
      throw new FriendlyApiError(t.serviceOverloadedError, 'SERVICE_OVERLOADED');
    }
    const rawMsg = typeof data.error === 'string' ? data.error : '';
    if (!rawMsg || isOverloadedOrRawError(rawMsg)) {
      throw new FriendlyApiError(t.serviceOverloadedError, 'SERVICE_OVERLOADED');
    }
    throw new FriendlyApiError(rawMsg, code);
  }

  return data as T;
}
