/**
 * Shared metadata & formatting helpers for Dashboard Workshop Tasks v2
 */

import {
  addLocalDaysYmd,
  formatLocalYmd,
  isTaskOverdue,
  type Task,
  type TaskCategory,
} from '@smart-cut/core/database/taskRepository';

export interface WorkshopCategoryMeta {
  key: TaskCategory;
  icon: string;
  badgeVi: string;
  badgeEn: string;
  modalLabelVi: string;
  modalLabelEn: string;
  filterLabelVi: string;
  filterLabelEn: string;
  placeholderVi: string;
  placeholderEn: string;
}

export const WORKSHOP_CATEGORY_MAP: Record<TaskCategory, WorkshopCategoryMeta> = {
  auto_quote: {
    key: 'auto_quote',
    icon: '⚡',
    badgeVi: 'AUTO · Theo dõi BG',
    badgeEn: 'AUTO · Quote Follow-up',
    modalLabelVi: '⚡ Theo dõi báo giá',
    modalLabelEn: '⚡ Quote Follow-up',
    filterLabelVi: '⚡ Theo dõi BG',
    filterLabelEn: '⚡ Quote Follow-up',
    placeholderVi: 'VD: Liên hệ khách xác nhận báo giá...',
    placeholderEn: 'e.g. Follow up with client on quote...',
  },
  call: {
    key: 'call',
    icon: '📞',
    badgeVi: '📞 Gọi khách',
    badgeEn: '📞 Call Client',
    modalLabelVi: '📞 Gọi khách / Báo giá',
    modalLabelEn: '📞 Call Client / Quote',
    filterLabelVi: '📞 Gọi khách',
    filterLabelEn: '📞 Call Client',
    placeholderVi: 'VD: Gọi anh Hùng chốt độ dày tôn & tiến độ giao...',
    placeholderEn: 'e.g. Call client to confirm sheet thickness & lead time...',
  },
  material: {
    key: 'material',
    icon: '📦',
    badgeVi: '📦 Vật tư',
    badgeEn: '📦 Material',
    modalLabelVi: '📦 Nhập tôn / Vật tư',
    modalLabelEn: '📦 Order Sheet / Stock',
    filterLabelVi: '📦 Vật tư',
    filterLabelEn: '📦 Material',
    placeholderVi: 'VD: Đặt thêm 10 tấm Thép đen A36 3mm (1500×6000)...',
    placeholderEn: 'e.g. Order 10 sheets Mild Steel A36 3mm (1500×6000)...',
  },
  delivery: {
    key: 'delivery',
    icon: '🚚',
    badgeVi: '🚚 Giao hàng',
    badgeEn: '🚚 Delivery',
    modalLabelVi: '🚚 Giao hàng / Xe tải',
    modalLabelEn: '🚚 Delivery / Dispatch',
    filterLabelVi: '🚚 Giao hàng',
    filterLabelEn: '🚚 Delivery',
    placeholderVi: 'VD: Giao 50 vỏ tủ điện cho khách Bình Dương chiều nay...',
    placeholderEn: 'e.g. Dispatch 50 enclosures to customer this afternoon...',
  },
  payment: {
    key: 'payment',
    icon: '💰',
    badgeVi: '💰 Công nợ',
    badgeEn: '💰 Payment',
    modalLabelVi: '💰 Thu cọc / Công nợ',
    modalLabelEn: '💰 Deposit / Payment',
    filterLabelVi: '💰 Công nợ',
    filterLabelEn: '💰 Payment',
    placeholderVi: 'VD: Nhắc kế toán thu 50% cọc trước khi cắt Laser...',
    placeholderEn: 'e.g. Collect 50% deposit before starting laser cutting...',
  },
  machine: {
    key: 'machine',
    icon: '🔧',
    badgeVi: '🔧 Bảo trì',
    badgeEn: '🔧 Machine',
    modalLabelVi: '🔧 Bảo trì Laser / Chấn',
    modalLabelEn: '🔧 Laser / Press Brake',
    filterLabelVi: '🔧 Bảo trì',
    filterLabelEn: '🔧 Machine',
    placeholderVi: 'VD: Thay kính bảo vệ mỏ cắt Laser Fiber 3kW & kiểm áp Nitơ...',
    placeholderEn: 'e.g. Clean fiber laser protective lens & check N2 pressure...',
  },
  other: {
    key: 'other',
    icon: '📌',
    badgeVi: '📌 Việc khác',
    badgeEn: '📌 Other',
    modalLabelVi: '📌 Việc nội bộ khác',
    modalLabelEn: '📌 Other Shop Task',
    filterLabelVi: '📌 Khác',
    filterLabelEn: '📌 Other',
    placeholderVi: 'VD: Việc nội bộ xưởng cần lưu ý...',
    placeholderEn: 'e.g. Internal workshop reminder...',
  },
};

/** Exact 3×2 symmetrical category list for the Add/Edit Task Modal */
export const MODAL_WORKSHOP_CATEGORIES: TaskCategory[] = [
  'call',
  'material',
  'delivery',
  'payment',
  'machine',
  'other',
];

/** Categories cycled by 1-click button in the Inline Quick-Add Bar */
export const QUICK_ADD_CYCLE_CATEGORIES: TaskCategory[] = [
  'call',
  'material',
  'delivery',
  'payment',
  'machine',
  'other',
];

/** Filter bar keys */
export const FILTER_BAR_CATEGORIES: Array<'all' | TaskCategory> = [
  'all',
  'auto_quote',
  'call',
  'material',
  'delivery',
  'payment',
  'machine',
  'other',
];

export function formatShortYmd(ymd: string, now: Date = new Date()): string {
  const parts = ymd.split('-');
  if (parts.length !== 3) return ymd;
  const [y, m, d] = parts;
  if (Number(y) === now.getFullYear()) {
    return `${d}/${m}`;
  }
  return `${d}/${m}/${y}`;
}

export function formatRelativeTaskTime(
  target: Date | undefined,
  isVi: boolean,
  prefix: string,
  now: Date = new Date(),
): string {
  if (!target || Number.isNaN(target.getTime())) {
    return prefix;
  }

  const diffMs = Math.max(0, now.getTime() - target.getTime());
  const diffMins = Math.floor(diffMs / (60 * 1000));
  const diffHours = Math.floor(diffMs / (60 * 60 * 1000));
  const diffDays = Math.floor(diffMs / (24 * 60 * 60 * 1000));

  let rel: string;
  if (diffMins < 1) {
    rel = isVi ? 'Vừa xong' : 'Just now';
  } else if (diffMins < 60) {
    rel = isVi ? `${diffMins} phút trước` : `${diffMins}m ago`;
  } else if (diffHours < 24) {
    rel = isVi ? `${diffHours} giờ trước` : `${diffHours}h ago`;
  } else if (diffDays === 1) {
    rel = isVi ? 'hôm qua' : 'yesterday';
  } else {
    rel = isVi ? `${diffDays} ngày trước` : `${diffDays}d ago`;
  }

  return prefix ? `${prefix} ${rel}` : rel;
}

export interface TaskDueBadgeInfo {
  label: string;
  tone: 'overdue' | 'today' | 'upcoming' | 'snoozed';
}

export function resolveTaskDueBadge(
  task: Task,
  isVi: boolean,
  now: Date = new Date(),
): TaskDueBadgeInfo | null {
  if (task.status === 'completed' || task.status === 'cancelled') {
    return null;
  }

  if (task.snoozedUntil && task.snoozedUntil.getTime() > now.getTime()) {
    return {
      label: isVi ? 'Hẹn gọi lại ngày mai' : 'Snoozed +24h',
      tone: 'snoozed',
    };
  }

  if (isTaskOverdue(task, now)) {
    if (task.type === 'auto') {
      return {
        label: isVi ? 'Quá 24h chưa chốt' : 'Overdue >24h',
        tone: 'overdue',
      };
    }
    const shortDue = task.dueAt ? ` (${formatShortYmd(task.dueAt, now)})` : '';
    return {
      label: isVi ? `Quá hạn${shortDue}` : `Overdue${shortDue}`,
      tone: 'overdue',
    };
  }

  if (task.type === 'auto') {
    return {
      label: isVi ? 'Nhắc gọi sau 24h' : 'Follow up in 24h',
      tone: 'upcoming',
    };
  }

  if (!task.dueAt) {
    return null;
  }

  const todayYmd = formatLocalYmd(now);
  const tomorrowYmd = addLocalDaysYmd(1, now);

  if (task.dueAt === todayYmd) {
    return {
      label: isVi ? 'Hôm nay' : 'Today',
      tone: 'today',
    };
  }

  if (task.dueAt === tomorrowYmd) {
    return {
      label: isVi ? 'Ngày mai' : 'Tomorrow',
      tone: 'upcoming',
    };
  }

  return {
    label: isVi ? `Hạn ${formatShortYmd(task.dueAt, now)}` : `Due ${formatShortYmd(task.dueAt, now)}`,
    tone: 'upcoming',
  };
}
