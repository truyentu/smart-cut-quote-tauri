/**
 * Utility to get subdomain from request headers
 * Used in pages and API routes
 */

/**
 * Get subdomain from window.location (Client Component)
 */
export function getSubdomainClient(): string | null {
  if (typeof window === 'undefined') {
    return null;
  }

  const hostname = window.location.hostname;
  const parts = hostname.split('.');

  // Production: xuong1.giaconglaser.vn
  if (parts.length >= 3) {
    return parts[0];
  }

  // Local: xuong1.localhost
  if (parts.length === 2 && parts[0] !== 'localhost') {
    return parts[0];
  }

  // Localhost without subdomain → demo
  if (hostname.includes('localhost')) {
    return 'demo';
  }

  return null;
}

/**
 * Build subdomain URL
 */
export function buildSubdomainUrl(
  subdomain: string,
  path: string = ''
): string {
  if (typeof window === 'undefined') {
    return path;
  }

  const hostname = window.location.hostname;
  const protocol = window.location.protocol;
  const port = window.location.port;

  // Localhost
  if (hostname.includes('localhost')) {
    const portStr = port ? `:${port}` : '';
    return `${protocol}//${subdomain}.localhost${portStr}${path}`;
  }

  // Production (assume .giaconglaser.vn or similar)
  const baseDomain = hostname.split('.').slice(-2).join('.');
  return `${protocol}//${subdomain}.${baseDomain}${path}`;
}
