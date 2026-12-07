-- Backfill legacy verified trial_30d SaaS accounts into the Zalo-Gated Early Access plan.
-- Ensures existing approved users:
--   1. Display "Trải nghiệm sớm" (Active) instead of legacy "Dùng thử: N ngày" banner;
--   2. Can activate the fail-closed Windows Desktop app (max 1 machine / 1 phone, 30-day rolling lease);
--   3. Are included in the `early_access` In-Account Offer notification segment.
-- Unverified `trial_pending` accounts and revoked licenses are intentionally untouched.

UPDATE licenses
SET
  plan = 'early_access',
  max_machines = 1,
  expires_at = MAX(expires_at, CAST(strftime('%s', 'now') AS INTEGER) + 31536000),
  notes = CASE
    WHEN notes IS NULL OR TRIM(notes) = '' THEN 'Miễn phí trải nghiệm sớm - Đầy đủ tính năng (Chuyển đổi từ tài khoản đã duyệt)'
    WHEN notes LIKE '%trải nghiệm sớm%' THEN notes
    ELSE notes || ' | Chuyển đổi sang Miễn phí trải nghiệm sớm'
  END
WHERE revoked = 0
  AND LOWER(plan) = 'trial_30d'
  AND key IN (
    SELECT w.license_key
    FROM saas_workspaces w
    JOIN saas_users u ON u.id = w.owner_user_id
    WHERE u.phone_verified_at IS NOT NULL
  );
