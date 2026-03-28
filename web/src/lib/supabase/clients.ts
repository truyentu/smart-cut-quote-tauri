import { supabase } from './client';
import type { WorkshopClient, CreateClientData, UpdateClientData } from '../types/client';

/** Search clients by name (ilike) or phone (RPC) */
export async function searchClients(
  workshopId: string,
  query: string
): Promise<WorkshopClient[]> {
  if (!query.trim()) return [];

  // Check if query looks like a phone number
  const isPhoneQuery = /^[\d+\-\s()]+$/.test(query.trim());

  if (isPhoneQuery) {
    // Use RPC for phone search
    const { data, error } = await supabase.rpc('ws_search_clients_by_phone', {
      p_workshop_id: workshopId,
      p_phone: query.trim(),
    });
    if (error) throw error;
    return (data || []) as WorkshopClient[];
  }

  // Name search with ilike
  const { data, error } = await supabase
    .from('workshop_clients')
    .select('*')
    .eq('workshop_id', workshopId)
    .eq('is_active', true)
    .ilike('company_name', `%${query.trim()}%`)
    .order('company_name')
    .limit(20);

  if (error) throw error;
  return (data || []) as WorkshopClient[];
}

/** List all active clients */
export async function getClients(workshopId: string): Promise<WorkshopClient[]> {
  const { data, error } = await supabase
    .from('workshop_clients')
    .select('*')
    .eq('workshop_id', workshopId)
    .eq('is_active', true)
    .order('company_name');

  if (error) throw error;
  return (data || []) as WorkshopClient[];
}

/** Get single client by row_id */
export async function getClient(
  workshopId: string,
  clientRowId: string
): Promise<WorkshopClient | null> {
  const { data, error } = await supabase
    .from('workshop_clients')
    .select('*')
    .eq('workshop_id', workshopId)
    .eq('row_id', clientRowId)
    .single();

  if (error) {
    if (error.code === 'PGRST116') return null; // Not found
    throw error;
  }
  return data as WorkshopClient;
}

/** Create a new client */
export async function createClient(
  workshopId: string,
  clientData: CreateClientData
): Promise<WorkshopClient> {
  // Generate a simple client ID
  const clientId = `C-${Date.now().toString(36).toUpperCase()}`;

  const { data, error } = await supabase
    .from('workshop_clients')
    .insert({
      workshop_id: workshopId,
      id: clientId,
      ...clientData,
      is_active: true,
    })
    .select('*')
    .single();

  if (error) throw error;
  return data as WorkshopClient;
}

/** Update an existing client */
export async function updateClient(
  workshopId: string,
  clientRowId: string,
  updates: UpdateClientData
): Promise<WorkshopClient> {
  const { data, error } = await supabase
    .from('workshop_clients')
    .update({ ...updates, updated_at: new Date().toISOString() })
    .eq('workshop_id', workshopId)
    .eq('row_id', clientRowId)
    .select('*')
    .single();

  if (error) throw error;
  return data as WorkshopClient;
}

/** Soft delete a client (set is_active = false) */
export async function deleteClient(
  workshopId: string,
  clientRowId: string
): Promise<void> {
  const { error } = await supabase
    .from('workshop_clients')
    .update({ is_active: false, updated_at: new Date().toISOString() })
    .eq('workshop_id', workshopId)
    .eq('row_id', clientRowId);

  if (error) throw error;
}
