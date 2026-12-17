type PendingEntry = { fingerprint: string; key: string };

const pendingKeys = new Map<string, PendingEntry>();

export type IdempotencyKeyGenerator = () => string;

function defaultKey(scope: string): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  if (uuid) return `${scope}:${uuid}`;
  return `${scope}:${Date.now()}:${Math.random().toString(36).slice(2, 10)}`;
}

function requestFingerprint(body: unknown): string {
  return JSON.stringify(body) ?? "undefined";
}

/**
 * Returns the same key while a request with the same payload is pending/ambiguous,
 * and a new key for a different payload or after the previous request was resolved.
 */
export function getPendingIdempotencyKey(
  scope: string,
  body: unknown,
  generate: IdempotencyKeyGenerator = () => defaultKey(scope),
): string {
  const fingerprint = requestFingerprint(body);
  const pending = pendingKeys.get(scope);
  if (pending && pending.fingerprint === fingerprint) {
    return pending.key;
  }
  const key = generate();
  pendingKeys.set(scope, { fingerprint, key });
  return key;
}

export function clearPendingIdempotencyKey(scope: string): void {
  pendingKeys.delete(scope);
}

/**
 * Network errors and 5xx leave the outcome unknown, so the retry must reuse the key.
 * 409 TRANSACTION_CONFLICT explicitly asks for a retry with the same Idempotency-Key.
 * Any other HTTP error (4xx validation/business rule) means the operation was not applied.
 */
export function isAmbiguousRequestError(err: unknown): boolean {
  if (!err || typeof err !== "object") return true;
  const candidate = err as { status?: unknown; code?: unknown };
  if (typeof candidate.status !== "number") return true;
  if (candidate.status >= 500) return true;
  return candidate.status === 409 && candidate.code === "TRANSACTION_CONFLICT";
}

export async function runIdempotent<T>(
  scope: string,
  body: unknown,
  send: (key: string) => Promise<T>,
  generate?: IdempotencyKeyGenerator,
): Promise<T> {
  const key = getPendingIdempotencyKey(scope, body, generate);
  try {
    const result = await send(key);
    clearPendingIdempotencyKey(scope);
    return result;
  } catch (err) {
    if (!isAmbiguousRequestError(err)) {
      clearPendingIdempotencyKey(scope);
    }
    throw err;
  }
}
