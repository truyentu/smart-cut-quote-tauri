-- Guard against previous_lease ping-pong seat-sharing (HIGH-06 follow-up):
-- 1. Each bound machine slot can undergo legacy 4-field -> 5-field fingerprint migration at most once (`fp_migrated = 0 -> 1`).
-- 2. Each license has a lifetime legacy fingerprint migration cap bounded by `max_machines` (`fp_migrations_used <= max_machines`),
--    so deactivating and re-activating cannot reset the one-time legacy migration budget.
ALTER TABLE licenses ADD COLUMN fp_migrations_used INTEGER NOT NULL DEFAULT 0;
ALTER TABLE machines ADD COLUMN fp_migrated INTEGER NOT NULL DEFAULT 0;
