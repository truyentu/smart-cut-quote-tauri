/**
 * Currency formatting utilities
 * Format: 1,350,500 VND (comma thousands, no decimals, VND suffix)
 */

/**
 * Format number with comma thousands separator, no decimals
 * Example: 1350500 -> "1,350,500"
 */
function formatNumber(amount: number): string {
  const rounded = Math.round(amount);
  return rounded.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });
}

/**
 * Format a number as Vietnamese Dong currency
 * @param amount - The amount to format
 * @returns Formatted string like "1,350,500 VND"
 */
export function formatCurrency(amount: number): string {
  return `${formatNumber(amount)} VND`;
}

/**
 * Format a number as currency with decimals (for prices that need precision)
 * @param amount - The amount to format
 * @param decimals - Number of decimal places (default: 0 for VNĐ)
 * @returns Formatted string like "1,350,500 VND"
 */
export function formatCurrencyWithDecimals(amount: number, decimals: number = 0): string {
  const rounded = decimals === 0 ? Math.round(amount) : amount;
  return `${rounded.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })} VND`;
}

/**
 * Format price per unit (e.g., per kg, per meter)
 * @param amount - The amount to format
 * @param unit - The unit (e.g., 'kg', 'm', 'm²')
 * @returns Formatted string like "1,350,500/kg"
 */
export function formatPricePerUnit(amount: number, unit: string): string {
  return `${formatNumber(amount)}/${unit}`;
}

export default {
  formatCurrency,
  formatCurrencyWithDecimals,
  formatPricePerUnit,
};
