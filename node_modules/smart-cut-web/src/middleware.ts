/**
 * Next.js Middleware for Subdomain Routing + Auth Guard
 *
 * - Extracts subdomain from hostname (e.g., xuong1.giaconglaser.vn -> "xuong1")
 * - Checks Supabase auth session via @supabase/ssr
 * - Redirects to /login if not authenticated (except public paths)
 * - Passes x-workshop-subdomain header to pages/API routes
 */

import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseMiddlewareClient } from '@/lib/supabase/middleware';

// Paths that don't require authentication
const PUBLIC_PATHS = ['/login', '/register', '/api/orders', '/api/referral', '/api/workshop/settings'];

export async function middleware(request: NextRequest) {
  const response = NextResponse.next();

  // DEV MODE: Skip auth entirely for local testing
  if (process.env.NEXT_PUBLIC_DEV_SKIP_AUTH === 'true') {
    const { pathname } = request.nextUrl;

    // Redirect landing page to dashboard, customer quote page to parts
    if (pathname === '/') {
      return NextResponse.redirect(new URL('/dashboard', request.url));
    }
    if (pathname.startsWith('/quote')) {
      return NextResponse.redirect(new URL('/parts', request.url));
    }

    response.headers.set('x-workshop-subdomain', 'demo');
    return response;
  }

  // Extract subdomain
  // Supports:
  // - xuong1.giaconglaser.vn -> xuong1
  // - xuong1.localhost:3000 -> xuong1
  // - localhost:3000 -> demo (default)
  const hostname = request.headers.get('host') || '';
  const parts = hostname.split('.');

  let subdomain: string | null = null;

  // Check if it's a subdomain (more than 2 parts for production, or localhost with subdomain)
  if (parts.length >= 3) {
    // Production: xuong1.giaconglaser.vn
    subdomain = parts[0];
  } else if (parts.length === 2 && parts[0] !== 'localhost') {
    // Local with subdomain: xuong1.localhost
    subdomain = parts[0];
  }

  // Development: check x-dev-subdomain header
  if (!subdomain && process.env.NODE_ENV === 'development') {
    const devSubdomain = request.headers.get('x-dev-subdomain');
    if (devSubdomain) subdomain = devSubdomain;
  }

  // Skip for localhost without subdomain (use demo)
  if (!subdomain && hostname.includes('localhost')) {
    subdomain = 'demo';
  }

  // Add subdomain to headers (accessible in pages/API routes)
  if (subdomain) {
    response.headers.set('x-workshop-subdomain', subdomain);
  }

  // Check if path is public
  const { pathname } = request.nextUrl;
  const isPublicPath = PUBLIC_PATHS.some((p) => pathname.startsWith(p));

  if (isPublicPath) {
    return response;
  }

  // Auth check using @supabase/ssr
  const supabase = createSupabaseMiddlewareClient(request, response);
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('redirect', pathname);
    return NextResponse.redirect(loginUrl);
  }

  return response;
}

// Configure which routes to run middleware on
export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - public folder files
     */
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
