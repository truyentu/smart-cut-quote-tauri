export type RateLimitFallback = 'allow' | 'deny';

export interface RateLimitResult {
  allowed: boolean;
  kvFailed: boolean;
}

/**
 * Check KV rate-limit counter BEFORE writing so blocked floods never consume
 * Cloudflare Workers Free daily KV.put() quota (1,000 writes/day), and wrap
 * KV operations in try/catch for predictable degradation on quota exhaustion.
 */
export async function consumeRateLimit(
  kv: KVNamespace | undefined,
  key: string,
  limit: number,
  ttlSeconds: number,
  onKvError: RateLimitFallback,
): Promise<RateLimitResult> {
  if (!kv) {
    return { allowed: true, kvFailed: false };
  }
  try {
    const raw = await kv.get(key);
    const parsed = Number.parseInt(raw ?? '0', 10);
    const current = Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    if (current >= limit) {
      return { allowed: false, kvFailed: false };
    }
    await kv.put(key, String(current + 1), { expirationTtl: ttlSeconds });
    return { allowed: true, kvFailed: false };
  } catch {
    return { allowed: onKvError === 'allow', kvFailed: true };
  }
}
