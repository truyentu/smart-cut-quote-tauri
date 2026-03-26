-- =====================================================
-- Migration 004: Create Sync Logs Table
-- =====================================================

CREATE TABLE sync_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workshop_id UUID NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
  desktop_device_id VARCHAR(255) NOT NULL,

  -- Sync Info
  last_sync_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  orders_synced INTEGER NOT NULL DEFAULT 0,

  -- Metadata
  app_version VARCHAR(20),
  os_info VARCHAR(100),

  CONSTRAINT unique_workshop_device UNIQUE(workshop_id, desktop_device_id)
);

-- Indexes
CREATE INDEX idx_sync_logs_workshop ON sync_logs(workshop_id);
CREATE INDEX idx_sync_logs_last_sync ON sync_logs(last_sync_at DESC);

-- Comments
COMMENT ON TABLE sync_logs IS 'Theo dõi đồng bộ từ Desktop App';
COMMENT ON COLUMN sync_logs.desktop_device_id IS 'ID thiết bị (MAC address hoặc UUID)';
