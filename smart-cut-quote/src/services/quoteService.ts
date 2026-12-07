/**
 * Quote Service
 * Handles saving and loading quotes from database
 */

import {
  createQuote,
  updateQuote,
  getQuoteById,
  getAllQuotes,
  deleteQuote,
  generateQuoteNumber,
  Quote as DbQuote,
  QuoteInput,
  getAppSettings,
} from './database';
import { DxfFile, Client, NestingResult, QuoteSummary } from '../types/quote';
import type { PaymentMethod, WorkshopStage } from '@smart-cut/core/types/reporting';
import { parseSqliteDateSafe, resolveWorkshopStage } from '@smart-cut/core/services/miniErpHelpers';

export interface SavedQuote {
  id: string;
  quoteNumber: string;
  clientId: string;
  clientName: string;
  clientPhone?: string;
  company: string;
  files: DxfFile[];
  nestingResult?: NestingResult;
  summary?: QuoteSummary;
  total?: number;
  status: 'draft' | 'sent' | 'accepted' | 'rejected';
  productionStatus?: 'in_production' | 'completed' | null;
  productionStartedAt?: Date;
  productionCompletedAt?: Date;
  // Mini-ERP v1 fields (Migration v10)
  shopStage?: WorkshopStage | null;
  deliveryDueDate?: string | null;
  paidAmount?: number;
  paymentMethod?: PaymentMethod | null;
  paymentNote?: string | null;
  extraCost?: number;
  extraCostNote?: string | null;
  createdAt: Date;
  updatedAt: Date;
  validUntil?: Date;
  notes?: string;
  internalNotes?: string;
}

// Quote data stored in JSON blob
interface QuoteDataBlob {
  client: Client;
  files: DxfFile[];
  nestingResult?: NestingResult;
  summary?: QuoteSummary;
}

/**
 * Save a new quote to database
 */
export async function saveQuote(
  client: Client,
  files: DxfFile[],
  nestingResult?: NestingResult,
  summary?: QuoteSummary,
  notes?: string,
  validityDays?: number
): Promise<SavedQuote> {
  // Get settings for defaults
  const settings = await getAppSettings();
  const validity = validityDays || settings.default_validity_days;

  // Generate quote number
  const quoteNumber = await generateQuoteNumber('Q');

  // Prepare data blob
  const dataBlob: QuoteDataBlob = {
    client,
    files,
    nestingResult,
    summary,
  };

  // Prepare quote input
  const quoteInput: QuoteInput = {
    quote_number: quoteNumber,
    client_id: client.id,
    status: 'sent', // Changed from 'draft' to 'sent' when saving quote
    validity_days: validity,
    price_markup: settings.default_price_markup,
    material_markup: settings.default_material_markup,
    tax_rate: summary?.taxRate ?? settings.default_tax_rate,
    discount: summary?.discountAmount ?? 0,
    hidden_discount: 0,
    subtotal: summary?.subtotal || 0,
    total: summary?.total || 0,
    notes,
    data: JSON.stringify(dataBlob),
    created_by: 'ADMIN',
  };

  // Save to database
  const quoteId = await createQuote(quoteInput);

  // Calculate validity date
  const validUntil = new Date();
  validUntil.setDate(validUntil.getDate() + validity);

  // Return saved quote
  return {
    id: quoteId,
    quoteNumber,
    clientId: client.id,
    clientName: client.name,
    company: client.company || '',
    files,
    nestingResult,
    summary,
    status: 'sent',
    createdAt: new Date(),
    updatedAt: new Date(),
    validUntil,
    notes,
  };
}

/**
 * Update existing quote
 */
export async function updateSavedQuote(
  quoteId: string,
  updates: {
    files?: DxfFile[];
    nestingResult?: NestingResult;
    summary?: QuoteSummary;
    status?: 'draft' | 'sent' | 'accepted' | 'rejected';
    notes?: string;
    internalNotes?: string;
    discount?: number;
    hiddenDiscount?: number;
  }
): Promise<void> {
  // Get current quote to merge data
  const currentQuote = await getQuoteById(quoteId);
  if (!currentQuote) {
    throw new Error('Quote not found');
  }

  // Parse current data
  const currentData: QuoteDataBlob = currentQuote.data
    ? JSON.parse(currentQuote.data)
    : { client: { id: '', name: '' }, files: [] };

  // Merge updates into data
  // Explicit undefined clears invalidated CAD calculations; omitted fields keep them.
  const hasNestingUpdate = Object.prototype.hasOwnProperty.call(updates, 'nestingResult');
  const hasSummaryUpdate = Object.prototype.hasOwnProperty.call(updates, 'summary');
  const newData: QuoteDataBlob = {
    client: currentData.client,
    files: updates.files || currentData.files,
    nestingResult: hasNestingUpdate ? updates.nestingResult : currentData.nestingResult,
    summary: hasSummaryUpdate ? updates.summary : currentData.summary,
  };

  // Prepare update input
  const updateInput: QuoteInput = {
    data: JSON.stringify(newData),
  };

  if (hasSummaryUpdate) {
    updateInput.subtotal = updates.summary?.subtotal ?? 0;
    updateInput.total = updates.summary?.total ?? 0;
    if (updates.summary?.taxRate !== undefined) {
      updateInput.tax_rate = updates.summary.taxRate;
    }
    if (updates.summary?.discountAmount !== undefined && updates.discount === undefined) {
      updateInput.discount = updates.summary.discountAmount;
    }
  }

  if (updates.status) {
    updateInput.status = updates.status;
  }

  if (updates.notes !== undefined) {
    updateInput.notes = updates.notes;
  }

  if (updates.discount !== undefined) {
    updateInput.discount = updates.discount;
  }

  if (updates.hiddenDiscount !== undefined) {
    updateInput.hidden_discount = updates.hiddenDiscount;
  }

  await updateQuote(quoteId, updateInput);
}

/**
 * Load quote from database
 */
export async function loadQuote(quoteId: string): Promise<SavedQuote | null> {
  const dbQuote = await getQuoteById(quoteId);
  if (!dbQuote) return null;

  return convertDbQuoteToSavedQuote(dbQuote);
}

/**
 * Get all quotes from database
 */
export async function getAllSavedQuotes(): Promise<SavedQuote[]> {
  const dbQuotes = await getAllQuotes();
  return dbQuotes.map(convertDbQuoteToSavedQuote);
}

/**
 * Delete quote from database
 */
export async function deleteSavedQuote(quoteId: string): Promise<void> {
  await deleteQuote(quoteId);
}

/**
 * Convert database quote to SavedQuote
 */
function convertDbQuoteToSavedQuote(dbQuote: DbQuote): SavedQuote {
  // Parse data blob
  const dataBlob: QuoteDataBlob = dbQuote.data
    ? JSON.parse(dbQuote.data)
    : { client: { id: '', name: '' }, files: [] };

  return {
    id: dbQuote.id,
    quoteNumber: dbQuote.quote_number,
    clientId: dbQuote.client_id || '',
    clientName: dataBlob.client?.name || '',
    clientPhone: dataBlob.client?.phone || '',
    company: dataBlob.client?.company || '',
    files: dataBlob.files || [],
    nestingResult: dataBlob.nestingResult,
    summary: dataBlob.summary,
    total: typeof dbQuote.total === 'number' ? dbQuote.total : dataBlob.summary?.total || 0,
    status: dbQuote.status as SavedQuote['status'],
    productionStatus: (dbQuote.production_status as 'in_production' | 'completed') || null,
    productionStartedAt: dbQuote.production_started_at
      ? parseSqliteDateSafe(dbQuote.production_started_at) || undefined
      : undefined,
    productionCompletedAt: dbQuote.production_completed_at
      ? parseSqliteDateSafe(dbQuote.production_completed_at) || undefined
      : undefined,
    shopStage:
      dbQuote.status === 'accepted'
        ? resolveWorkshopStage(dbQuote.shop_stage, dbQuote.production_status, dbQuote.status)
        : null,
    deliveryDueDate: dbQuote.delivery_due_date || null,
    paidAmount: Number(dbQuote.paid_amount) || 0,
    paymentMethod: (dbQuote.payment_method as PaymentMethod) || null,
    paymentNote: dbQuote.payment_note || null,
    extraCost: Number(dbQuote.extra_cost) || 0,
    extraCostNote: dbQuote.extra_cost_note || null,
    createdAt: parseSqliteDateSafe(dbQuote.created_at) || new Date(),
    updatedAt: parseSqliteDateSafe(dbQuote.updated_at) || new Date(),
    validUntil: dbQuote.validity_days
      ? new Date(Date.now() + dbQuote.validity_days * 24 * 60 * 60 * 1000)
      : undefined,
    notes: dbQuote.notes,
  };
}

export default {
  saveQuote,
  updateSavedQuote,
  loadQuote,
  getAllSavedQuotes,
  deleteSavedQuote,
};
