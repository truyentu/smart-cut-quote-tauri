-- Volume discount tiers stored as JSON in settings
INSERT OR IGNORE INTO settings (key, value) VALUES (
  'volume_discount_tiers',
  '[{"minQty":10,"discountPercent":5},{"minQty":50,"discountPercent":10},{"minQty":100,"discountPercent":15}]'
);
