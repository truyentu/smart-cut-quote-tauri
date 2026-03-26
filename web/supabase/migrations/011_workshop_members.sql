-- =====================================================
-- Migration 011: Workshop Members (Auth + Roles)
-- Links auth.users to workshops with role-based access
-- =====================================================

-- workshop_members: Links auth.users to workshops with roles
CREATE TABLE IF NOT EXISTS workshop_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workshop_id UUID NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'admin', 'member', 'viewer')),
  invited_by UUID REFERENCES auth.users(id),
  invited_at TIMESTAMPTZ,
  joined_at TIMESTAMPTZ DEFAULT NOW(),
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(workshop_id, user_id)
);

CREATE INDEX idx_workshop_members_workshop ON workshop_members(workshop_id);
CREATE INDEX idx_workshop_members_user ON workshop_members(user_id);
CREATE INDEX idx_workshop_members_active ON workshop_members(workshop_id, is_active);

-- Trigger for updated_at
CREATE TRIGGER update_workshop_members_updated_at
  BEFORE UPDATE ON workshop_members
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- =====================================================
-- RLS Policies
-- =====================================================
ALTER TABLE workshop_members ENABLE ROW LEVEL SECURITY;

-- Members can see other members of their workshops
CREATE POLICY "members_can_view_same_workshop" ON workshop_members
  FOR SELECT USING (
    workshop_id IN (
      SELECT wm.workshop_id FROM workshop_members wm
      WHERE wm.user_id = auth.uid() AND wm.is_active = true
    )
  );

-- Only owners/admins can insert new members
CREATE POLICY "admins_can_invite" ON workshop_members
  FOR INSERT WITH CHECK (
    workshop_id IN (
      SELECT wm.workshop_id FROM workshop_members wm
      WHERE wm.user_id = auth.uid() AND wm.role IN ('owner', 'admin') AND wm.is_active = true
    )
  );

-- Only owners can update member roles
CREATE POLICY "owners_can_update" ON workshop_members
  FOR UPDATE USING (
    workshop_id IN (
      SELECT wm.workshop_id FROM workshop_members wm
      WHERE wm.user_id = auth.uid() AND wm.role = 'owner' AND wm.is_active = true
    )
  );

-- Owners can remove members
CREATE POLICY "owners_can_delete" ON workshop_members
  FOR DELETE USING (
    workshop_id IN (
      SELECT wm.workshop_id FROM workshop_members wm
      WHERE wm.user_id = auth.uid() AND wm.role = 'owner' AND wm.is_active = true
    )
  );

-- =====================================================
-- RPC Functions
-- =====================================================

-- RPC: Get user's workshops
CREATE OR REPLACE FUNCTION get_user_workshops()
RETURNS TABLE (
  workshop_id UUID,
  workshop_name TEXT,
  subdomain TEXT,
  role TEXT,
  joined_at TIMESTAMPTZ
)
LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  RETURN QUERY
  SELECT w.id AS workshop_id, w.name AS workshop_name, w.subdomain,
         wm.role, wm.joined_at
  FROM workshop_members wm
  JOIN workshops w ON w.id = wm.workshop_id
  WHERE wm.user_id = auth.uid() AND wm.is_active = true
  ORDER BY wm.joined_at ASC;
END;
$$;

GRANT EXECUTE ON FUNCTION get_user_workshops() TO authenticated;

-- RPC: Get workshop member info for current user by subdomain
CREATE OR REPLACE FUNCTION get_workshop_by_subdomain(p_subdomain TEXT)
RETURNS TABLE (
  workshop_id UUID,
  workshop_name TEXT,
  subdomain TEXT,
  role TEXT
)
LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  RETURN QUERY
  SELECT w.id AS workshop_id, w.name AS workshop_name, w.subdomain,
         wm.role
  FROM workshops w
  JOIN workshop_members wm ON wm.workshop_id = w.id
  WHERE w.subdomain = p_subdomain
    AND wm.user_id = auth.uid()
    AND wm.is_active = true;
END;
$$;

GRANT EXECUTE ON FUNCTION get_workshop_by_subdomain(TEXT) TO authenticated;
