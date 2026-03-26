import { supabase } from './client';
import type { WorkshopMember } from '@/stores/workshopStore';

export async function signInWithEmail(email: string, password: string) {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data;
}

export async function signUpWithEmail(email: string, password: string, metadata?: { full_name?: string }) {
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: metadata },
  });
  if (error) throw error;
  return data;
}

export async function signOut() {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

export async function getSession() {
  const { data: { session }, error } = await supabase.auth.getSession();
  if (error) throw error;
  return session;
}

export async function getUser() {
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error) throw error;
  return user;
}

export async function getUserWorkshops(): Promise<WorkshopMember[]> {
  const { data, error } = await supabase.rpc('get_user_workshops');
  if (error) throw error;
  return (data ?? []) as unknown as WorkshopMember[];
}

export async function getWorkshopBySubdomain(subdomain: string): Promise<WorkshopMember | null> {
  // Use type assertion on the supabase client to bypass strict rpc typing
  // since the Database types may not be auto-generated yet
  const { data, error } = await (supabase.rpc as CallableFunction)(
    'get_workshop_by_subdomain',
    { p_subdomain: subdomain }
  );
  if (error) throw error;
  const results = data as WorkshopMember[] | null;
  return results?.[0] || null;
}
