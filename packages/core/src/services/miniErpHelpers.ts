/**
 * Pure domain helpers for Workshop Mini-ERP v1
 * - Shop stage metadata & legacy production_status mapping
 * - SQLite UTC timestamp formatting (fixes UTC+7 / ' ' vs 'T' boundary bugs)
 * - Overdue receivables & delivery deadline calculations
 * - 1-click Vietnamese Zalo debt reconciliation message builder
 */

import type {
  CustomerDebtSummary,
  WorkshopMonthlyExpense,
  WorkshopStage,
} from '../types/reporting';

export interface WorkshopStageMeta {
  key: WorkshopStage;
  order: number;
  labelVi: string;
  labelEn: string;
  shortVi: string;
  shortEn: string;
  bgColor: string;
  textColor: string;
}

export const WORKSHOP_STAGES: ReadonlyArray<WorkshopStageMeta> = [
  {
    key: 'waiting_cut',
    order: 1,
    labelVi: '1. Chờ cắt',
    labelEn: '1. Waiting Cut',
    shortVi: 'Chờ cắt',
    shortEn: 'Waiting Cut',
    bgColor: '#f1f5f9',
    textColor: '#475569',
  },
  {
    key: 'laser_cut',
    order: 2,
    labelVi: '2. ⚡ Đang cắt Laser',
    labelEn: '2. ⚡ Laser Cutting',
    shortVi: 'Cắt Laser',
    shortEn: 'Laser Cut',
    bgColor: 'rgba(25, 118, 210, 0.12)',
    textColor: '#1976d2',
  },
  {
    key: 'bending',
    order: 3,
    labelVi: '3. 📐 Đang chấn/Hàn',
    labelEn: '3. 📐 Bending/Welding',
    shortVi: 'Chấn/Hàn',
    shortEn: 'Bending',
    bgColor: 'rgba(217, 119, 6, 0.14)',
    textColor: '#b45309',
  },
  {
    key: 'outsource',
    order: 4,
    labelVi: '4. 🎨 Sơn/Mạ ngoài',
    labelEn: '4. 🎨 Outsourced Coat',
    shortVi: 'Sơn/Mạ ngoài',
    shortEn: 'Outsourced',
    bgColor: 'rgba(124, 58, 237, 0.12)',
    textColor: '#7c3aed',
  },
  {
    key: 'ready_ship',
    order: 5,
    labelVi: '5. 📦 Chờ giao',
    labelEn: '5. 📦 Ready to Ship',
    shortVi: 'Chờ giao',
    shortEn: 'Ready Ship',
    bgColor: 'rgba(22, 163, 74, 0.12)',
    textColor: '#15803d',
  },
  {
    key: 'delivered',
    order: 6,
    labelVi: '✓ Đã giao xong',
    labelEn: '✓ Delivered',
    shortVi: 'Đã giao',
    shortEn: 'Delivered',
    bgColor: 'rgba(22, 163, 74, 0.18)',
    textColor: '#15803d',
  },
];

const VALID_STAGE_SET = new Set<WorkshopStage>(WORKSHOP_STAGES.map((s) => s.key));

export function isWorkshopStage(value: unknown): value is WorkshopStage {
  return typeof value === 'string' && VALID_STAGE_SET.has(value as WorkshopStage);
}

export function getWorkshopStageMeta(stage: WorkshopStage | null | undefined): WorkshopStageMeta {
  const found = WORKSHOP_STAGES.find((s) => s.key === stage);
  return found || WORKSHOP_STAGES[0];
}

/**
 * Resolve effective WorkshopStage from explicit `shop_stage` or fallback to legacy `production_status`.
 */
export function resolveWorkshopStage(
  shopStage?: string | null,
  productionStatus?: string | null,
  quoteStatus?: string | null,
): WorkshopStage {
  if (isWorkshopStage(shopStage)) return shopStage;
  if (productionStatus === 'completed') return 'delivered';
  if (productionStatus === 'in_production') return 'laser_cut';
  if (quoteStatus === 'accepted') return 'waiting_cut';
  return 'waiting_cut';
}

/**
 * Format a JS Date as SQLite UTC datetime string `'YYYY-MM-DD HH:MM:SS'`
 * so lexical comparison against `datetime('now')` is 100% exact.
 */
export function formatSqlUtcDateTime(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ` +
    `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`
  );
}

/**
 * Parse SQLite `'YYYY-MM-DD HH:MM:SS'` (UTC) or ISO timestamp safely to JS Date.
 */
export function parseSqliteDateSafe(raw?: string | null): Date | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const [y, m, d] = trimmed.split('-').map(Number);
    return new Date(y, m - 1, d, 0, 0, 0, 0);
  }
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(trimmed)) {
    const parsed = new Date(trimmed.replace(' ', 'T') + 'Z');
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Format local YYYY-MM month key (e.g. '2026-12').
 */
export function formatMonthKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

/**
 * Format local YYYY-MM-DD date string.
 */
export function formatLocalYmdDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Get previous YYYY-MM month key (e.g. '2026-01' -> '2025-12').
 */
export function getPreviousMonthKey(monthKey: string): string {
  const [yStr, mStr] = monthKey.split('-');
  const y = Number(yStr) || new Date().getFullYear();
  const m = Number(mStr) || 1;
  const prev = new Date(y, m - 2, 1);
  return formatMonthKey(prev);
}

/**
 * Build N consecutive YYYY-MM month keys ending at `endDate`'s month (ascending).
 */
export function getTrailingMonthKeys(endDate: Date, count: number = 5): string[] {
  const keys: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(endDate.getFullYear(), endDate.getMonth() - i, 1);
    keys.push(formatMonthKey(d));
  }
  return keys;
}

/**
 * Compute sum of all 6 workshop monthly fixed overhead buckets.
 */
export function computeMonthlyExpenseTotal(expense: {
  rentCost?: number;
  payrollCost?: number;
  electricityCost?: number;
  gasCost?: number;
  consumablesCost?: number;
  machineLoanCost?: number;
}): number {
  return (
    Math.max(0, Number(expense.rentCost) || 0) +
    Math.max(0, Number(expense.payrollCost) || 0) +
    Math.max(0, Number(expense.electricityCost) || 0) +
    Math.max(0, Number(expense.gasCost) || 0) +
    Math.max(0, Number(expense.consumablesCost) || 0) +
    Math.max(0, Number(expense.machineLoanCost) || 0)
  );
}

export function createEmptyMonthlyExpense(monthKey: string): WorkshopMonthlyExpense {
  return {
    monthKey,
    rentCost: 0,
    payrollCost: 0,
    electricityCost: 0,
    gasCost: 0,
    consumablesCost: 0,
    machineLoanCost: 0,
    totalOverhead: 0,
    notes: null,
    updatedAt: null,
  };
}

/**
 * Calculate overdue debt days for an accepted order with remaining balance > 0.
 * Priority:
 *  1. Explicit `paymentDueDate` (if past today -> overdue days)
 *  2. Delivered order (`shopStage === 'delivered'`): overdue if delivered > 7 days ago
 *  3. Order with `deliveryDueDate` already passed > 3 days ago while still unpaid
 */
export function computeOrderOverdueDays(
  order: {
    total: number;
    paidAmount: number;
    shopStage?: WorkshopStage | null;
    paymentDueDate?: string | null;
    deliveryDueDate?: string | null;
    productionCompletedAt?: string | null;
    updatedAt?: string | null;
    createdAt?: string | null;
  },
  now: Date = new Date(),
): number {
  const remaining = Math.max(0, (Number(order.total) || 0) - (Number(order.paidAmount) || 0));
  if (remaining <= 0) return 0;

  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const DAY_MS = 24 * 60 * 60 * 1000;

  if (order.paymentDueDate) {
    const due = parseSqliteDateSafe(order.paymentDueDate);
    if (due) {
      const dueMidnight = new Date(due.getFullYear(), due.getMonth(), due.getDate()).getTime();
      const diffDays = Math.floor((todayMidnight - dueMidnight) / DAY_MS);
      return diffDays > 0 ? diffDays : 0;
    }
  }

  if (order.shopStage === 'delivered') {
    const refDate =
      parseSqliteDateSafe(order.productionCompletedAt) ||
      parseSqliteDateSafe(order.updatedAt) ||
      parseSqliteDateSafe(order.createdAt);
    if (refDate) {
      const refMidnight = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate()).getTime();
      const elapsedDays = Math.floor((todayMidnight - refMidnight) / DAY_MS);
      // Grace period: 7 days post-delivery before flagging overdue debt
      return elapsedDays > 7 ? elapsedDays - 7 : 0;
    }
  }

  if (order.deliveryDueDate) {
    const deliveryDue = parseSqliteDateSafe(order.deliveryDueDate);
    if (deliveryDue) {
      const dueMidnight = new Date(deliveryDue.getFullYear(), deliveryDue.getMonth(), deliveryDue.getDate()).getTime();
      const elapsed = Math.floor((todayMidnight - dueMidnight) / DAY_MS);
      return elapsed > 3 ? elapsed : 0;
    }
  }

  return 0;
}

/**
 * Compute human-readable delivery deadline status for Dashboard QuoteGrid.
 */
export function computeDeliveryBadge(
  deliveryDueDate: string | null | undefined,
  shopStage: WorkshopStage,
  isVi: boolean,
  now: Date = new Date(),
): { label: string; isLate: boolean; isToday: boolean; isDone: boolean } {
  if (shopStage === 'delivered') {
    return {
      label: isVi ? '✓ Đã giao xong' : '✓ Delivered',
      isLate: false,
      isToday: false,
      isDone: true,
    };
  }
  if (!deliveryDueDate) {
    return {
      label: isVi ? '+ Hẹn giao' : '+ Set Due',
      isLate: false,
      isToday: false,
      isDone: false,
    };
  }

  const due = parseSqliteDateSafe(deliveryDueDate);
  if (!due) {
    return { label: deliveryDueDate, isLate: false, isToday: false, isDone: false };
  }

  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dueMidnight = new Date(due.getFullYear(), due.getMonth(), due.getDate()).getTime();
  const diffDays = Math.round((dueMidnight - todayMidnight) / (24 * 60 * 60 * 1000));
  const ddMm = `${String(due.getDate()).padStart(2, '0')}/${String(due.getMonth() + 1).padStart(2, '0')}`;

  if (diffDays < 0) {
    const lateDays = Math.abs(diffDays);
    return {
      label: isVi ? `⚠ Trễ ${lateDays} ngày (${ddMm})` : `⚠ Late ${lateDays}d (${ddMm})`,
      isLate: true,
      isToday: false,
      isDone: false,
    };
  }
  if (diffDays === 0) {
    return {
      label: isVi ? '📅 Hẹn hôm nay' : '📅 Due today',
      isLate: false,
      isToday: true,
      isDone: false,
    };
  }
  if (diffDays === 1) {
    return {
      label: isVi ? `📅 Ngày mai (${ddMm})` : `📅 Tomorrow (${ddMm})`,
      isLate: false,
      isToday: false,
      isDone: false,
    };
  }
  return {
    label: isVi ? `📅 Hẹn ${ddMm}` : `📅 Due ${ddMm}`,
    isLate: false,
    isToday: false,
    isDone: false,
  };
}

/**
 * Format short millions for compact workshop badges (e.g. 115000000 -> "115.0tr", 850000 -> "850k").
 */
export function formatShortVnd(amount: number, isVi: boolean = true): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '-' : '';
  if (abs >= 999_500) {
    return `${sign}${(abs / 1_000_000).toFixed(1)}${isVi ? 'tr' : 'M'}`;
  }
  if (abs >= 1_000) {
    return `${sign}${Math.round(abs / 1_000)}k`;
  }
  return `${sign}${Math.round(abs)}`;
}

/**
 * Build a ready-to-paste polite Vietnamese Zalo debt reconciliation message for a client.
 */
export function buildZaloDebtMessage(
  debt: CustomerDebtSummary,
  shopName?: string | null,
): string {
  const sender = shopName?.trim() ? shopName.trim() : 'xưởng cơ khí';
  const ordersText = debt.orderNumbers.join(', ');
  const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

  return (
    `Chào anh/chị ${debt.clientName}, ${sender} gửi đối chiếu công nợ (${debt.orderCount} đơn: ${ordersText}):\n` +
    `- Tổng giá trị đặt hàng: ${fmt(debt.totalOrdered)} VNĐ\n` +
    `- Đã thanh toán / đặt cọc: ${fmt(debt.totalPaid)} VNĐ\n` +
    `- Số tiền còn phải thanh toán: ${fmt(debt.totalDebt)} VNĐ\n` +
    `Nhờ anh/chị kiểm tra và sắp xếp chuyển khoản giúp xưởng nhé. Em cảm ơn anh/chị nhiều ạ!`
  );
}
