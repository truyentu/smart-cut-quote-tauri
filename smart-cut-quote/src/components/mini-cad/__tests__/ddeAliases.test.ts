import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ANG_TOL,
  COORD_LIMIT,
  EPS,
  classifySpacebarAction,
  isDirectDistanceToken,
  parseAngleLock,
  projectOntoAngleLock,
  resolveCanonicalAlias,
  resolveDirectDistance,
} from '../ddeInput';
import { DynamicHud, clampHudPosition } from '../DynamicHud';

afterEach(cleanup);

describe('parseAngleLock', () => {
  it('parses valid <θ tokens and normalizes degrees into [0, 360) with exact unit vectors', () => {
    const res30 = parseAngleLock('<30');
    expect(res30).not.toBeNull();
    expect(res30 && 'angleDeg' in res30 ? res30.angleDeg : null).toBe(30);
    if (res30 && 'unit' in res30) {
      expect(res30.unit.x).toBeCloseTo(Math.cos(Math.PI / 6), 9);
      expect(res30.unit.y).toBeCloseTo(Math.sin(Math.PI / 6), 9);
    }

    const neg45 = parseAngleLock(' < -45 ');
    expect(neg45 && 'angleDeg' in neg45 ? neg45.angleDeg : null).toBe(315);

    const wrap750 = parseAngleLock('<750');
    expect(wrap750 && 'angleDeg' in wrap750 ? wrap750.angleDeg : null).toBe(30);

    const sci = parseAngleLock('<1.5e1');
    expect(sci && 'angleDeg' in sci ? sci.angleDeg : null).toBe(15);

    const boundPos = parseAngleLock('<3600');
    expect(boundPos && 'angleDeg' in boundPos ? boundPos.angleDeg : null).toBe(0);

    const boundNeg = parseAngleLock('<-3600');
    expect(boundNeg && 'angleDeg' in boundNeg ? boundNeg.angleDeg : null).toBe(0);
  });

  it('returns an error object when angle is out of [-3600, 3600] or non-finite', () => {
    for (const token of ['<3601', '<-3601', '<1e309', '<Infinity', '<-Infinity', '<NaN']) {
      const res = parseAngleLock(token);
      expect(res).not.toBeNull();
      expect(res && 'error' in res).toBe(true);
    }
  });

  it('returns null for non-<angle syntax', () => {
    for (const token of ['', '50', '10,20', '@10<30', '@10,20', 'LINE', '<abc', '<30,40']) {
      expect(parseAngleLock(token)).toBeNull();
    }
  });
});

describe('projectOntoAngleLock', () => {
  it('projects cursor onto the infinite ray along angleDeg (ahead and behind)', () => {
    const ahead = projectOntoAngleLock({ x: 10, y: 20 }, { x: 110, y: 20 }, 0);
    expect(ahead.x).toBeCloseTo(110, 9);
    expect(ahead.y).toBeCloseTo(20, 9);

    const diag = projectOntoAngleLock({ x: 0, y: 0 }, { x: 10, y: 0 }, 45);
    expect(diag.x).toBeCloseTo(5, 9);
    expect(diag.y).toBeCloseTo(5, 9);

    const behind = projectOntoAngleLock({ x: 10, y: 10 }, { x: 0, y: 10 }, 0);
    expect(behind.x).toBeCloseTo(0, 9);
    expect(behind.y).toBeCloseTo(10, 9);
  });

  it('clamps extreme projections within ±1e6 mm while staying on the locked angle line', () => {
    const clamped = projectOntoAngleLock({ x: 0, y: 0 }, { x: 1e9, y: 1e9 }, 30);
    expect(Math.abs(clamped.x)).toBeLessThanOrEqual(COORD_LIMIT);
    expect(Math.abs(clamped.y)).toBeLessThanOrEqual(COORD_LIMIT);
    const angle = Math.atan2(clamped.y, clamped.x);
    expect(Math.abs(angle - Math.PI / 6)).toBeLessThan(ANG_TOL * 10);
  });

  it('guards non-finite cursor coordinates safely', () => {
    const safe = projectOntoAngleLock({ x: 12, y: 34 }, { x: Number.NaN, y: Number.POSITIVE_INFINITY }, 60);
    expect(safe).toEqual({ x: 12, y: 34 });
  });
});

describe('resolveDirectDistance', () => {
  it('resolves positive scalar DDE along constrained cursor vector', () => {
    const res = resolveDirectDistance('25', { x: 10, y: 20 }, { x: 13, y: 24 });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.distance).toBe(25);
      expect(res.point.x).toBeCloseTo(25, 9);
      expect(res.point.y).toBeCloseTo(40, 9);
    }
  });

  it('prioritizes explicit <θ angleLockDeg even when directionTarget is null or zero-length', () => {
    const res = resolveDirectDistance('55', { x: 0, y: 0 }, null, 30);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.distance).toBe(55);
      expect(res.point.x).toBeCloseTo(55 * Math.cos(Math.PI / 6), 9);
      expect(res.point.y).toBeCloseTo(55 * Math.sin(Math.PI / 6), 9);
    }

    const resCoincident = resolveDirectDistance('10', { x: 5, y: 5 }, { x: 5, y: 5 }, 90);
    expect(resCoincident.ok).toBe(true);
    if (resCoincident.ok) {
      expect(resCoincident.point.x).toBeCloseTo(5, 9);
      expect(resCoincident.point.y).toBeCloseTo(15, 9);
    }
  });

  it('rejects zero, negative, <= 1e-7, non-finite, and > 1e6 distances with inline Vietnamese error', () => {
    for (const bad of ['0', '-5', '1e-7', String(EPS), 'NaN', 'Infinity', '-Infinity', '1e309', '1000001']) {
      const res = resolveDirectDistance(bad, { x: 0, y: 0 }, { x: 10, y: 0 });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error).toBe('Khoảng cách trực tiếp phải > 1e-7 và ≤ 1.000.000 mm.');
      }
    }
  });

  it('accepts boundary values just above 1e-7 and at 1e6 within bounds', () => {
    const small = resolveDirectDistance('1e-6', { x: 0, y: 0 }, { x: 1, y: 0 });
    expect(small.ok).toBe(true);

    const max = resolveDirectDistance('1000000', { x: 0, y: 0 }, { x: 1, y: 0 });
    expect(max.ok).toBe(true);
    if (max.ok) expect(max.point).toEqual({ x: 1e6, y: 0 });
  });

  it('rejects missing or zero-length direction vector when no angleLockDeg is set', () => {
    const noTarget = resolveDirectDistance('50', { x: 10, y: 10 }, null);
    expect(noTarget.ok).toBe(false);
    if (!noTarget.ok) {
      expect(noTarget.error).toBe('Di chuyển con trỏ hoặc khóa góc <θ trước khi nhập khoảng cách trực tiếp.');
    }

    const zeroDir = resolveDirectDistance('50', { x: 10, y: 10 }, { x: 10 + 1e-8, y: 10 });
    expect(zeroDir.ok).toBe(false);
    if (!zeroDir.ok) {
      expect(zeroDir.error).toBe('Di chuyển con trỏ hoặc khóa góc <θ trước khi nhập khoảng cách trực tiếp.');
    }
  });

  it('rejects resulting target exceeding ±1e6 mm and non-scalar tokens', () => {
    const overflow = resolveDirectDistance('20', { x: 999990, y: 0 }, { x: 1000000, y: 0 });
    expect(overflow.ok).toBe(false);

    for (const token of ['10,20', '@10,20', '@10<30', '<30', 'LINE', '']) {
      expect(isDirectDistanceToken(token)).toBe(false);
      const res = resolveDirectDistance(token, { x: 0, y: 0 }, { x: 10, y: 0 });
      expect(res.ok).toBe(false);
    }
  });
});

describe('resolveCanonicalAlias', () => {
  it('maps all Pack 1 canonical aliases case-insensitively', () => {
    const cases: Array<[string, string]> = [
      ['E', 'erase'],
      ['erase', 'erase'],
      ['CP', 'copy'],
      ['co', 'copy'],
      ['COPY', 'copy'],
      ['MA', 'matchprop'],
      ['MatchProp', 'matchprop'],
      ['LAYISO', 'layiso'],
      ['layuniso', 'layuniso'],
      ['LAYOFF', 'layoff'],
      ['LAYON', 'layon'],
      ['PR', 'properties'],
      ['ch', 'properties'],
      ['MO', 'properties'],
      ['PROPERTIES', 'properties'],
      ['OS', 'osnap-settings'],
      ['osnap', 'osnap-settings'],
      ['DSETTINGS', 'osnap-settings'],
      ['Z', 'zoom-extents'],
      ['zoom', 'zoom-extents'],
      ['ZE', 'zoom-extents'],
    ];

    for (const [raw, expected] of cases) {
      expect(resolveCanonicalAlias(`  ${raw}  `)).toBe(expected);
    }

    expect(resolveCanonicalAlias('LINE')).toBeNull();
    expect(resolveCanonicalAlias('10,20')).toBeNull();
    expect(resolveCanonicalAlias('')).toBeNull();
  });
});

describe('classifySpacebarAction', () => {
  const base = {
    idleInSelect: true,
    modalOpen: false,
    inputText: '',
    activeTool: 'select',
    pointCount: 0,
    hotGripActive: false,
    lastRepeatableCommand: 'LINE' as string | null,
  };

  it('ignores when a modal is open', () => {
    expect(classifySpacebarAction({ ...base, modalOpen: true, inputText: '50', activeTool: 'line' })).toBe('ignore');
  });

  it('submits token when inputText is non-empty', () => {
    expect(classifySpacebarAction({ ...base, idleInSelect: false, activeTool: 'line', inputText: '55' })).toBe('submit-token');
    expect(classifySpacebarAction({ ...base, idleInSelect: false, hotGripActive: true, inputText: '<30' })).toBe('submit-token');
    expect(classifySpacebarAction({ ...base, inputText: 'CP' })).toBe('submit-token');
  });

  it('finishes LINE/PLINE when at least 1 segment (2+ points) has been placed and input is empty', () => {
    expect(classifySpacebarAction({ ...base, idleInSelect: false, activeTool: 'polyline', pointCount: 2 })).toBe('finish-path');
    expect(classifySpacebarAction({ ...base, idleInSelect: false, activeTool: 'line', pointCount: 2 })).toBe('finish-path');
  });

  it('cancels active non-select tool when empty and path cannot be finished', () => {
    expect(classifySpacebarAction({ ...base, idleInSelect: false, activeTool: 'polyline', pointCount: 1 })).toBe('cancel-tool');
    expect(classifySpacebarAction({ ...base, idleInSelect: false, activeTool: 'circle', pointCount: 1 })).toBe('cancel-tool');
  });

  it('repeats last repeatable command only when idle in select with empty input', () => {
    expect(classifySpacebarAction({ ...base })).toBe('repeat-last');
    expect(classifySpacebarAction({ ...base, lastRepeatableCommand: null })).toBe('ignore');
    expect(classifySpacebarAction({ ...base, idleInSelect: false })).toBe('ignore');
    expect(classifySpacebarAction({ ...base, idleInSelect: false, hotGripActive: true })).toBe('ignore');
  });
});

describe('DynamicHud', () => {
  it('hides when disabled, invisible, or screenPos is null', () => {
    const common = {
      canvasSize: { width: 800, height: 600 },
      promptLabel: 'LINE · Điểm tiếp theo',
      basePoint: { x: 0, y: 0 },
      currentPoint: { x: 50, y: 0 },
      inputText: '50',
    };
    const r1 = render(React.createElement(DynamicHud, { ...common, enabled: false, visible: true, screenPos: { x: 100, y: 100 } }));
    expect(screen.queryByTestId('cad-dynamic-hud')).toBeNull();
    r1.unmount();

    const r2 = render(React.createElement(DynamicHud, { ...common, enabled: true, visible: false, screenPos: { x: 100, y: 100 } }));
    expect(screen.queryByTestId('cad-dynamic-hud')).toBeNull();
    r2.unmount();

    render(React.createElement(DynamicHud, { ...common, enabled: true, visible: true, screenPos: null }));
    expect(screen.queryByTestId('cad-dynamic-hud')).toBeNull();
  });

  it('renders status HUD with live L/∠θ°, angle lock, mirrored token, and viewport clamping', () => {
    render(
      React.createElement(DynamicHud, {
        enabled: true,
        visible: true,
        screenPos: { x: 780, y: 580 },
        canvasSize: { width: 800, height: 600 },
        promptLabel: 'LINE · Điểm tiếp theo',
        basePoint: { x: 0, y: 0 },
        currentPoint: { x: 30, y: 40 },
        inputText: '55',
        angleLockDeg: 30,
      }),
    );

    const hud = screen.getByTestId('cad-dynamic-hud');
    expect(hud).toHaveAttribute('role', 'status');
    expect(hud.style.pointerEvents).toBe('none');
    expect(hud.style.left).toBe('580px');
    expect(hud.style.top).toBe('536px');
    expect(screen.getByTestId('cad-dynamic-hud-prompt')).toHaveTextContent('LINE · Điểm tiếp theo');
    expect(screen.getByTestId('cad-dynamic-hud-readout')).toHaveTextContent('L: 50 mm · ∠30° (<30°)');
    expect(screen.getByTestId('cad-dynamic-hud-input')).toHaveTextContent('55');
  });

  it('shows WCS X, Y before basePoint and clamps safely on tiny viewports', () => {
    expect(clampHudPosition({ x: -50, y: -20 }, { width: 800, height: 600 })).toEqual({ x: 8, y: 8 });
    expect(clampHudPosition({ x: 100, y: 100 }, { width: 150, height: 40 })).toEqual({ x: 8, y: 8 });

    render(
      React.createElement(DynamicHud, {
        enabled: true,
        visible: true,
        screenPos: { x: 40, y: 50 },
        canvasSize: { width: 640, height: 480 },
        promptLabel: 'LINE · Điểm đầu',
        basePoint: null,
        currentPoint: { x: 12.5, y: 24 },
        inputText: '',
      }),
    );

    expect(screen.getByTestId('cad-dynamic-hud-readout')).toHaveTextContent('X: 12.5 · Y: 24 mm');
    expect(screen.getByTestId('cad-dynamic-hud-input')).toHaveTextContent('x,y');
  });
});
