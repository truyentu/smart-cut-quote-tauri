/**
 * API Route: Sync Orders for Desktop App
 * GET /api/orders/sync?workshopId=xxx&since=2024-01-01T00:00:00Z
 */

import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase/client';

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const workshopId = searchParams.get('workshopId');
    const since = searchParams.get('since');

    if (!workshopId) {
      return NextResponse.json(
        { error: 'workshopId is required' },
        { status: 400 }
      );
    }

    const supabase = createServerSupabaseClient();

    // Build query
    let query = supabase
      .from('web_orders' as any)
      .select('*')
      .eq('workshop_id', workshopId)
      .eq('synced_to_desktop', false)
      .order('created_at', { ascending: true });

    // Filter by timestamp if provided
    if (since) {
      query = query.gte('created_at', since);
    }

    const { data: orders, error } = await query;

    if (error) {
      console.error('Supabase error:', error);
      throw new Error('Failed to fetch orders');
    }

    // Return orders
    return NextResponse.json({
      success: true,
      orders: orders || [],
      count: orders?.length || 0,
    });
  } catch (error: any) {
    console.error('API error:', error);
    return NextResponse.json(
      { error: 'Internal server error', message: error.message },
      { status: 500 }
    );
  }
}

/**
 * Mark orders as synced
 * POST /api/orders/sync
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { orderIds } = body;

    if (!orderIds || !Array.isArray(orderIds)) {
      return NextResponse.json(
        { error: 'orderIds array is required' },
        { status: 400 }
      );
    }

    const supabase = createServerSupabaseClient();

    // Mark as synced
    const { error } = await (supabase as any)
      .from('web_orders')
      .update({ synced_to_desktop: true })
      .in('id', orderIds);

    if (error) {
      console.error('Supabase error:', error);
      throw new Error('Failed to update orders');
    }

    return NextResponse.json({
      success: true,
      updated: orderIds.length,
    });
  } catch (error: any) {
    console.error('API error:', error);
    return NextResponse.json(
      { error: 'Internal server error', message: error.message },
      { status: 500 }
    );
  }
}
