export interface WorkshopClient {
  row_id?: string;
  id: string;
  workshop_id?: string;
  company_name: string;
  phone?: string;
  email?: string;
  business_no?: string;
  billing_address_line1?: string;
  billing_address_line2?: string;
  billing_city?: string;
  billing_state?: string;
  billing_zip?: string;
  billing_country?: string;
  shipping_address_line1?: string;
  shipping_address_line2?: string;
  shipping_city?: string;
  shipping_state?: string;
  shipping_zip?: string;
  shipping_country?: string;
  additional_price_markup?: number;
  additional_material_markup?: number;
  quote_prefix?: string;
  is_active?: boolean;
  created_at?: string;
  updated_at?: string;
}

export type CreateClientData = Omit<
  WorkshopClient,
  'row_id' | 'id' | 'workshop_id' | 'created_at' | 'updated_at' | 'is_active'
>;

export type UpdateClientData = Partial<CreateClientData>;
