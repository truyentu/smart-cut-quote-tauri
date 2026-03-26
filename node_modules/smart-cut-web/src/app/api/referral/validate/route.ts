/**
 * API Route: Validate Referral Code
 * POST /api/referral/validate
 */

import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase/client';

interface ValidateRequest {
  code: string;
  workshopId: string;
}

export async function POST(request: NextRequest) {
  try {
    const body: ValidateRequest = await request.json();

    if (!body.code || !body.workshopId) {
      return NextResponse.json(
        { error: 'Code and workshopId are required' },
        { status: 400 }
      );
    }

    const supabase = createServerSupabaseClient();

    // Validate referral code using database function
    const { data, error } = await supabase.rpc('validate_referral_code' as any, {
      p_workshop_id: body.workshopId,
      p_code: body.code.toUpperCase(),
    } as any);

    if (error) {
      console.error('Supabase error:', error);
      throw new Error('Failed to validate referral code');
    }

    // Check if valid
    if (data && (data as any).length > 0) {
      const result = (data as any)[0];

      if (result.is_valid) {
        return NextResponse.json({
          success: true,
          valid: true,
          discountPercentage: result.discount_percentage,
          customerName: result.customer_name,
          message: `Mã giới thiệu hợp lệ! Bạn được giảm ${result.discount_percentage}%`,
        });
      }
    }

    // Invalid code
    return NextResponse.json({
      success: true,
      valid: false,
      discountPercentage: 0,
      message: 'Mã giới thiệu không hợp lệ',
    });
  } catch (error: any) {
    console.error('API error:', error);
    return NextResponse.json(
      { error: 'Internal server error', message: error.message },
      { status: 500 }
    );
  }
}
