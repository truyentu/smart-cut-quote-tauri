import type { Point2D } from '../../lib/dxf-editor/types';

export interface DynamicHudProps {
  enabled: boolean;
  visible: boolean;
  screenPos: Point2D | null;
  canvasSize: { width: number; height: number };
  promptLabel: string;
  basePoint: Point2D | null;
  currentPoint: Point2D | null;
  inputText: string;
  angleLockDeg?: number | null;
  role?: string;
  canvasTheme?: 'light' | 'dark';
}

const HUD_MARGIN = 8;
const HUD_RIGHT_RESERVE = 220;
const HUD_BOTTOM_RESERVE = 64;
const CURSOR_OFFSET = 16;

function fmt(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = value.toFixed(2).replace(/\.?0+$/, '');
  return rounded === '' || rounded === '-0' ? '0' : rounded;
}

function normalizeDeg(deg: number): number {
  const mod = ((deg % 360) + 360) % 360;
  return mod >= 360 || Object.is(mod, -0) ? 0 : mod;
}

export function clampHudPosition(
  screenPos: Point2D,
  canvasSize: { width: number; height: number },
): Point2D {
  const maxX = Math.max(HUD_MARGIN, canvasSize.width - HUD_RIGHT_RESERVE);
  const maxY = Math.max(HUD_MARGIN, canvasSize.height - HUD_BOTTOM_RESERVE);
  const rawX = Number.isFinite(screenPos.x) ? screenPos.x + CURSOR_OFFSET : HUD_MARGIN;
  const rawY = Number.isFinite(screenPos.y) ? screenPos.y + CURSOR_OFFSET : HUD_MARGIN;
  return {
    x: Math.max(HUD_MARGIN, Math.min(maxX, rawX)),
    y: Math.max(HUD_MARGIN, Math.min(maxY, rawY)),
  };
}

export function DynamicHud({
  enabled,
  visible,
  screenPos,
  canvasSize,
  promptLabel,
  basePoint,
  currentPoint,
  inputText,
  angleLockDeg = null,
  role = 'status',
  canvasTheme = 'light',
}: DynamicHudProps) {
  if (!enabled || !visible || !screenPos || !Number.isFinite(screenPos.x) || !Number.isFinite(screenPos.y)) {
    return null;
  }

  const pos = clampHudPosition(screenPos, canvasSize);
  const isDark = canvasTheme === 'dark';
  const hasBase =
    basePoint !== null && Number.isFinite(basePoint.x) && Number.isFinite(basePoint.y);
  const hasCurrent =
    currentPoint !== null && Number.isFinite(currentPoint.x) && Number.isFinite(currentPoint.y);

  let readoutText = 'X: — · Y: —';
  if (hasBase && hasCurrent) {
    const dx = currentPoint.x - basePoint.x;
    const dy = currentPoint.y - basePoint.y;
    const dist = Math.hypot(dx, dy);
    const angle =
      angleLockDeg != null && Number.isFinite(angleLockDeg)
        ? normalizeDeg(angleLockDeg)
        : dist > 1e-9
          ? normalizeDeg((Math.atan2(dy, dx) * 180) / Math.PI)
          : 0;
    const lockSuffix =
      angleLockDeg != null && Number.isFinite(angleLockDeg)
        ? ` (<${fmt(normalizeDeg(angleLockDeg))}°)`
        : '';
    readoutText = `L: ${fmt(dist)} mm · ∠${fmt(angle)}°${lockSuffix}`;
  } else if (hasCurrent) {
    readoutText = `X: ${fmt(currentPoint.x)} · Y: ${fmt(currentPoint.y)} mm`;
  }

  const trimmedInput = inputText.trim();
  const placeholder = hasBase ? 'Distance / @dx,dy / <angle' : 'x,y';

  return (
    <div
      role={role}
      aria-label="Dynamic Input HUD"
      data-testid="cad-dynamic-hud"
      className="acad-dyn-hud"
      style={{
        position: 'absolute',
        left: `${pos.x}px`,
        top: `${pos.y}px`,
        pointerEvents: 'none',
        zIndex: 24,
        maxWidth: '220px',
        padding: '4px 7px',
        borderRadius: '4px',
        background: isDark ? 'rgba(34, 42, 52, 0.95)' : 'rgba(255, 255, 255, 0.96)',
        border: isDark ? '1px solid #4f6782' : '1px solid #cbd5e1',
        boxShadow: isDark ? '0 4px 14px rgba(0, 0, 0, 0.52)' : '0 4px 14px rgba(15, 23, 42, 0.14)',
        color: isDark ? '#e2eaf3' : '#0f172a',
        fontSize: '10.5px',
        lineHeight: 1.3,
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
        userSelect: 'none',
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
      }}
    >
      <div
        data-testid="cad-dynamic-hud-prompt"
        style={{
          color: isDark ? '#c9d7e6' : '#1e293b',
          fontWeight: 600,
          fontFamily: "'Segoe UI', system-ui, sans-serif",
          fontSize: '10.5px',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        }}
      >
        {promptLabel}
      </div>
      <div
        data-testid="cad-dynamic-hud-readout"
        style={{
          color: isDark ? '#63df98' : '#15803d',
          marginTop: '2px',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        }}
      >
        {readoutText}
      </div>
      <div
        data-testid="cad-dynamic-hud-input"
        style={{
          marginTop: '2px',
          padding: '1px 5px',
          borderRadius: '3px',
          background: trimmedInput
            ? isDark
              ? '#1c3b61'
              : '#e3f2fd'
            : isDark
              ? '#182029'
              : '#f8fafc',
          border: trimmedInput
            ? isDark
              ? '1px solid #4fa3ff'
              : '1px solid #1976d2'
            : isDark
              ? '1px solid #3c4c5f'
              : '1px solid #cbd5e1',
          color: trimmedInput
            ? isDark
              ? '#ffffff'
              : '#0d47a1'
            : isDark
              ? '#8598ad'
              : '#64748b',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        }}
      >
        {trimmedInput || placeholder}
      </div>
    </div>
  );
}
