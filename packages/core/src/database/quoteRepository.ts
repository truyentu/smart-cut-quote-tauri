/**
 * Quote Repository
 * CRUD operations for quotes
 */

import { query, execute } from './connection';
import type { Quote, QuoteInput } from './types';
import type { PaymentMethod, WorkshopStage } from '../types/reporting';
import { createAutoTaskForQuote, deleteAutoTaskForQuote } from './taskRepository';
import { getClientById } from './clientRepository';

/**
 * Get all quotes
 */
export async function getAllQuotes(): Promise<Quote[]> {
  return query<Quote>(
    'SELECT * FROM quotes ORDER BY created_at DESC'
  );
}

/**
 * Get quotes by status
 */
export async function getQuotesByStatus(status: string): Promise<Quote[]> {
  return query<Quote>(
    'SELECT * FROM quotes WHERE status = ? ORDER BY created_at DESC',
    [status]
  );
}

/**
 * Get quotes for a client
 */
export async function getQuotesByClient(clientId: string): Promise<Quote[]> {
  return query<Quote>(
    'SELECT * FROM quotes WHERE client_id = ? ORDER BY created_at DESC',
    [clientId]
  );
}

/**
 * Get quote by ID
 */
export async function getQuoteById(id: string): Promise<Quote | null> {
  const results = await query<Quote>(
    'SELECT * FROM quotes WHERE id = ?',
    [id]
  );
  return results.length > 0 ? results[0] : null;
}

/**
 * Get quote by quote number
 */
export async function getQuoteByNumber(quoteNumber: string): Promise<Quote | null> {
  const results = await query<Quote>(
    'SELECT * FROM quotes WHERE quote_number = ?',
    [quoteNumber]
  );
  return results.length > 0 ? results[0] : null;
}

/**
 * Generate next quote number for a prefix
 */
export async function generateQuoteNumber(prefix: string): Promise<string> {
  // Get current counter
  const counters = await query<{ prefix: string; last_number: number }>(
    'SELECT * FROM quote_counter WHERE prefix = ?',
    [prefix]
  );

  let nextNumber: number;

  if (counters.length === 0) {
    // Initialize counter
    nextNumber = 1;
    await execute(
      'INSERT INTO quote_counter (prefix, last_number) VALUES (?, ?)',
      [prefix, nextNumber]
    );
  } else {
    // Increment counter
    nextNumber = counters[0].last_number + 1;
    await execute(
      'UPDATE quote_counter SET last_number = ? WHERE prefix = ?',
      [nextNumber, prefix]
    );
  }

  return `${prefix}${nextNumber.toString().padStart(5, '0')}`;
}

/**
 * Create new quote
 */
export async function createQuote(input: QuoteInput): Promise<string> {
  const id = input.id || `quote_${Date.now()}`;
  const quoteNumber = input.quote_number || await generateQuoteNumber('Q');

  await execute(
    `INSERT INTO quotes (
      id, quote_number, client_id, status, validity_days,
      price_markup, material_markup, tax_rate, discount, hidden_discount,
      subtotal, total, notes, reference, data, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      quoteNumber,
      input.client_id || null,
      input.status || 'draft',
      input.validity_days || 7,
      input.price_markup || 0,
      input.material_markup || 0,
      input.tax_rate || 0,
      input.discount || 0,
      input.hidden_discount || 0,
      input.subtotal || 0,
      input.total || 0,
      input.notes || null,
      input.reference || null,
      input.data || null,
      input.created_by || null,
    ]
  );

  if (input.status === 'sent') {
    try {
      let clientName = 'Client';
      if (input.client_id) {
        const client = await getClientById(input.client_id);
        if (client) {
          clientName = client.company_name || 'Client';
        }
      }
      await createAutoTaskForQuote(id, quoteNumber, clientName);
    } catch {
      // Non-fatal if tasks table is unavailable in minimal test schemas
    }
  }

  return id;
}

/**
 * Update quote
 */
export async function updateQuote(id: string, input: Partial<QuoteInput>): Promise<void> {
  const updates: string[] = [];
  const values: any[] = [];

  const fields: (keyof QuoteInput)[] = [
    'client_id', 'status', 'validity_days',
    'price_markup', 'material_markup', 'tax_rate', 'discount', 'hidden_discount',
    'subtotal', 'total', 'notes', 'reference', 'data', 'created_by',
    'shop_stage', 'delivery_due_date', 'paid_amount', 'payment_method',
    'payment_note', 'payment_due_date', 'extra_cost', 'extra_cost_note',
  ];

  for (const field of fields) {
    if (input[field] !== undefined) {
      updates.push(`${field} = ?`);
      values.push(input[field]);
    }
  }

  if (updates.length === 0) return;

  updates.push("updated_at = datetime('now')");
  values.push(id);

  await execute(
    `UPDATE quotes SET ${updates.join(', ')} WHERE id = ?`,
    values
  );
}

/**
 * Update quote status
 * Automatically manages auto-tasks based on status changes
 */
export async function updateQuoteStatus(id: string, newStatus: string): Promise<void> {
  // Get current quote to check old status
  const quote = await getQuoteById(id);
  if (!quote) {
    throw new Error('Quote not found');
  }

  const oldStatus = quote.status;

  // Reset production & shop_stage when changing to 'sent' or 'rejected'
  if (newStatus === 'sent' || newStatus === 'rejected') {
    await execute(
      `UPDATE quotes
       SET status = ?,
           production_status = NULL,
           production_started_at = NULL,
           production_completed_at = NULL,
           shop_stage = NULL,
           updated_at = datetime('now')
       WHERE id = ?`,
      [newStatus, id]
    );
  } else if (newStatus === 'accepted') {
    // Initialize shop_stage to 'waiting_cut' if not yet assigned
    await execute(
      `UPDATE quotes
       SET status = ?,
           shop_stage = COALESCE(shop_stage, 'waiting_cut'),
           updated_at = datetime('now')
       WHERE id = ?`,
      [newStatus, id]
    );
  } else {
    await execute(
      "UPDATE quotes SET status = ?, updated_at = datetime('now') WHERE id = ?",
      [newStatus, id]
    );
  }

  // Auto-task logic:
  // 1. If changing TO 'sent' from any other status -> create auto task
  if (newStatus === 'sent' && oldStatus !== 'sent') {
    let clientName = 'Khách hàng';
    let clientPhone: string | undefined;
    if (quote.client_id) {
      const client = await getClientById(quote.client_id);
      if (client) {
        clientName = client.company_name || 'Khách hàng';
        clientPhone = client.phone || undefined;
      }
    }

    await createAutoTaskForQuote(id, quote.quote_number, clientName, {
      clientPhone,
      quoteTotal: typeof quote.total === 'number' ? quote.total : undefined,
    });
  }

  // 2. If changing FROM 'sent' to any other status -> delete auto task
  if (oldStatus === 'sent' && newStatus !== 'sent') {
    await deleteAutoTaskForQuote(id);
  }
}

/**
 * Delete quote
 */
export async function deleteQuote(id: string): Promise<void> {
  await execute('DELETE FROM quotes WHERE id = ?', [id]);
}

/**
 * Duplicate quote
 */
export async function duplicateQuote(id: string): Promise<string> {
  const original = await getQuoteById(id);
  if (!original) {
    throw new Error('Quote not found');
  }

  // Get prefix from quote number
  const prefix = original.quote_number.replace(/\d+$/, '');
  const newQuoteNumber = await generateQuoteNumber(prefix);
  const newId = `quote_${Date.now()}`;

  await execute(
    `INSERT INTO quotes (
      id, quote_number, client_id, status, validity_days,
      price_markup, material_markup, tax_rate, discount, hidden_discount,
      subtotal, total, notes, reference, data, created_by
    ) VALUES (?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      newId,
      newQuoteNumber,
      original.client_id,
      original.validity_days,
      original.price_markup,
      original.material_markup,
      original.tax_rate,
      original.discount,
      original.hidden_discount,
      original.subtotal,
      original.total,
      original.notes,
      original.reference,
      original.data,
      original.created_by,
    ]
  );

  return newId;
}

/**
 * Search quotes
 */
export async function searchQuotes(searchTerm: string): Promise<Quote[]> {
  return query<Quote>(
    `SELECT q.* FROM quotes q
     LEFT JOIN clients c ON q.client_id = c.id
     WHERE q.quote_number LIKE ? OR c.company_name LIKE ?
     ORDER BY q.created_at DESC`,
    [`%${searchTerm}%`, `%${searchTerm}%`]
  );
}

/**
 * Get quote statistics
 */
export async function getQuoteStats(): Promise<{
  total: number;
  draft: number;
  sent: number;
  accepted: number;
  rejected: number;
  total_value: number;
}> {
  const stats = await query<{ status: string; count: number; total: number }>(
    `SELECT status, COUNT(*) as count, SUM(total) as total
     FROM quotes
     GROUP BY status`
  );

  const result = {
    total: 0,
    draft: 0,
    sent: 0,
    accepted: 0,
    rejected: 0,
    total_value: 0,
  };

  stats.forEach(s => {
    result.total += s.count;
    result.total_value += s.total || 0;
    if (s.status === 'draft') result.draft = s.count;
    if (s.status === 'sent') result.sent = s.count;
    if (s.status === 'accepted') result.accepted = s.count;
    if (s.status === 'rejected') result.rejected = s.count;
  });

  return result;
}

/**
 * Start production for a quote
 * Sets production_status to 'in_production' and records start time
 */
export async function startProduction(quoteId: string): Promise<void> {
  const sql = `
    UPDATE quotes
    SET production_status = 'in_production',
        shop_stage = CASE
          WHEN shop_stage IS NULL OR shop_stage = 'waiting_cut' THEN 'laser_cut'
          ELSE shop_stage
        END,
        production_started_at = COALESCE(production_started_at, datetime('now')),
        updated_at = datetime('now')
    WHERE id = ?
  `;
  await execute(sql, [quoteId]);
}

/**
 * Complete production for a quote
 * Sets production_status to 'completed', shop_stage to 'delivered', and records completion time
 */
export async function completeProduction(quoteId: string): Promise<void> {
  const sql = `
    UPDATE quotes
    SET production_status = 'completed',
        shop_stage = 'delivered',
        production_completed_at = datetime('now'),
        updated_at = datetime('now')
    WHERE id = ?
  `;
  await execute(sql, [quoteId]);
}

/**
 * Update explicit Mini-ERP workshop stage (1-click jump without blind cycling)
 * Keeps legacy `production_status` synchronized for backward compatibility.
 */
export async function updateQuoteShopStage(
  quoteId: string,
  stage: WorkshopStage,
): Promise<void> {
  if (stage === 'delivered') {
    await execute(
      `UPDATE quotes
       SET shop_stage = 'delivered',
           production_status = 'completed',
           production_started_at = COALESCE(production_started_at, datetime('now')),
           production_completed_at = COALESCE(production_completed_at, datetime('now')),
           updated_at = datetime('now')
       WHERE id = ?`,
      [quoteId],
    );
    return;
  }

  if (stage === 'waiting_cut') {
    await execute(
      `UPDATE quotes
       SET shop_stage = 'waiting_cut',
           production_status = NULL,
           production_completed_at = NULL,
           updated_at = datetime('now')
       WHERE id = ?`,
      [quoteId],
    );
    return;
  }

  // laser_cut | bending | outsource | ready_ship => in_production
  await execute(
    `UPDATE quotes
     SET shop_stage = ?,
         production_status = 'in_production',
         production_started_at = COALESCE(production_started_at, datetime('now')),
         production_completed_at = NULL,
         updated_at = datetime('now')
     WHERE id = ?`,
    [stage, quoteId],
  );
}

/**
 * Update promised delivery date (YYYY-MM-DD or NULL to clear)
 */
export async function updateQuoteDeliveryDueDate(
  quoteId: string,
  deliveryDueDate: string | null,
): Promise<void> {
  await execute(
    `UPDATE quotes
     SET delivery_due_date = ?,
         updated_at = datetime('now')
     WHERE id = ?`,
    [deliveryDueDate || null, quoteId],
  );
}

/**
 * Record cumulative deposit / payment collected on an order
 */
export async function recordQuotePayment(
  quoteId: string,
  input: {
    paidAmount: number;
    paymentMethod?: PaymentMethod | null;
    paymentNote?: string | null;
    paymentDueDate?: string | null;
  },
): Promise<void> {
  const safePaid = Math.max(0, Number(input.paidAmount) || 0);
  await execute(
    `UPDATE quotes
     SET paid_amount = ?,
         payment_method = COALESCE(?, payment_method),
         payment_note = ?,
         payment_due_date = CASE WHEN ? IS NOT NULL THEN ? ELSE payment_due_date END,
         updated_at = datetime('now')
     WHERE id = ?`,
    [
      safePaid,
      input.paymentMethod ?? null,
      input.paymentNote?.trim() || null,
      input.paymentDueDate !== undefined ? (input.paymentDueDate || '') : null,
      input.paymentDueDate || null,
      quoteId,
    ],
  );
}

/**
 * Record actual subcontracting / rework extra cost on an order (deducted from real gross profit)
 */
export async function updateQuoteExtraCost(
  quoteId: string,
  input: {
    extraCost: number;
    extraCostNote?: string | null;
  },
): Promise<void> {
  const safeCost = Math.max(0, Number(input.extraCost) || 0);
  await execute(
    `UPDATE quotes
     SET extra_cost = ?,
         extra_cost_note = ?,
         updated_at = datetime('now')
     WHERE id = ?`,
    [safeCost, input.extraCostNote?.trim() || null, quoteId],
  );
}

/**
 * Get draft quotes (not sent to client yet)
 * Limited to 50 most recent by default
 */
export async function getDraftQuotes(limit: number = 50): Promise<Quote[]> {
  const sql = `
    SELECT * FROM quotes
    WHERE status = 'draft' AND deleted = 0
    ORDER BY updated_at DESC
    LIMIT ?
  `;
  return query<Quote>(sql, [limit]);
}

/**
 * Get active quotes with priority sorting
 * Includes: sent, accepted quotes (excluding completed/rejected)
 * Priority order:
 * 1. Accepted waiting for production
 * 2. In production
 * 3. Sent (waiting client response)
 * 4. Rejected
 * 5. Completed
 */
export async function getActiveQuotes(limit: number = 100): Promise<Quote[]> {
  const sql = `
    SELECT * FROM quotes
    WHERE status IN ('sent', 'accepted', 'rejected')
      AND deleted = 0
    ORDER BY
      -- Priority 1: Accepted waiting for production
      CASE WHEN status = 'accepted' AND production_status IS NULL THEN 1
      -- Priority 2: In production
      WHEN production_status = 'in_production' THEN 2
      -- Priority 3: Sent (waiting client response)
      WHEN status = 'sent' THEN 3
      -- Priority 4: Rejected
      WHEN status = 'rejected' THEN 4
      -- Priority 5: Completed
      WHEN production_status = 'completed' THEN 5
      ELSE 6 END,
      updated_at DESC
    LIMIT ?
  `;
  return query<Quote>(sql, [limit]);
}

/**
 * Soft delete a quote (mark as deleted instead of removing)
 */
export async function softDeleteQuote(quoteId: string): Promise<void> {
  const sql = `
    UPDATE quotes
    SET deleted = 1,
        deleted_at = datetime('now'),
        updated_at = datetime('now')
    WHERE id = ?
  `;
  await execute(sql, [quoteId]);
}

/**
 * Restore a soft-deleted quote
 */
export async function restoreQuote(quoteId: string): Promise<void> {
  const sql = `
    UPDATE quotes
    SET deleted = 0,
        deleted_at = NULL,
        updated_at = datetime('now')
    WHERE id = ?
  `;
  await execute(sql, [quoteId]);
}

// =====================================================
// Quote Revision History
// =====================================================

export interface QuoteRevision {
  id: string;
  quote_id: string;
  revision_number: number;
  data: string;
  total: number;
  change_summary: string | null;
  created_at: string;
}

/**
 * Create a quote revision snapshot
 */
export async function createQuoteRevision(
  quoteId: string,
  revisionNumber: number,
  data: string,
  total: number,
  changeSummary?: string
): Promise<void> {
  const id = `rev_${Date.now()}_${revisionNumber}`;
  await execute(
    `INSERT INTO quote_revisions (id, quote_id, revision_number, data, total, change_summary)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [id, quoteId, revisionNumber, data, total, changeSummary || null]
  );
}

/**
 * Get all revisions for a quote (newest first)
 */
export async function getQuoteRevisions(quoteId: string): Promise<QuoteRevision[]> {
  return query<QuoteRevision>(
    'SELECT * FROM quote_revisions WHERE quote_id = ? ORDER BY revision_number DESC',
    [quoteId]
  );
}

/**
 * Get the latest revision number for a quote
 */
export async function getLatestRevisionNumber(quoteId: string): Promise<number> {
  const result = await query<{ max_rev: number | null }>(
    'SELECT MAX(revision_number) as max_rev FROM quote_revisions WHERE quote_id = ?',
    [quoteId]
  );
  return result.length > 0 && result[0].max_rev != null ? result[0].max_rev : 0;
}

// =====================================================
// Quote Expiry & Follow-up
// =====================================================

export interface ExpiringQuote {
  id: string;
  quote_number: string;
  client_id: string | null;
  client_name: string;
  total: number;
  created_at: string;
  validity_days: number;
  expiry_date: string;
}

/**
 * Get quotes expiring within N days
 * Expiry = created_at + validity_days
 */
export async function getExpiringQuotes(withinDays: number = 3): Promise<ExpiringQuote[]> {
  const sql = `
    SELECT q.id, q.quote_number, q.client_id, q.total, q.created_at,
           COALESCE(q.validity_days, 30) as validity_days,
           date(q.created_at, '+' || COALESCE(q.validity_days, 30) || ' days') as expiry_date,
           COALESCE(c.company_name, '') as client_name
    FROM quotes q
    LEFT JOIN clients c ON q.client_id = c.id
    WHERE q.status = 'sent' AND q.deleted = 0
      AND date(q.created_at, '+' || COALESCE(q.validity_days, 30) || ' days') <= date('now', '+' || ? || ' days')
      AND date(q.created_at, '+' || COALESCE(q.validity_days, 30) || ' days') >= date('now')
    ORDER BY expiry_date ASC
  `;
  return query<ExpiringQuote>(sql, [withinDays]);
}

/**
 * Get expired quotes (past validity, still "sent")
 */
export async function getExpiredQuotes(): Promise<ExpiringQuote[]> {
  const sql = `
    SELECT q.id, q.quote_number, q.client_id, q.total, q.created_at,
           COALESCE(q.validity_days, 30) as validity_days,
           date(q.created_at, '+' || COALESCE(q.validity_days, 30) || ' days') as expiry_date,
           COALESCE(c.company_name, '') as client_name
    FROM quotes q
    LEFT JOIN clients c ON q.client_id = c.id
    WHERE q.status = 'sent' AND q.deleted = 0
      AND date(q.created_at, '+' || COALESCE(q.validity_days, 30) || ' days') < date('now')
    ORDER BY expiry_date DESC
    LIMIT 20
  `;
  return query<ExpiringQuote>(sql);
}

export default {
  getAllQuotes,
  getQuotesByStatus,
  getQuotesByClient,
  getQuoteById,
  getQuoteByNumber,
  generateQuoteNumber,
  createQuote,
  updateQuote,
  updateQuoteStatus,
  deleteQuote,
  duplicateQuote,
  searchQuotes,
  getQuoteStats,
  // Production & Mini-ERP tracking
  startProduction,
  completeProduction,
  updateQuoteShopStage,
  updateQuoteDeliveryDueDate,
  recordQuotePayment,
  updateQuoteExtraCost,
  // Dashboard queries
  getDraftQuotes,
  getActiveQuotes,
  // Soft delete
  softDeleteQuote,
  restoreQuote,
  // Revision history
  createQuoteRevision,
  getQuoteRevisions,
  getLatestRevisionNumber,
  // Expiry tracking
  getExpiringQuotes,
  getExpiredQuotes,
};
