const DEFAULT_LEASE_SECONDS = 7 * 24 * 60 * 60;

export type LeaseEnv = {
  LEASE_SECONDS?: string;
};

export function leaseSeconds(env: LeaseEnv): number {
  const parsed = env.LEASE_SECONDS ? Number.parseInt(env.LEASE_SECONDS, 10) : NaN;
  if (Number.isFinite(parsed) && parsed > 0) {
    return parsed;
  }
  return DEFAULT_LEASE_SECONDS;
}

export function computeLeaseExpiry(now: number, licenseExpiresAt: number, env: LeaseEnv): number {
  return Math.min(now + leaseSeconds(env), licenseExpiresAt);
}
