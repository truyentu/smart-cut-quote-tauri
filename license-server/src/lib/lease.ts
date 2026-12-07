const DEFAULT_LEASE_SECONDS = 7 * 24 * 60 * 60;
export const EARLY_ACCESS_LEASE_SECONDS = 30 * 24 * 60 * 60;

export type LeaseEnv = {
  LEASE_SECONDS?: string;
  EARLY_ACCESS_LEASE_SECONDS?: string;
};

export function leaseSeconds(env: LeaseEnv, plan?: string): number {
  if ((plan || '').toLowerCase() === 'early_access') {
    const earlyParsed = env.EARLY_ACCESS_LEASE_SECONDS
      ? Number.parseInt(env.EARLY_ACCESS_LEASE_SECONDS, 10)
      : NaN;
    if (Number.isFinite(earlyParsed) && earlyParsed > 0) {
      return earlyParsed;
    }
    return EARLY_ACCESS_LEASE_SECONDS;
  }
  const parsed = env.LEASE_SECONDS ? Number.parseInt(env.LEASE_SECONDS, 10) : NaN;
  if (Number.isFinite(parsed) && parsed > 0) {
    return parsed;
  }
  return DEFAULT_LEASE_SECONDS;
}

export function computeLeaseExpiry(
  now: number,
  licenseExpiresAt: number,
  env: LeaseEnv,
  plan?: string,
): number {
  return Math.min(now + leaseSeconds(env, plan), licenseExpiresAt);
}
