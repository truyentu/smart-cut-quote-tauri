/**
 * API Route: Create Web Order
 * POST /api/orders/create
 */

import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase/client';

// Request body type
interface CreateOrderRequest {
  workshopId: string;
  customerName: string;
  customerPhone: string;
  customerNotes?: string;
  files: any[];
  nestingResult: any;
  pricing: any;
  referralCode?: string;
}

export async function POST(request: NextRequest) {
  try {
    const body: CreateOrderRequest = await request.json();

    // Validate required fields
    if (!body.workshopId || !body.customerName || !body.customerPhone) {
      return NextResponse.json(
        { error: 'Missing required fields' },
        { status: 400 }
      );
    }

    // Validate phone format (Vietnam: 0XXXXXXXXX)
    const phoneRegex = /^0[0-9]{9,10}$/;
    if (!phoneRegex.test(body.customerPhone)) {
      return NextResponse.json(
        { error: 'Invalid phone number format' },
        { status: 400 }
      );
    }

    const supabase = createServerSupabaseClient();

    // 1. Generate order number
    const { data: orderNumber, error: funcError } = await supabase.rpc(
      'generate_order_number' as any,
      { p_workshop_id: body.workshopId } as any
    );

    if (funcError) {
      console.error('Error generating order number:', funcError);
      throw new Error('Failed to generate order number');
    }

    // 2. Process referral if provided
    let referredByPhone = null;
    let discountApplied = 0;

    if (body.referralCode) {
      // Validate referral code
      const { data: referralData, error: refError } = await supabase.rpc(
        'validate_referral_code' as any,
        {
          p_workshop_id: body.workshopId,
          p_code: body.referralCode.toUpperCase(),
        } as any
      );

      if (!refError && referralData && (referralData as any).length > 0) {
        const referral = (referralData as any)[0];
        if (referral.is_valid) {
          // Calculate discount
          discountApplied =
            (body.pricing.total * referral.discount_percentage) / 100;

          // Get referrer phone from referral_codes table
          const { data: refCode } = await supabase
            .from('referral_codes' as any)
            .select('customer_phone')
            .eq('code', body.referralCode.toUpperCase())
            .single();

          if (refCode) {
            referredByPhone = (refCode as any).customer_phone;
          }
        }
      }
    }

    // 3. Create order
    const { data: order, error: insertError } = await supabase
      .from('web_orders' as any)
      .insert({
        workshop_id: body.workshopId,
        order_number: orderNumber,
        customer_name: body.customerName,
        customer_phone: body.customerPhone,
        customer_notes: body.customerNotes || null,
        referral_code: body.referralCode?.toUpperCase() || null,
        referred_by_phone: referredByPhone,
        discount_applied: discountApplied,
        files: body.files,
        nesting_result: body.nestingResult,
        pricing: body.pricing,
        status: 'pending',
        synced_to_desktop: false,
      } as any)
      .select()
      .single();

    if (insertError) {
      console.error('Error creating order:', insertError);
      throw new Error('Failed to create order');
    }

    // 4. Update referral usage if applicable
    if (body.referralCode && discountApplied > 0) {
      await supabase.rpc('update_referral_usage' as any, {
        p_code: body.referralCode.toUpperCase(),
        p_discount_amount: discountApplied,
      } as any);
    }

    // 5. Create or update referral code for this customer
    const newReferralCode = await supabase.rpc('generate_referral_code' as any, {
      p_workshop_id: body.workshopId,
      p_customer_name: body.customerName,
    } as any);

    if (!newReferralCode.error) {
      await supabase
        .from('referral_codes' as any)
        .upsert({
          workshop_id: body.workshopId,
          code: newReferralCode.data,
          customer_phone: body.customerPhone,
          customer_name: body.customerName,
        } as any)
        .select();
    }

    // Return success
    return NextResponse.json({
      success: true,
      order: {
        id: (order as any).id,
        orderNumber: (order as any).order_number,
        status: (order as any).status,
        createdAt: (order as any).created_at,
      },
      referralCode: newReferralCode.data || null,
    });
  } catch (error: any) {
    console.error('API error:', error);
    return NextResponse.json(
      { error: 'Internal server error', message: error.message },
      { status: 500 }
    );
  }
}
