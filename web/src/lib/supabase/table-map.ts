/**
 * Table Name Mapping: SQLite → Supabase (PostgreSQL)
 *
 * Desktop SQLite tables are un-prefixed (e.g. "clients").
 * Supabase tables are prefixed with "workshop_" for multi-tenant isolation.
 *
 * Core repos emit SQL with desktop table names.
 * The SupabaseDatabase adapter rewrites them using this map.
 */

export const TABLE_MAP: Record<string, string> = {
  settings: 'workshop_settings',
  material_stock: 'workshop_material_stock',
  machines: 'workshop_machines',
  operations: 'workshop_operations',
  clients: 'workshop_clients',
  client_contacts: 'workshop_client_contacts',
  quotes: 'workshop_quotes',
  quote_counter: 'workshop_quote_counter',
  quote_revisions: 'workshop_quote_revisions',
  tasks: 'workshop_tasks',
  company_info: 'workshop_company_info',
};

/**
 * Resolve a desktop table name to the Supabase table name.
 * Falls through unchanged if the name is not in the map
 * (allows using already-prefixed names).
 */
export function resolveTable(name: string): string {
  const trimmed = name.trim();
  return TABLE_MAP[trimmed] ?? trimmed;
}

/**
 * Known boolean columns.
 * Desktop SQLite stores these as INTEGER 0/1.
 * Supabase PostgreSQL stores them as BOOLEAN true/false.
 */
export const BOOLEAN_COLUMNS = new Set([
  'is_active',
  'is_primary',
  'deleted',
]);
