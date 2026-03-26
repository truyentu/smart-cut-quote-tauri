/**
 * API Route: Get Workshop Settings
 * GET /api/workshop/settings?subdomain=xuong1
 */

import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase/client';

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const subdomain = searchParams.get('subdomain');

    if (!subdomain) {
      return NextResponse.json(
        { error: 'Subdomain is required' },
        { status: 400 }
      );
    }

    // Create server-side Supabase client
    const supabase = createServerSupabaseClient();

    console.log('[API] Querying workshop with subdomain:', subdomain);

    // Query workshop by subdomain with timeout
    const queryPromise = supabase
      .from('workshops')
      .select('*')
      .eq('subdomain', subdomain.toLowerCase())
      .single();

    // Add 10 second timeout
    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('Query timeout after 10s')), 10000)
    );

    const { data: workshop, error } = await Promise.race([
      queryPromise,
      timeoutPromise,
    ]).catch((err) => {
      console.error('[API] Query failed:', err);
      return { data: null, error: err };
    }) as any;

    if (error) {
      console.error('Supabase error:', error);
      return NextResponse.json(
        { error: 'Workshop not found' },
        { status: 404 }
      );
    }

    if (!workshop) {
      return NextResponse.json(
        { error: 'Workshop not found' },
        { status: 404 }
      );
    }

    // Return workshop settings
    return NextResponse.json({
      success: true,
      workshop: {
        id: workshop.id,
        subdomain: workshop.subdomain,
        name: workshop.name,
        logo_url: workshop.logo_url,
        settings: workshop.settings,
      },
    });
  } catch (error: any) {
    console.error('API error:', error);
    return NextResponse.json(
      { error: 'Internal server error', message: error.message },
      { status: 500 }
    );
  }
}
