/**
 * SQL Translator
 *
 * Parses raw SQL strings produced by core repos (targeting SQLite)
 * and translates them into structured descriptors that can be executed
 * against Supabase PostgREST or routed to RPC functions.
 *
 * This is intentionally a "best-effort" regex-based translator.
 * The set of SQL shapes emitted by the core repos is finite and known.
 */

import { resolveTable, BOOLEAN_COLUMNS } from './table-map';

// ─── Types ─────────────────────────────────────────────────────────

export type SqlOperation = 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE' | 'OTHER';

export interface ParsedSQL {
  operation: SqlOperation;
  table: string;              // Supabase table name (already resolved)
  originalTable: string;      // Desktop table name as written in SQL
  columns: string;            // '*' or comma-separated column names
  whereClauses: WhereClause[];
  orderBy: OrderByClause[];
  limit: number | null;
  isDistinct: boolean;

  // INSERT specific
  insertColumns: string[];
  insertValueSlots: number;   // how many ? placeholders per row
  isUpsert: boolean;          // INSERT OR REPLACE
  upsertConflict: string;     // conflict target for upsert

  // UPDATE specific
  setColumns: string[];       // columns in SET clause
  setHasDatetimeNow: boolean; // has datetime('now') in SET

  // Complex query detection
  isComplex: boolean;
  rpcName: string | null;     // matched RPC function name
  rawSQL: string;             // original SQL string
}

export interface WhereClause {
  column: string;
  operator: 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'like' | 'ilike' | 'in' | 'is';
  paramIndex: number;         // index into params array (-1 for inline)
  inlineValue?: unknown;      // for inline values like 'draft', 0, 1, NULL
}

export interface OrderByClause {
  column: string;
  ascending: boolean;
}

// ─── Complex Query Indicators ───────────────────────────────────────

const COMPLEX_KEYWORDS = [
  /\bJOIN\b/i,
  /\bGROUP\s+BY\b/i,
  /\bCASE\s+WHEN\b/i,
  /\bstrftime\s*\(/i,
  /\bdate\s*\(/i,
  /\bSUM\s*\(/i,
  /\bCOUNT\s*\(/i,
  /\bAVG\s*\(/i,
  /\bMAX\s*\(/i,
  /\bMIN\s*\(/i,
  /\bCOALESCE\s*\(/i,
  /\bHAVING\b/i,
  /\bUNION\b/i,
  /\bEXISTS\s*\(/i,
  /\bSUBQUERY/i,
];

export function isComplexQuery(sql: string): boolean {
  return COMPLEX_KEYWORDS.some((re) => re.test(sql));
}

// ─── RPC Matching ───────────────────────────────────────────────────

interface RpcPattern {
  name: string;
  test: (sql: string) => boolean;
}

/**
 * Ordered list of patterns to match SQL to RPC function names.
 * More specific patterns come first.
 */
const RPC_PATTERNS: RpcPattern[] = [
  // Analytics
  {
    name: 'ws_search_clients_by_phone',
    test: (sql) =>
      /clients\b.*JOIN.*quotes\b/i.test(sql) &&
      /phone\s+LIKE/i.test(sql),
  },
  {
    name: 'ws_get_customer_analytics',
    test: (sql) =>
      /clients\b.*JOIN.*quotes\b/i.test(sql) &&
      /SUM\s*\(CASE/i.test(sql) &&
      /client_id|c\.id/i.test(sql) &&
      /production_status/i.test(sql) &&
      !(/strftime/i.test(sql)),
  },
  {
    name: 'ws_get_customer_timeline',
    test: (sql) =>
      /strftime.*created_at/i.test(sql) &&
      /client_id\s*=\s*\?/i.test(sql) &&
      /GROUP\s+BY\s+month/i.test(sql),
  },

  // Quotes
  {
    name: 'ws_search_quotes',
    test: (sql) =>
      /quotes\b.*JOIN.*clients\b/i.test(sql) &&
      /quote_number\s+LIKE/i.test(sql),
  },
  {
    name: 'ws_get_quote_stats',
    test: (sql) =>
      /SELECT\s+status.*COUNT\s*\(\s*\*\s*\).*SUM\s*\(total\)/i.test(sql) &&
      /GROUP\s+BY\s+status/i.test(sql),
  },
  {
    name: 'ws_get_active_quotes',
    test: (sql) =>
      /CASE\s+WHEN\s+status\s*=\s*'accepted'/i.test(sql) &&
      /production_status/i.test(sql) &&
      /deleted\s*=\s*0/i.test(sql),
  },
  {
    name: 'ws_get_expiring_quotes',
    test: (sql) =>
      /validity_days/i.test(sql) &&
      /date\s*\(/i.test(sql) &&
      />=\s*date\s*\(\s*'now'\s*\)/i.test(sql),
  },
  {
    name: 'ws_get_expired_quotes',
    test: (sql) =>
      /validity_days/i.test(sql) &&
      /date\s*\(/i.test(sql) &&
      /<\s*date\s*\(\s*'now'\s*\)/i.test(sql),
  },

  // Reporting
  {
    name: 'ws_get_revenue_kpis',
    test: (sql) =>
      /SUM\s*\(CASE\s+WHEN\s+status\s*=\s*'accepted'\s+THEN\s+total/i.test(sql) &&
      /AVG\s*\(/i.test(sql) &&
      !(/strftime/i.test(sql)) &&
      !(/GROUP\s+BY\s+status/i.test(sql)),
  },
  {
    name: 'ws_get_monthly_revenue',
    test: (sql) =>
      /strftime\s*\(\s*'%Y-%m'/i.test(sql) &&
      /GROUP\s+BY\s+strftime/i.test(sql),
  },
  {
    name: 'ws_get_quote_status_breakdown',
    test: (sql) =>
      /SELECT\s+status.*COUNT\s*\(\s*\*\s*\)/i.test(sql) &&
      /SUM\s*\(\s*total\s*\)/i.test(sql) &&
      /GROUP\s+BY\s+status/i.test(sql) &&
      /created_at\s*>=\s*\?/i.test(sql),
  },
  {
    name: 'ws_get_top_clients',
    test: (sql) =>
      /clients\b.*JOIN.*quotes\b/i.test(sql) &&
      /GROUP\s+BY\s+c\.id/i.test(sql) &&
      /ORDER\s+BY\s+total_revenue\s+DESC/i.test(sql),
  },

  // Tasks
  {
    name: 'ws_get_all_tasks',
    test: (sql) =>
      /FROM\s+tasks\b/i.test(sql) &&
      /CASE\s+priority/i.test(sql),
  },

  // Quote number generation
  {
    name: 'ws_generate_quote_number',
    test: (_sql) => false, // Not matched from SQL; called directly
  },

  // Overdue auto tasks
  {
    name: 'ws_get_overdue_auto_tasks',
    test: (sql) =>
      /FROM\s+tasks\b/i.test(sql) &&
      /datetime\s*\(\s*created_at\s*\)/i.test(sql) &&
      /datetime\s*\(\s*'now'/i.test(sql),
  },

  // Duplicate part detection
  {
    name: 'ws_search_duplicate_parts',
    test: (sql) =>
      /quotes\b.*JOIN.*clients\b/i.test(sql) &&
      /data\s+LIKE/i.test(sql) &&
      /data\s+IS\s+NOT\s+NULL/i.test(sql),
  },

  // Top clients by revenue (no date range)
  {
    name: 'ws_get_top_clients_all_time',
    test: (sql) =>
      /clients\b.*JOIN.*quotes\b/i.test(sql) &&
      /GROUP\s+BY\s+c\.id/i.test(sql) &&
      /total_revenue\s+DESC/i.test(sql) &&
      !/created_at\s*>=\s*\?/i.test(sql),
  },
];

export function matchRPC(sql: string): string | null {
  for (const pattern of RPC_PATTERNS) {
    if (pattern.test(sql)) {
      return pattern.name;
    }
  }
  return null;
}

// ─── SQL Parsing ────────────────────────────────────────────────────

/**
 * Parse a SQL string into a structured descriptor.
 */
export function parseSQL(sql: string): ParsedSQL {
  const trimmed = sql.trim();
  const operation = detectOperation(trimmed);
  const complex = isComplexQuery(trimmed);
  const rpcName = complex ? matchRPC(trimmed) : null;

  const result: ParsedSQL = {
    operation,
    table: '',
    originalTable: '',
    columns: '*',
    whereClauses: [],
    orderBy: [],
    limit: null,
    isDistinct: false,
    insertColumns: [],
    insertValueSlots: 0,
    isUpsert: false,
    upsertConflict: '',
    setColumns: [],
    setHasDatetimeNow: false,
    isComplex: complex,
    rpcName,
    rawSQL: trimmed,
  };

  switch (operation) {
    case 'SELECT':
      parseSelect(trimmed, result);
      break;
    case 'INSERT':
      parseInsert(trimmed, result);
      break;
    case 'UPDATE':
      parseUpdate(trimmed, result);
      break;
    case 'DELETE':
      parseDelete(trimmed, result);
      break;
    default:
      break;
  }

  return result;
}

function detectOperation(sql: string): SqlOperation {
  const upper = sql.toUpperCase().trimStart();
  if (upper.startsWith('SELECT')) return 'SELECT';
  if (upper.startsWith('INSERT')) return 'INSERT';
  if (upper.startsWith('UPDATE')) return 'UPDATE';
  if (upper.startsWith('DELETE')) return 'DELETE';
  return 'OTHER';
}

// ─── SELECT Parser ──────────────────────────────────────────────────

function parseSelect(sql: string, out: ParsedSQL): void {
  // Detect DISTINCT
  out.isDistinct = /SELECT\s+DISTINCT\b/i.test(sql);

  // Extract columns (between SELECT [DISTINCT] and FROM)
  const colMatch = sql.match(
    /SELECT\s+(?:DISTINCT\s+)?([\s\S]*?)\s+FROM\s+/i
  );
  if (colMatch) {
    out.columns = colMatch[1].trim();
  }

  // Extract table name (first table after FROM, ignoring aliases)
  const tableMatch = sql.match(/FROM\s+(\w+)/i);
  if (tableMatch) {
    out.originalTable = tableMatch[1];
    out.table = resolveTable(tableMatch[1]);
  }

  // Parse WHERE clauses (only for simple queries)
  if (!out.isComplex) {
    parseWhereClauses(sql, out);
  }

  // Parse ORDER BY
  parseOrderBy(sql, out);

  // Parse LIMIT
  parseLimit(sql, out);
}

// ─── INSERT Parser ──────────────────────────────────────────────────

function parseInsert(sql: string, out: ParsedSQL): void {
  // Detect INSERT OR REPLACE (upsert)
  out.isUpsert = /INSERT\s+OR\s+REPLACE/i.test(sql);

  // Extract table name
  const tableMatch = sql.match(/INSERT\s+(?:OR\s+REPLACE\s+)?INTO\s+(\w+)/i);
  if (tableMatch) {
    out.originalTable = tableMatch[1];
    out.table = resolveTable(tableMatch[1]);
  }

  // Extract columns
  const colMatch = sql.match(/\(([^)]+)\)\s*VALUES/i);
  if (colMatch) {
    out.insertColumns = colMatch[1]
      .split(',')
      .map((c) => c.trim());
  }

  // Count ? placeholders in VALUES(...)
  const valuesMatch = sql.match(/VALUES\s*\(([^)]+)\)/i);
  if (valuesMatch) {
    const slots = valuesMatch[1].split(',').map((s) => s.trim());
    out.insertValueSlots = slots.filter((s) => s === '?').length;
  }

  // Detect datetime('now') in values
  out.setHasDatetimeNow = /datetime\s*\(\s*'now'\s*\)/i.test(sql);

  // Settings table → upsert on (workshop_id, key)
  if (out.isUpsert && out.originalTable === 'settings') {
    out.upsertConflict = 'workshop_id,key';
  }
}

// ─── UPDATE Parser ──────────────────────────────────────────────────

function parseUpdate(sql: string, out: ParsedSQL): void {
  // Extract table name
  const tableMatch = sql.match(/UPDATE\s+(\w+)/i);
  if (tableMatch) {
    out.originalTable = tableMatch[1];
    out.table = resolveTable(tableMatch[1]);
  }

  // Extract SET columns (before WHERE)
  const setMatch = sql.match(/SET\s+([\s\S]*?)(?:\s+WHERE\b|$)/i);
  if (setMatch) {
    const setClauses = splitSetClauses(setMatch[1]);
    out.setColumns = setClauses
      .map((c) => {
        const eqMatch = c.match(/^(\w+)\s*=/);
        return eqMatch ? eqMatch[1].trim() : null;
      })
      .filter((c): c is string => c !== null);

    out.setHasDatetimeNow = /datetime\s*\(\s*'now'\s*\)/i.test(setMatch[1]);
  }

  // Parse WHERE clauses
  parseWhereClauses(sql, out);
}

/**
 * Split SET clauses, respecting parentheses and nested function calls.
 * e.g. "col1 = ?, col2 = datetime('now'), col3 = ?" → 3 clauses
 */
function splitSetClauses(setStr: string): string[] {
  const results: string[] = [];
  let depth = 0;
  let current = '';
  for (const char of setStr) {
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

// ─── DELETE Parser ──────────────────────────────────────────────────

function parseDelete(sql: string, out: ParsedSQL): void {
  const tableMatch = sql.match(/DELETE\s+FROM\s+(\w+)/i);
  if (tableMatch) {
    out.originalTable = tableMatch[1];
    out.table = resolveTable(tableMatch[1]);
  }
  parseWhereClauses(sql, out);
}

// ─── WHERE Parser ───────────────────────────────────────────────────

function parseWhereClauses(sql: string, out: ParsedSQL): void {
  const whereMatch = sql.match(/WHERE\s+([\s\S]*?)(?:\s+ORDER\s+BY\b|\s+LIMIT\b|\s+GROUP\s+BY\b|$)/i);
  if (!whereMatch) return;

  const whereStr = whereMatch[1];
  // Split by AND (not inside parentheses)
  const conditions = splitByAnd(whereStr);

  let paramIdx = 0;
  for (const cond of conditions) {
    const trimmedCond = cond.trim();
    if (!trimmedCond) continue;

    // col = ?
    const eqParam = trimmedCond.match(/^(\w+)\s*=\s*\?$/);
    if (eqParam) {
      out.whereClauses.push({
        column: eqParam[1],
        operator: 'eq',
        paramIndex: paramIdx++,
      });
      continue;
    }

    // col = 'value' (inline string)
    const eqStr = trimmedCond.match(/^(\w+)\s*=\s*'([^']*)'/);
    if (eqStr) {
      out.whereClauses.push({
        column: eqStr[1],
        operator: 'eq',
        paramIndex: -1,
        inlineValue: eqStr[2],
      });
      continue;
    }

    // col = N (inline number)
    const eqNum = trimmedCond.match(/^(\w+)\s*=\s*(\d+)$/);
    if (eqNum) {
      out.whereClauses.push({
        column: eqNum[1],
        operator: 'eq',
        paramIndex: -1,
        inlineValue: parseInt(eqNum[2], 10),
      });
      continue;
    }

    // col LIKE ?
    const likeParam = trimmedCond.match(/^(\w+)\s+LIKE\s+\?$/i);
    if (likeParam) {
      out.whereClauses.push({
        column: likeParam[1],
        operator: 'ilike',
        paramIndex: paramIdx++,
      });
      continue;
    }

    // col >= ?
    const gteParam = trimmedCond.match(/^(\w+)\s*>=\s*\?$/);
    if (gteParam) {
      out.whereClauses.push({
        column: gteParam[1],
        operator: 'gte',
        paramIndex: paramIdx++,
      });
      continue;
    }

    // col <= ?
    const lteParam = trimmedCond.match(/^(\w+)\s*<=\s*\?$/);
    if (lteParam) {
      out.whereClauses.push({
        column: lteParam[1],
        operator: 'lte',
        paramIndex: paramIdx++,
      });
      continue;
    }

    // col < ?
    const ltParam = trimmedCond.match(/^(\w+)\s*<\s*\?$/);
    if (ltParam) {
      out.whereClauses.push({
        column: ltParam[1],
        operator: 'lt',
        paramIndex: paramIdx++,
      });
      continue;
    }

    // col > ?
    const gtParam = trimmedCond.match(/^(\w+)\s*>\s*\?$/);
    if (gtParam) {
      out.whereClauses.push({
        column: gtParam[1],
        operator: 'gt',
        paramIndex: paramIdx++,
      });
      continue;
    }

    // col IN (?, ?, ...)
    const inMatch = trimmedCond.match(/^(\w+)\s+IN\s*\(([^)]+)\)/i);
    if (inMatch) {
      const placeholders = inMatch[2].split(',').map((s) => s.trim());
      // Count the ? in the IN list
      const count = placeholders.filter((p) => p === '?').length;
      out.whereClauses.push({
        column: inMatch[1],
        operator: 'in',
        paramIndex: paramIdx,
      });
      paramIdx += count;
      continue;
    }

    // col IS NULL
    const isNullMatch = trimmedCond.match(/^(\w+)\s+IS\s+NULL$/i);
    if (isNullMatch) {
      out.whereClauses.push({
        column: isNullMatch[1],
        operator: 'is',
        paramIndex: -1,
        inlineValue: null,
      });
      continue;
    }

    // col IS NOT NULL
    const isNotNullMatch = trimmedCond.match(/^(\w+)\s+IS\s+NOT\s+NULL$/i);
    if (isNotNullMatch) {
      out.whereClauses.push({
        column: isNotNullMatch[1],
        operator: 'neq',
        paramIndex: -1,
        inlineValue: null,
      });
      continue;
    }

    // If we have an unrecognized condition with a ? we still consume it
    if (trimmedCond.includes('?')) {
      const qCount = (trimmedCond.match(/\?/g) || []).length;
      paramIdx += qCount;
    }
  }
}

/**
 * Split a WHERE string by AND, respecting parentheses.
 */
function splitByAnd(str: string): string[] {
  const results: string[] = [];
  let depth = 0;
  let current = '';

  // Tokenize by spaces to find AND at depth 0
  const tokens = str.split(/\s+/);
  for (const token of tokens) {
    // Track parentheses
    for (const ch of token) {
      if (ch === '(') depth++;
      if (ch === ')') depth--;
    }

    if (token.toUpperCase() === 'AND' && depth === 0) {
      results.push(current.trim());
      current = '';
    } else {
      current += (current ? ' ' : '') + token;
    }
  }
  if (current.trim()) results.push(current.trim());
  return results;
}

// ─── ORDER BY Parser ────────────────────────────────────────────────

function parseOrderBy(sql: string, out: ParsedSQL): void {
  const orderMatch = sql.match(/ORDER\s+BY\s+([\s\S]*?)(?:\s+LIMIT\b|$)/i);
  if (!orderMatch) return;

  const parts = orderMatch[1].split(',');
  for (const part of parts) {
    const trimmed = part.trim();
    // Skip complex ORDER BY expressions (CASE WHEN, etc.)
    if (/CASE\s+WHEN/i.test(trimmed)) continue;

    const m = trimmed.match(/^(\w+)(?:\s+(ASC|DESC))?$/i);
    if (m) {
      out.orderBy.push({
        column: m[1],
        ascending: m[2]?.toUpperCase() !== 'DESC',
      });
    }
  }
}

// ─── LIMIT Parser ───────────────────────────────────────────────────

function parseLimit(sql: string, out: ParsedSQL): void {
  const limitMatch = sql.match(/LIMIT\s+(\d+|\?)/i);
  if (!limitMatch) return;

  if (limitMatch[1] === '?') {
    out.limit = -1; // Will be filled from params
  } else {
    out.limit = parseInt(limitMatch[1], 10);
  }
}

// ─── Value Conversion Helpers ───────────────────────────────────────

/**
 * Convert a parameter value for a known boolean column.
 * SQLite: 0/1 → PostgreSQL: false/true
 */
export function convertBooleanParam(column: string, value: unknown): unknown {
  if (!BOOLEAN_COLUMNS.has(column)) return value;
  if (value === 1 || value === '1') return true;
  if (value === 0 || value === '0') return false;
  return value;
}

/**
 * Convert inline boolean values in WHERE clauses.
 * SQLite: "deleted = 0" → deleted = false, "is_active = 1" → is_active = true
 */
export function convertInlineBoolean(column: string, value: unknown): unknown {
  if (!BOOLEAN_COLUMNS.has(column)) return value;
  if (typeof value === 'number') {
    return value !== 0;
  }
  if (value === '1') return true;
  if (value === '0') return false;
  return value;
}
