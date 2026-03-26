/**
 * Task Migration Helper
 * Utility to populate auto-tasks for existing 'sent' quotes
 */

import { query, execute } from './connection';
import { createAutoTaskForQuote } from './taskRepository';
import { getClientById } from './clientRepository';

/**
 * Create auto-tasks for all existing quotes with status = 'sent'
 * This is useful for migrating existing data or fixing missing tasks
 */
export async function populateAutoTasksForSentQuotes(): Promise<number> {
  // Get all quotes with status = 'sent'
  const sentQuotes = await query<{
    id: string;
    quote_number: string;
    client_id: string | null;
  }>(
    `SELECT id, quote_number, client_id
     FROM quotes
     WHERE status = 'sent'`
  );

  let tasksCreated = 0;

  for (const quote of sentQuotes) {
    try {
      // Get client name
      let clientName = 'Client';
      if (quote.client_id) {
        const client = await getClientById(quote.client_id);
        if (client) {
          clientName = client.company_name || 'Client';
        }
      }

      // Create auto task (will skip if already exists)
      await createAutoTaskForQuote(quote.id, quote.quote_number, clientName);
      tasksCreated++;
    } catch (err) {
      console.error(`Failed to create auto task for quote ${quote.quote_number}:`, err);
    }
  }

  console.log(`✅ Created ${tasksCreated} auto-tasks for sent quotes`);
  return tasksCreated;
}

/**
 * Clean up orphaned auto-tasks
 * Deletes auto-tasks for quotes that are no longer in 'sent' status
 */
export async function cleanupOrphanedAutoTasks(): Promise<number> {
  try {
    console.log('🧹 Cleaning up orphaned auto-tasks...');

    // Delete auto-tasks where quote is not in 'sent' status
    await execute(`
      DELETE FROM tasks
      WHERE type = 'auto'
        AND quote_id NOT IN (
          SELECT id FROM quotes WHERE status = 'sent'
        )
    `);

    // Count how many were deleted by checking remaining auto-tasks
    const remaining = await query<{ count: number }>(`
      SELECT COUNT(*) as count FROM tasks WHERE type = 'auto'
    `);

    console.log(`✅ Cleaned up orphaned auto-tasks`);
    return 0; // Can't get actual delete count from execute
  } catch (err) {
    console.error('Failed to cleanup orphaned auto-tasks:', err);
    throw err;
  }
}

export default {
  populateAutoTasksForSentQuotes,
  cleanupOrphanedAutoTasks,
};
