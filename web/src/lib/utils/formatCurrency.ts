/**
 * Currency Formatting Utilities
 */

/**
 * Format number as Vietnamese Dong
 */
export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
}

/**
 * Format number as Vietnamese Dong (compact)
 * Example: 1,500,000 → 1.5M
 */
export function formatCurrencyCompact(amount: number): string {
  if (amount >= 1_000_000_000) {
    return `${(amount / 1_000_000_000).toFixed(1)}B₫`;
  }
  if (amount >= 1_000_000) {
    return `${(amount / 1_000_000).toFixed(1)}M₫`;
  }
  if (amount >= 1_000) {
    return `${(amount / 1_000).toFixed(1)}K₫`;
  }
  return `${amount}₫`;
}

/**
 * Format number with thousand separators
 */
export function formatNumber(num: number, decimals: number = 0): string {
  return new Intl.NumberFormat('vi-VN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(num);
}

/**
 * Parse currency string to number
 * Example: "1.500.000₫" → 1500000
 */
export function parseCurrency(str: string): number {
  return parseFloat(str.replace(/[^\d]/g, '')) || 0;
}
