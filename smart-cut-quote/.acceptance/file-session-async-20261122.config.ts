import base from '../vitest.config';
export default { ...base, test: { ...base.test, maxWorkers:1, include: [
  '.acceptance/file-session-async-20261122.test.tsx',
  'src/components/mini-cad/__tests__/dxfOpenFlow.test.tsx',
  'src/components/mini-cad/__tests__/workspaceTabs.test.tsx',
  'src/components/mini-cad/__tests__/dxfFileSession.test.ts',
] } };
