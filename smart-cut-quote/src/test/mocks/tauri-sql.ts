/**
 * Mock for @tauri-apps/plugin-sql
 * Stubs SQL plugin so database services can be tested with mock data
 */

const mockDb = {
  execute: vi.fn().mockResolvedValue({ rowsAffected: 0 }),
  select: vi.fn().mockResolvedValue([]),
  close: vi.fn(),
};

const Database = {
  load: vi.fn().mockResolvedValue(mockDb),
  get: vi.fn().mockResolvedValue(mockDb),
};

export default Database;
export { mockDb };
