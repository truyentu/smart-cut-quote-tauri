/**
 * SupabaseDatabase Adapter
 *
 * Implements IDatabase for the web platform.
 * Translates SQL strings emitted by core repos into Supabase PostgREST
 * calls (simple CRUD) or RPC calls (complex queries with JOINs/aggregates).
 *
 * Key behaviours:
 *  - workshop_id is auto-injected into every operation (multi-tenant)
 *  - SQLite booleans (0/1) are converted to PostgreSQL booleans (false/true)
 *  - datetime('now') is converted to ISO strings
 *  - Table names are remapped via TABLE_MAP
 *  - Transaction commands (BEGIN/COMMIT/ROLLBACK) are silently ignored
 *    (Supabase operates in auto-commit mode per request)
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { IDatabase } from '@smart-cut/core/interfaces/IDatabase';
import {
  parseSQL,
  isComplexQuery,
  matchRPC,
  convertBooleanParam,
  type ParsedSQL,
  type WhereClause,
} from './sql-translator';
import { BOOLEAN_COLUMNS } from './table-map';

// ─── Factory ────────────────────────────────────────────────────────

export function createSupabaseDatabase(
  supabaseClient: SupabaseClient,
  workshopId: string,
): IDatabase {
  return {
    query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
      return executeQuery<T>(supabaseClient, workshopId, sql, params);
    },

    execute(sql: string, params: unknown[] = []): Promise<{ lastInsertId: number; rowsAffected: number }> {
      return executeMutation(supabaseClient, workshopId, sql, params);
    },
  };
}

// ─── Query (SELECT) ─────────────────────────────────────────────────

async function executeQuery<T>(
  client: SupabaseClient,
  workshopId: string,
  sql: string,
  params: unknown[],
): Promise<T[]> {
  const trimmed = sql.trim().toUpperCase();

  // Ignore transaction commands
  if (trimmed === 'BEGIN TRANSACTION' || trimmed === 'BEGIN' ||
      trimmed === 'COMMIT' || trimmed === 'ROLLBACK') {
    return [];
  }

  const parsed = parseSQL(sql);

  // Complex queries → RPC
  if (parsed.isComplex && parsed.rpcName) {
    return executeViaRPC<T>(client, workshopId, parsed, params);
  }

  // If it looks complex but we couldn't match an RPC, try anyway
  if (parsed.isComplex) {
    // Fall through: try to find a matching RPC from raw SQL
    const rpcName = matchRPC(sql);
    if (rpcName) {
      parsed.rpcName = rpcName;
      return executeViaRPC<T>(client, workshopId, parsed, params);
    }
    // Last resort: log a warning and try PostgREST (may fail)
    console.warn('[SupabaseDB] Complex query without RPC match:', sql.substring(0, 120));
  }

  // Simple SELECT → PostgREST
  return executeSelectViaPostgREST<T>(client, workshopId, parsed, params);
}

// ─── Mutation (INSERT / UPDATE / DELETE) ────────────────────────────

async function executeMutation(
  client: SupabaseClient,
  workshopId: string,
  sql: string,
  params: unknown[],
): Promise<{ lastInsertId: number; rowsAffected: number }> {
  const trimmed = sql.trim().toUpperCase();

  // Ignore transaction commands
  if (trimmed === 'BEGIN TRANSACTION' || trimmed === 'BEGIN' ||
      trimmed === 'COMMIT' || trimmed === 'ROLLBACK') {
    return { lastInsertId: 0, rowsAffected: 0 };
  }

  const parsed = parseSQL(sql);

  switch (parsed.operation) {
    case 'INSERT':
      return executeInsert(client, workshopId, parsed, params);
    case 'UPDATE':
      return executeUpdate(client, workshopId, parsed, params);
    case 'DELETE':
      return executeDeleteOp(client, workshopId, parsed, params);
    case 'SELECT':
      // Some "execute" calls are actually SELECTs (rare)
      await executeQuery(client, workshopId, sql, params);
      return { lastInsertId: 0, rowsAffected: 0 };
    default:
      console.warn('[SupabaseDB] Unrecognized SQL operation:', sql.substring(0, 80));
      return { lastInsertId: 0, rowsAffected: 0 };
  }
}

// ─── PostgREST SELECT ───────────────────────────────────────────────

async function executeSelectViaPostgREST<T>(
  client: SupabaseClient,
  workshopId: string,
  parsed: ParsedSQL,
  params: unknown[],
): Promise<T[]> {
  // Build select columns
  const selectStr = parsed.columns === '*'
    ? '*'
    : parsed.columns;

  let query = client
    .from(parsed.table)
    .select(selectStr);

  // Always scope to workshop
  query = query.eq('workshop_id', workshopId);

  // Apply WHERE clauses
  query = applyWhereClauses(query, parsed.whereClauses, params);

  // Apply ORDER BY
  for (const order of parsed.orderBy) {
    query = query.order(order.column, { ascending: order.ascending });
  }

  // Apply LIMIT
  if (parsed.limit !== null) {
    const limitVal = parsed.limit === -1
      ? resolveParamLimit(parsed, params)
      : parsed.limit;
    if (limitVal > 0) {
      query = query.limit(limitVal);
    }
  }

  const { data, error } = await query;

  if (error) {
    console.error('[SupabaseDB] PostgREST SELECT error:', error.message, parsed.table);
    throw new Error(`SupabaseDB query failed: ${error.message}`);
  }

  let results = (data || []) as T[];

  // Handle DISTINCT in JS (PostgREST doesn't support DISTINCT)
  if (parsed.isDistinct && results.length > 0) {
    results = deduplicateResults(results, parsed.columns);
  }

  return results;
}

// ─── PostgREST INSERT ───────────────────────────────────────────────

async function executeInsert(
  client: SupabaseClient,
  workshopId: string,
  parsed: ParsedSQL,
  params: unknown[],
): Promise<{ lastInsertId: number; rowsAffected: number }> {
  // Build the row object from column names + params
  const row: Record<string, unknown> = {
    workshop_id: workshopId,
  };

  let paramIdx = 0;
  for (const col of parsed.insertColumns) {
    const trimCol = col.trim();

    // Check if this column's value in the SQL is datetime('now')
    if (isDatetimeNowSlot(parsed.rawSQL, trimCol)) {
      row[trimCol] = new Date().toISOString();
      continue;
    }

    // Check if the value is an inline literal (not a ?)
    const inlineVal = getInlineInsertValue(parsed.rawSQL, parsed.insertColumns.indexOf(trimCol));
    if (inlineVal !== undefined) {
      row[trimCol] = inlineVal;
      continue;
    }

    // Parameterized value
    if (paramIdx < params.length) {
      let value = params[paramIdx++];
      value = convertBooleanParam(trimCol, value);
      row[trimCol] = value;
    }
  }

  // Upsert (INSERT OR REPLACE)
  if (parsed.isUpsert) {
    const { error } = await client
      .from(parsed.table)
      .upsert(row, {
        onConflict: parsed.upsertConflict || undefined,
      });

    if (error) {
      console.error('[SupabaseDB] Upsert error:', error.message, parsed.table);
      throw new Error(`SupabaseDB upsert failed: ${error.message}`);
    }
    return { lastInsertId: 0, rowsAffected: 1 };
  }

  // Normal INSERT
  const { error } = await client
    .from(parsed.table)
    .insert(row);

  if (error) {
    console.error('[SupabaseDB] Insert error:', error.message, parsed.table);
    throw new Error(`SupabaseDB insert failed: ${error.message}`);
  }

  return { lastInsertId: 0, rowsAffected: 1 };
}

// ─── PostgREST UPDATE ───────────────────────────────────────────────

async function executeUpdate(
  client: SupabaseClient,
  workshopId: string,
  parsed: ParsedSQL,
  params: unknown[],
): Promise<{ lastInsertId: number; rowsAffected: number }> {
  // Build the update object
  const updateData: Record<string, unknown> = {};

  // Count params consumed by SET clause
  let paramIdx = 0;
  for (const col of parsed.setColumns) {
    // Check if this SET value is datetime('now')
    if (isDatetimeNowSetValue(parsed.rawSQL, col)) {
      updateData[col] = new Date().toISOString();
      continue;
    }

    // Check for inline literal in SET (e.g., status = 'draft', deleted = 1, NULL)
    const inlineSetVal = getInlineSetValue(parsed.rawSQL, col);
    if (inlineSetVal !== undefined) {
      let value = inlineSetVal;
      if (BOOLEAN_COLUMNS.has(col)) {
        if (value === 1 || value === '1') value = true;
        else if (value === 0 || value === '0') value = false;
      }
      updateData[col] = value;
      continue;
    }

    // Parameterized value
    if (paramIdx < params.length) {
      let value = params[paramIdx++];
      value = convertBooleanParam(col, value);
      updateData[col] = value;
    }
  }

  // Build the query
  let query = client
    .from(parsed.table)
    .update(updateData)
    .eq('workshop_id', workshopId);

  // Apply WHERE clauses (params are offset by the SET param count)
  const whereParams = params.slice(paramIdx);
  query = applyWhereClauses(query, parsed.whereClauses, whereParams);

  const { error, count } = await query;

  if (error) {
    console.error('[SupabaseDB] Update error:', error.message, parsed.table);
    throw new Error(`SupabaseDB update failed: ${error.message}`);
  }

  return { lastInsertId: 0, rowsAffected: count ?? 1 };
}

// ─── PostgREST DELETE ───────────────────────────────────────────────

async function executeDeleteOp(
  client: SupabaseClient,
  workshopId: string,
  parsed: ParsedSQL,
  params: unknown[],
): Promise<{ lastInsertId: number; rowsAffected: number }> {
  let query = client
    .from(parsed.table)
    .delete()
    .eq('workshop_id', workshopId);

  query = applyWhereClauses(query, parsed.whereClauses, params);

  const { error, count } = await query;

  if (error) {
    console.error('[SupabaseDB] Delete error:', error.message, parsed.table);
    throw new Error(`SupabaseDB delete failed: ${error.message}`);
  }

  return { lastInsertId: 0, rowsAffected: count ?? 1 };
}

// ─── RPC Execution ──────────────────────────────────────────────────

async function executeViaRPC<T>(
  client: SupabaseClient,
  workshopId: string,
  parsed: ParsedSQL,
  params: unknown[],
): Promise<T[]> {
  const rpcName = parsed.rpcName!;
  const rpcParams = buildRPCParams(rpcName, workshopId, params);

  const { data, error } = await client.rpc(rpcName, rpcParams);

  if (error) {
    console.error(`[SupabaseDB] RPC ${rpcName} error:`, error.message);
    throw new Error(`SupabaseDB RPC failed (${rpcName}): ${error.message}`);
  }

  return (data || []) as T[];
}

/**
 * Map positional params from SQL to named RPC params.
 * Each RPC function has its own parameter mapping.
 */
function buildRPCParams(
  rpcName: string,
  workshopId: string,
  params: unknown[],
): Record<string, unknown> {
  const base: Record<string, unknown> = { p_workshop_id: workshopId };

  switch (rpcName) {
    // Analytics
    case 'ws_search_clients_by_phone':
      return { ...base, p_phone: params[0], p_limit: params[1] ?? 10 };

    case 'ws_get_customer_analytics':
      return { ...base, p_client_id: params[0], p_period_days: params[1] ?? null };

    case 'ws_get_customer_timeline':
      return { ...base, p_client_id: params[0], p_period_days: params[1] ?? null };

    // Quotes
    case 'ws_search_quotes':
      // Original params: [`%search%`, `%search%`] — we only need one
      return { ...base, p_search: stripPercent(params[0]) };

    case 'ws_get_quote_stats':
      return base;

    case 'ws_get_active_quotes':
      return { ...base, p_limit: params[0] ?? 20 };

    case 'ws_get_expiring_quotes':
      return { ...base, p_within_days: params[0] ?? 7 };

    case 'ws_get_expired_quotes':
      return base;

    // Reporting
    case 'ws_get_revenue_kpis':
      return { ...base, p_from: params[0], p_to: params[1] };

    case 'ws_get_monthly_revenue':
      return { ...base, p_from: params[0], p_to: params[1] };

    case 'ws_get_quote_status_breakdown':
      return { ...base, p_from: params[0], p_to: params[1] };

    case 'ws_get_top_clients':
      return { ...base, p_from: params[0], p_to: params[1], p_limit: params[2] ?? 10 };

    // Tasks
    case 'ws_get_all_tasks':
      return base;

    case 'ws_get_overdue_auto_tasks':
      return base;

    // Quote number
    case 'ws_generate_quote_number':
      return { ...base, p_prefix: params[0] ?? 'Q' };

    // Duplicate detection
    case 'ws_search_duplicate_parts':
      return { ...base, p_search: params[0] };

    // Top clients (all time, no date range)
    case 'ws_get_top_clients_all_time':
      return { ...base, p_limit: params[0] ?? 10 };

    default:
      console.warn(`[SupabaseDB] Unknown RPC: ${rpcName}, passing params as-is`);
      return base;
  }
}

// ─── Helpers ────────────────────────────────────────────────────────

/**
 * Apply WHERE clauses to a PostgREST query builder.
 * Handles boolean conversion for known columns.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function applyWhereClauses(query: any, clauses: WhereClause[], params: unknown[]): any {
  for (const clause of clauses) {
    const col = clause.column;

    // Resolve value
    let value: unknown;
    if (clause.paramIndex >= 0 && clause.paramIndex < params.length) {
      value = params[clause.paramIndex];
    } else if (clause.paramIndex === -1) {
      // Inline value
      value = clause.inlineValue;
      // Convert inline boolean integers
      if (BOOLEAN_COLUMNS.has(col) && typeof value === 'number') {
        value = value !== 0;
      }
    } else {
      continue; // Skip if param index out of bounds
    }

    // Convert boolean params
    if (clause.paramIndex >= 0) {
      value = convertBooleanParam(col, value);
    }

    // Apply the filter
    switch (clause.operator) {
      case 'eq':
        query = query.eq(col, value);
        break;
      case 'neq':
        if (value === null) {
          query = query.not(col, 'is', null);
        } else {
          query = query.neq(col, value);
        }
        break;
      case 'gt':
        query = query.gt(col, value);
        break;
      case 'gte':
        query = query.gte(col, value);
        break;
      case 'lt':
        query = query.lt(col, value);
        break;
      case 'lte':
        query = query.lte(col, value);
        break;
      case 'ilike':
      case 'like':
        // Convert SQL % wildcards to PostgREST ilike
        query = query.ilike(col, String(value));
        break;
      case 'in': {
        // Build array from consecutive params
        const inValues = extractInValues(params, clause.paramIndex);
        query = query.in(col, inValues);
        break;
      }
      case 'is':
        query = query.is(col, value);
        break;
    }
  }
  return query;
}

/**
 * Extract values for an IN clause from params.
 * The WhereClause.paramIndex points to the first value.
 * We look forward until we find a non-consecutive param or end of params.
 */
function extractInValues(params: unknown[], startIdx: number): unknown[] {
  // For IN clauses, the parser already counted the ? marks.
  // We return all remaining params from startIdx (they are the IN values).
  // This works because IN is typically the last WHERE clause,
  // or the parser would have set the right count.
  // A more robust approach: look at the SQL IN(...) and count params.
  // For now, just return the value at startIdx as single-element array
  // since our core repos use specific IN patterns like `status IN ('sent','accepted','rejected')`
  // which are inline, not parameterized.
  const result: unknown[] = [];
  if (startIdx < params.length) {
    // If it's already an array, use it directly
    if (Array.isArray(params[startIdx])) {
      return params[startIdx] as unknown[];
    }
    result.push(params[startIdx]);
  }
  return result;
}

/**
 * Resolve LIMIT ? from params.
 * The LIMIT param is always the last param in the SQL.
 */
function resolveParamLimit(parsed: ParsedSQL, params: unknown[]): number {
  if (params.length === 0) return 100;

  // LIMIT ? is always the last param
  const lastParam = params[params.length - 1];
  if (typeof lastParam === 'number') return lastParam;
  if (typeof lastParam === 'string') {
    const n = parseInt(lastParam, 10);
    if (!isNaN(n)) return n;
  }
  return 100;
}

/**
 * Deduplicate results for SELECT DISTINCT.
 */
function deduplicateResults<T>(results: T[], columns: string): T[] {
  const colList = columns.split(',').map((c) => c.trim());
  const seen = new Set<string>();
  return results.filter((row) => {
    const key = colList
      .map((col) => String((row as Record<string, unknown>)[col] ?? ''))
      .join('|');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Check if a specific column's value in the INSERT SQL is datetime('now')
 */
function isDatetimeNowSlot(sql: string, colName: string): boolean {
  // Find the VALUES part of the SQL
  const valuesMatch = sql.match(/VALUES\s*\(([^)]+)\)/i);
  if (!valuesMatch) return false;

  // Find the column's position
  const colMatch = sql.match(/\(([^)]+)\)\s*VALUES/i);
  if (!colMatch) return false;

  const columns = colMatch[1].split(',').map((c) => c.trim());
  const values = splitSetClauses(valuesMatch[1]);
  const idx = columns.indexOf(colName);

  if (idx >= 0 && idx < values.length) {
    return /datetime\s*\(\s*'now'\s*\)/i.test(values[idx]);
  }
  return false;
}

/**
 * Get inline literal value from INSERT VALUES for a specific column index.
 * Returns undefined if the value is a ? placeholder.
 */
function getInlineInsertValue(sql: string, colIndex: number): unknown | undefined {
  const valuesMatch = sql.match(/VALUES\s*\(([^)]+)\)/i);
  if (!valuesMatch) return undefined;

  const values = splitSetClauses(valuesMatch[1]);
  if (colIndex >= values.length) return undefined;

  const val = values[colIndex].trim();

  // Skip ? placeholders
  if (val === '?') return undefined;

  // Skip datetime('now')
  if (/datetime\s*\(/i.test(val)) return undefined;

  // String literal 'value'
  const strMatch = val.match(/^'([^']*)'$/);
  if (strMatch) return strMatch[1];

  // Numeric literal
  const num = parseFloat(val);
  if (!isNaN(num)) return num;

  // NULL
  if (val.toUpperCase() === 'NULL') return null;

  return undefined;
}

/**
 * Check if a column's SET value is datetime('now')
 */
function isDatetimeNowSetValue(sql: string, colName: string): boolean {
  // Match: colName = datetime('now')
  const pattern = new RegExp(
    `\\b${escapeRegex(colName)}\\s*=\\s*datetime\\s*\\(\\s*'now'\\s*\\)`,
    'i',
  );
  return pattern.test(sql);
}

/**
 * Get inline literal value from SET clause.
 * Returns undefined if the value is a ? placeholder.
 */
function getInlineSetValue(sql: string, colName: string): unknown | undefined {
  // Match: colName = 'value' or colName = N or colName = NULL
  const patterns = [
    // String: colName = 'value'
    new RegExp(`\\b${escapeRegex(colName)}\\s*=\\s*'([^']*)'`, 'i'),
    // NULL: colName = NULL
    new RegExp(`\\b${escapeRegex(colName)}\\s*=\\s*NULL\\b`, 'i'),
    // Number: colName = N (but not colName = ?)
    new RegExp(`\\b${escapeRegex(colName)}\\s*=\\s*(\\d+(?:\\.\\d+)?)\\b`, 'i'),
  ];

  // String literal
  const strMatch = sql.match(patterns[0]);
  if (strMatch && !strMatch[0].includes("datetime")) {
    return strMatch[1];
  }

  // NULL
  if (patterns[1].test(sql)) {
    return null;
  }

  // Number (but make sure it's not followed by ?)
  const numMatch = sql.match(patterns[2]);
  if (numMatch) {
    // Make sure this isn't a ? that was matched
    const fullPattern = new RegExp(
      `\\b${escapeRegex(colName)}\\s*=\\s*\\?`,
      'i',
    );
    if (fullPattern.test(sql)) return undefined; // It's a param
    return parseFloat(numMatch[1]);
  }

  return undefined;
}

/**
 * Split a string by commas, respecting nested parentheses.
 */
function splitSetClauses(str: string): string[] {
  const results: string[] = [];
  let depth = 0;
  let current = '';
  for (const char of str) {
    if (char === '(') depth++;
    if (char === ')') depth--;
    if (char === ',' && depth === 0) {
      results.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  if (current.trim()) results.push(current.trim());
  return results;
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function stripPercent(val: unknown): string {
  if (typeof val !== 'string') return String(val ?? '');
  return val.replace(/^%|%$/g, '');
}

export default createSupabaseDatabase;
