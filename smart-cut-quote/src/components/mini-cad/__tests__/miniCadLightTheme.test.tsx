import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import type { CADEntity } from '../../../lib/dxf-editor/types';
import MiniCad from '../../../pages/MiniCad';
import { resolveDisplayStrokeColor } from '../CadEntityView';
import { resetCadDrawing } from '../workspaceSession';

vi.mock('react-konva', () => {
  const Stage = ({ children, style }: any) => (
    <div data-testid="konva-stage" data-bg={style?.background}>
      {children}
    </div>
  );
  const Container = ({ children }: any) => <span>{children}</span>;
  const Shape = ({ id, stroke }: any) => (
    <span data-testid={id ?? 'grid-or-shape'} data-stroke={stroke} />
  );
  return {
    Stage,
    Layer: Container,
    Group: Container,
    Rect: Shape,
    RegularPolygon: Shape,
    Line: Shape,
    Circle: Shape,
    Shape,
  };
});

const store = () => useEditorStore.getState();

function makeEntities(): CADEntity[] {
  return [
    {
      id: 'white-cut',
      type: 'LINE',
      start: { x: 0, y: 0 },
      end: { x: 100, y: 0 },
      layer: '0',
      color: '#ffffff',
      visible: true,
      locked: false,
    },
    {
      id: 'mint-default',
      type: 'CIRCLE',
      center: { x: 50, y: 40 },
      radius: 15,
      layer: '0',
      color: '#a4e7c2',
      visible: true,
      locked: false,
    },
    {
      id: 'cyan-dim',
      type: 'LINE',
      start: { x: 0, y: 20 },
      end: { x: 100, y: 20 },
      layer: '0',
      color: '#00ffff',
      visible: true,
      locked: false,
    },
    {
      id: 'yellow-note',
      type: 'LINE',
      start: { x: 0, y: 30 },
      end: { x: 100, y: 30 },
      layer: '0',
      color: '#ffff00',
      visible: true,
      locked: false,
    },
  ];
}

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return [...map.keys()][index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

describe('MiniCAD Unified Light Theme & Canvas Sáng/Tối Toggle', () => {
  let memStorage: Storage;

  beforeEach(() => {
    memStorage = createMemoryStorage();
    Object.defineProperty(window, 'localStorage', {
      value: memStorage,
      configurable: true,
      writable: true,
    });
    store().reset();
    resetCadDrawing();
    store().updateSettings({ autoDetectErrors: false, showGrid: true });
  });

  afterEach(() => {
    cleanup();
    memStorage.clear();
  });

  it('defaults /cad MiniCAD to Light canvas (#ffffff) with display-only AutoCAD paper inversion and never mutates stored entity.color', () => {
    render(
      <MemoryRouter>
        <MiniCad />
      </MemoryRouter>,
    );
    act(() => {
      store().setEntities(makeEntities());
    });

    const canvasHost = screen.getByLabelText('CAD canvas');
    expect(canvasHost).toHaveAttribute('data-canvas-theme', 'light');
    expect(canvasHost.classList.contains('is-dark')).toBe(false);
    expect(screen.getByTestId('konva-stage')).toHaveAttribute('data-bg', '#ffffff');

    // Display-only color mapping on white drawing sheet
    expect(screen.getByTestId('white-cut')).toHaveAttribute('data-stroke', '#0f172a');
    expect(screen.getByTestId('mint-default')).toHaveAttribute('data-stroke', '#1565c0');
    expect(screen.getByTestId('cyan-dim')).toHaveAttribute('data-stroke', '#0284c7');
    expect(screen.getByTestId('yellow-note')).toHaveAttribute('data-stroke', '#d97706');

    // Stored entity colors remain 100% untouched in editor store
    expect(store().entities.get('white-cut')?.color).toBe('#ffffff');
    expect(store().entities.get('mint-default')?.color).toBe('#a4e7c2');
    expect(store().entities.get('cyan-dim')?.color).toBe('#00ffff');
    expect(store().entities.get('yellow-note')?.color).toBe('#ffff00');
  });

  it('toggles Nền Sáng <-> Nền Tối cleanly, persists to localStorage, and restores original dark strokes', () => {
    render(
      <MemoryRouter>
        <MiniCad />
      </MemoryRouter>,
    );
    act(() => {
      store().setEntities(makeEntities());
    });

    const toggleBtn = screen.getByRole('button', { name: 'Toggle canvas background theme' });
    expect(toggleBtn).toHaveAttribute('aria-pressed', 'false');
    expect(toggleBtn.textContent).toContain('Nền Sáng');

    // Switch to Dark canvas
    act(() => {
      fireEvent.click(toggleBtn);
    });

    expect(toggleBtn).toHaveAttribute('aria-pressed', 'true');
    expect(toggleBtn.textContent).toContain('Nền Tối');
    expect(window.localStorage.getItem('smartcut.minicad.canvasTheme')).toBe('dark');

    const canvasHost = screen.getByLabelText('CAD canvas');
    expect(canvasHost).toHaveAttribute('data-canvas-theme', 'dark');
    expect(canvasHost.classList.contains('is-dark')).toBe(true);
    expect(screen.getByTestId('konva-stage')).toHaveAttribute('data-bg', '#101820');

    // Dark canvas preserves original white & mint strokes
    expect(screen.getByTestId('white-cut')).toHaveAttribute('data-stroke', '#ffffff');
    expect(screen.getByTestId('mint-default')).toHaveAttribute('data-stroke', '#a4e7c2');

    // Unmount and remount -> persisted 'dark' theme is restored
    cleanup();
    render(
      <MemoryRouter>
        <MiniCad />
      </MemoryRouter>,
    );
    expect(screen.getByLabelText('CAD canvas')).toHaveAttribute('data-canvas-theme', 'dark');
    expect(screen.getByTestId('konva-stage')).toHaveAttribute('data-bg', '#101820');

    // Switch back to Light canvas
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Toggle canvas background theme' }));
    });
    expect(window.localStorage.getItem('smartcut.minicad.canvasTheme')).toBe('light');
    expect(screen.getByTestId('konva-stage')).toHaveAttribute('data-bg', '#ffffff');
  });

  it('maps white/black/mint/cyan/yellow deterministically in resolveDisplayStrokeColor', () => {
    expect(resolveDisplayStrokeColor('#ffffff', 'light')).toBe('#0f172a');
    expect(resolveDisplayStrokeColor('#000000', 'light')).toBe('#0f172a');
    expect(resolveDisplayStrokeColor('#cbd5e1', 'light')).toBe('#0f172a');
    expect(resolveDisplayStrokeColor('#a4e7c2', 'light')).toBe('#1565c0');
    expect(resolveDisplayStrokeColor('#00e5ff', 'light')).toBe('#0284c7');
    expect(resolveDisplayStrokeColor('#ffff00', 'light')).toBe('#d97706');
    expect(resolveDisplayStrokeColor('#ff3366', 'light')).toBe('#ff3366');

    expect(resolveDisplayStrokeColor('#000000', 'dark')).toBe('#cbd5e1');
    expect(resolveDisplayStrokeColor('#ffffff', 'dark')).toBe('#ffffff');
    expect(resolveDisplayStrokeColor('#a4e7c2', 'dark')).toBe('#a4e7c2');
  });
});
