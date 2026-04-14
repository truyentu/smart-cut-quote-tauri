// Database types generated from Supabase schema
// TODO: Generate these automatically with Supabase CLI

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export interface Database {
  public: {
    Tables: {
      workshops: {
        Row: {
          id: string
          subdomain: string
          name: string
          logo_url: string | null
          settings: Json
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          subdomain: string
          name: string
          logo_url?: string | null
          settings?: Json
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          subdomain?: string
          name?: string
          logo_url?: string | null
          settings?: Json
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      web_orders: {
        Row: {
          id: string
          workshop_id: string
          order_number: string
          customer_name: string
          customer_phone: string
          customer_notes: string | null
          referral_code: string | null
          referred_by_phone: string | null
          discount_applied: number
          files: Json
          nesting_result: Json | null
          pricing: Json
          status: string
          synced_to_desktop: boolean
          created_at: string
          reviewed_at: string | null
          approved_at: string | null
          rejected_at: string | null
          rejection_reason: string | null
        }
        Insert: {
          id?: string
          workshop_id: string
          order_number: string
          customer_name: string
          customer_phone: string
          customer_notes?: string | null
          referral_code?: string | null
          referred_by_phone?: string | null
          discount_applied?: number
          files: Json
          nesting_result?: Json | null
          pricing: Json
          status?: string
          synced_to_desktop?: boolean
          created_at?: string
          reviewed_at?: string | null
          approved_at?: string | null
          rejected_at?: string | null
          rejection_reason?: string | null
        }
        Update: {
          id?: string
          workshop_id?: string
          order_number?: string
          customer_name?: string
          customer_phone?: string
          customer_notes?: string | null
          referral_code?: string | null
          referred_by_phone?: string | null
          discount_applied?: number
          files?: Json
          nesting_result?: Json | null
          pricing?: Json
          status?: string
          synced_to_desktop?: boolean
          created_at?: string
          reviewed_at?: string | null
          approved_at?: string | null
          rejected_at?: string | null
          rejection_reason?: string | null
        }
        Relationships: []
      }
      referral_codes: {
        Row: {
          id: string
          workshop_id: string
          code: string
          customer_phone: string
          customer_name: string | null
          total_uses: number
          total_discount_given: number
          created_at: string
          last_used_at: string | null
        }
        Insert: {
          id?: string
          workshop_id: string
          code: string
          customer_phone: string
          customer_name?: string | null
          total_uses?: number
          total_discount_given?: number
          created_at?: string
          last_used_at?: string | null
        }
        Update: {
          id?: string
          workshop_id?: string
          code?: string
          customer_phone?: string
          customer_name?: string | null
          total_uses?: number
          total_discount_given?: number
          created_at?: string
          last_used_at?: string | null
        }
        Relationships: []
      }
      workshop_members: {
        Row: {
          id: string
          workshop_id: string
          user_id: string
          role: string
          invited_by: string | null
          invited_at: string | null
          joined_at: string
          is_active: boolean
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          workshop_id: string
          user_id: string
          role?: string
          invited_by?: string | null
          invited_at?: string | null
          joined_at?: string
          is_active?: boolean
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          workshop_id?: string
          user_id?: string
          role?: string
          invited_by?: string | null
          invited_at?: string | null
          joined_at?: string
          is_active?: boolean
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      workshop_quotes: {
        Row: {
          id: string
          workshop_id: string
          quote_number: string | null
          status: string
          data: Json
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          workshop_id: string
          quote_number?: string | null
          status?: string
          data?: Json
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          workshop_id?: string
          quote_number?: string | null
          status?: string
          data?: Json
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      workshop_settings: {
        Row: {
          id: string
          workshop_id: string
          key: string
          value: string
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          workshop_id: string
          key: string
          value: string
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          workshop_id?: string
          key?: string
          value?: string
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      sync_logs: {
        Row: {
          id: string
          workshop_id: string
          desktop_device_id: string
          last_sync_at: string
          orders_synced: number
          app_version: string | null
          os_info: string | null
        }
        Insert: {
          id?: string
          workshop_id: string
          desktop_device_id: string
          last_sync_at?: string
          orders_synced?: number
          app_version?: string | null
          os_info?: string | null
        }
        Update: {
          id?: string
          workshop_id?: string
          desktop_device_id?: string
          last_sync_at?: string
          orders_synced?: number
          app_version?: string | null
          os_info?: string | null
        }
        Relationships: []
      }
      material_stock: {
        Row: {
          id: string
          workshop_id: string
          name: string
          grade: string
          thickness: number
          sheet_width: number
          sheet_max_length: number
          price_per_kg: number | null
          density: number | null
          quantity_in_stock: number
          min_quantity: number
          cutting_speed: number | null
          pierce_time: number | null
          pierce_cost: number | null
          cut_price_per_meter: number | null
          is_active: boolean
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          workshop_id: string
          name: string
          grade: string
          thickness: number
          sheet_width?: number
          sheet_max_length?: number
          price_per_kg?: number | null
          density?: number | null
          quantity_in_stock?: number
          min_quantity?: number
          cutting_speed?: number | null
          pierce_time?: number | null
          pierce_cost?: number | null
          cut_price_per_meter?: number | null
          is_active?: boolean
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          workshop_id?: string
          name?: string
          grade?: string
          thickness?: number
          sheet_width?: number
          sheet_max_length?: number
          price_per_kg?: number | null
          density?: number | null
          quantity_in_stock?: number
          min_quantity?: number
          cutting_speed?: number | null
          pierce_time?: number | null
          pierce_cost?: number | null
          cut_price_per_meter?: number | null
          is_active?: boolean
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      machines: {
        Row: {
          id: string
          workshop_id: string
          name: string
          hourly_rate: number
          max_sheet_width: number | null
          max_sheet_length: number | null
          power_kw: number | null
          is_active: boolean
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          workshop_id: string
          name: string
          hourly_rate: number
          max_sheet_width?: number | null
          max_sheet_length?: number | null
          power_kw?: number | null
          is_active?: boolean
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          workshop_id?: string
          name?: string
          hourly_rate?: number
          max_sheet_width?: number | null
          max_sheet_length?: number | null
          power_kw?: number | null
          is_active?: boolean
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      operations: {
        Row: {
          id: string
          workshop_id: string
          name: string
          cost_type: string
          cost: number
          time_minutes: number | null
          description: string | null
          is_active: boolean
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          workshop_id: string
          name: string
          cost_type: string
          cost: number
          time_minutes?: number | null
          description?: string | null
          is_active?: boolean
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          workshop_id?: string
          name?: string
          cost_type?: string
          cost?: number
          time_minutes?: number | null
          description?: string | null
          is_active?: boolean
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      workshop_clients: {
        Row: {
          row_id: string
          id: string
          workshop_id: string
          company_name: string
          phone: string | null
          email: string | null
          business_no: string | null
          billing_address_line1: string | null
          billing_address_line2: string | null
          billing_city: string | null
          billing_state: string | null
          billing_zip: string | null
          billing_country: string | null
          shipping_address_line1: string | null
          shipping_address_line2: string | null
          shipping_city: string | null
          shipping_state: string | null
          shipping_zip: string | null
          shipping_country: string | null
          additional_price_markup: number | null
          additional_material_markup: number | null
          quote_prefix: string | null
          is_active: boolean
          created_at: string
          updated_at: string
        }
        Insert: {
          row_id?: string
          id: string
          workshop_id: string
          company_name: string
          phone?: string | null
          email?: string | null
          business_no?: string | null
          billing_address_line1?: string | null
          billing_address_line2?: string | null
          billing_city?: string | null
          billing_state?: string | null
          billing_zip?: string | null
          billing_country?: string | null
          shipping_address_line1?: string | null
          shipping_address_line2?: string | null
          shipping_city?: string | null
          shipping_state?: string | null
          shipping_zip?: string | null
          shipping_country?: string | null
          additional_price_markup?: number | null
          additional_material_markup?: number | null
          quote_prefix?: string | null
          is_active?: boolean
          created_at?: string
          updated_at?: string
        }
        Update: {
          row_id?: string
          id?: string
          workshop_id?: string
          company_name?: string
          phone?: string | null
          email?: string | null
          business_no?: string | null
          billing_address_line1?: string | null
          billing_address_line2?: string | null
          billing_city?: string | null
          billing_state?: string | null
          billing_zip?: string | null
          billing_country?: string | null
          shipping_address_line1?: string | null
          shipping_address_line2?: string | null
          shipping_city?: string | null
          shipping_state?: string | null
          shipping_zip?: string | null
          shipping_country?: string | null
          additional_price_markup?: number | null
          additional_material_markup?: number | null
          quote_prefix?: string | null
          is_active?: boolean
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      workshop_company_info: {
        Row: {
          id: string
          workshop_id: string
          company_name: string | null
          logo_url: string | null
          phone: string | null
          email: string | null
          address_line1: string | null
          address_line2: string | null
          city: string | null
          state: string | null
          zip: string | null
          country: string | null
          tax_id: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          workshop_id: string
          company_name?: string | null
          logo_url?: string | null
          phone?: string | null
          email?: string | null
          address_line1?: string | null
          address_line2?: string | null
          city?: string | null
          state?: string | null
          zip?: string | null
          country?: string | null
          tax_id?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          workshop_id?: string
          company_name?: string | null
          logo_url?: string | null
          phone?: string | null
          email?: string | null
          address_line1?: string | null
          address_line2?: string | null
          city?: string | null
          state?: string | null
          zip?: string | null
          country?: string | null
          tax_id?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      v_pending_orders_for_sync: {
        Row: {
          id: string
          workshop_id: string
          order_number: string
          customer_name: string
          customer_phone: string
          created_at: string
          status: string
          total_amount: number
        }
        Relationships: []
      }
      v_top_referrers: {
        Row: {
          workshop_id: string
          customer_name: string | null
          customer_phone: string
          code: string
          total_uses: number
          total_discount_given: number
          created_at: string
        }
        Relationships: []
      }
      v_workshop_stats: {
        Row: {
          workshop_id: string
          workshop_name: string
          subdomain: string
          total_orders: number
          pending_orders: number
          approved_orders: number
          total_revenue: number
          total_referral_codes: number
          total_referral_uses: number
        }
        Relationships: []
      }
    }
    Functions: {
      generate_order_number: {
        Args: { p_workshop_id: string }
        Returns: string
      }
      generate_referral_code: {
        Args: { p_workshop_id: string; p_customer_name: string }
        Returns: string
      }
      validate_referral_code: {
        Args: { p_workshop_id: string; p_code: string }
        Returns: {
          is_valid: boolean
          discount_percentage: number
          customer_name: string
        }[]
      }
      update_referral_usage: {
        Args: { p_code: string; p_discount_amount: number }
        Returns: void
      }
      get_user_workshops: {
        Args: Record<string, never>
        Returns: {
          workshop_id: string
          workshop_name: string
          subdomain: string
          role: string
          joined_at: string
        }[]
      }
      get_workshop_by_subdomain: {
        Args: { p_subdomain: string }
        Returns: {
          workshop_id: string
          workshop_name: string
          subdomain: string
          role: string
        }[]
      }
      generate_quote_number: {
        Args: { p_workshop_id: string }
        Returns: string
      }
      ws_search_clients_by_phone: {
        Args: { p_workshop_id: string; p_phone: string }
        Returns: {
          row_id: string
          id: string
          workshop_id: string
          company_name: string
          phone: string | null
          email: string | null
          business_no: string | null
          quote_prefix: string | null
          is_active: boolean
        }[]
      }
    }
  }
}
