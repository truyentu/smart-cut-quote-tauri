/**
 * Task Migration Helper
 * Utility to populate auto-tasks for existing 'sent' quotes and prune stale auto-tasks
 */

import { execute, query } from './connection';
import { createAutoTaskForQuote } from './taskRepository';
import { getClientById } from './clientRepository';

/**
 * Create auto-tasks for all existing non-deleted quotes with status = 'sent'
 */
export async function populateAutoTasksForSentQuotes(): Promise<number> {
  const sentQuotes = await query<{
    id: string;
    quote_number: string;
    client_id: string | null;
    total: number | null;
  }>(
    `SELECT id, quote_number, client_id, total
     FROM quotes
     WHERE status = 'sent' AND COALESCE(deleted, 0) = 0`,
  );

  let tasksCreated = 0;

  for (const quote of sentQuotes) {
    try {
      let clientName = 'Khách hàng';
      let clientPhone: string | undefined;
      if (quote.client_id) {
        const client = await getClientById(quote.client_id);
        if (client) {
          clientName = client.company_name || 'Khách hàng';
          clientPhone = client.phone || undefined;
        }
      }

      await createAutoTaskForQuote(quote.id, quote.quote_number, clientName, {
        clientPhone,
        quoteTotal: typeof quote.total === 'number' ? quote.total : undefined,
      });
      tasksCreated++;
    } catch {
      // Non-fatal per quote
    }
  }

  return tasksCreated;
}

/**
 * Clean up orphaned auto-tasks for quotes that are no longer active in 'sent' status
 */
export async function cleanupOrphanedAutoTasks(): Promise<number> {
  await execute(`
    DELETE FROM tasks
    WHERE type = 'auto'
      AND (
        quote_id IS NULL
        OR quote_id NOT IN (
          SELECT id FROM quotes WHERE status = 'sent' AND COALESCE(deleted, 0) = 0
        )
      )
  `);
  return 0;
}

export default {
  populateAutoTasksForSentQuotes,
  cleanupOrphanedAutoTasks,
};
