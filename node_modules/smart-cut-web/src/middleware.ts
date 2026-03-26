/**
 * Next.js Middleware for Subdomain Routing
 *
 * Extracts subdomain from hostname and makes it available to pages/API routes
 * Example: xuong1.giaconglaser.vn → subdomain = "xuong1"
 */

import { NextRequest, NextResponse } from 'next/server';

export function middleware(request: NextRequest) {
  const hostname = request.headers.get('host') || '';

  // Extract subdomain
  // Supports:
  // - xuong1.giaconglaser.vn → xuong1
  // - xuong1.localhost:3000 → xuong1
  // - localhost:3000 → null (default/demo)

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

  // Skip for localhost without subdomain (use demo)
  if (!subdomain && hostname.includes('localhost')) {
    subdomain = 'demo';
  }

  // Clone response
  const response = NextResponse.next();

  // Add subdomain to headers (accessible in pages/API routes)
  if (subdomain) {
    response.headers.set('x-workshop-subdomain', subdomain);
  }

  // Optional: Redirect to 404 if workshop not found
  // (Can be done in pages instead)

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
