/**
 * Mock for @tauri-apps/api
 * Stubs Tauri IPC calls so unit tests can run in jsdom
 */
export const invoke = vi.fn().mockResolvedValue(null);

export const core = {
  invoke,
};

export const listen = vi.fn().mockResolvedValue(() => {});
export const emit = vi.fn();

export const event = {
  listen,
  emit,
};

export const onDragDropEvent = vi.fn().mockResolvedValue(() => {});

export const getCurrentWebview = vi.fn(() => ({
  label: 'test-webview',
  listen,
  emit,
  onDragDropEvent,
}));

export const window = {
  getCurrent: () => ({
    label: 'test-window',
    listen: vi.fn(),
    emit: vi.fn(),
  }),
};
