/**
 * Mock for @tauri-apps/api
 * Stubs Tauri IPC calls so unit tests can run in jsdom
 */
export const invoke = vi.fn().mockResolvedValue(null);

export const core = {
  invoke,
};

export const event = {
  listen: vi.fn().mockResolvedValue(() => {}),
  emit: vi.fn(),
};

export const window = {
  getCurrent: () => ({
    label: 'test-window',
    listen: vi.fn(),
    emit: vi.fn(),
  }),
};
