/**
 * Floating Read-Only Geometric Inquiry Readout Panel
 * Contract #12: F-INQUIRY-MEASURE (CAD-MODIFY-CLEANUP-B01)
 */

import type { CSSProperties } from 'react';
import type {
  DistanceMeasurement,
  EntityListReport,
  IdPointReport,
  NetAreaMeasurement,
  QuickMeasureResult,
  RadiusMeasurement,
} from './inquiryMeasure';

export type InquiryMode = 'quick' | 'distance' | 'area' | 'radius' | 'list' | 'id';

export interface InquiryOverlayPanelProps {
  mode: InquiryMode;
  onModeChange: (mode: InquiryMode) => void;
  onClose: () => void;
  quickResult?: QuickMeasureResult | null;
  distanceResult?: DistanceMeasurement | null;
  areaResult?: NetAreaMeasurement | null;
  radiusResult?: RadiusMeasurement | null;
  listReport?: EntityListReport | null;
  idResult?: IdPointReport | null;
  errorMessage?: string | null;
}

const MODE_PILLS: ReadonlyArray<{ id: InquiryMode; label: string }> = [
  { id: 'quick', label: 'Quick' },
  { id: 'distance', label: 'Distance' },
  { id: 'area', label: 'Area' },
  { id: 'radius', label: 'Radius' },
  { id: 'list', label: 'LIST' },
  { id: 'id', label: 'ID' },
];

const PANEL_STYLE: CSSProperties = {
  background: 'rgba(255, 255, 255, 0.97)',
  border: '1px solid #cbd5e1',
  borderTop: '3px solid #1976d2',
  borderRadius: '6px',
  padding: '10px 12px',
  color: '#1e293b',
  minWidth: '286px',
  maxWidth: '390px',
  boxShadow: '0 12px 32px rgba(15, 23, 42, 0.16)',
  fontSize: '11px',
};

const HEADER_STYLE: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '8px',
  marginBottom: '8px',
};

const PILLS_STYLE: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: '4px',
  marginBottom: '8px',
};

const GRID_STYLE: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'auto 1fr',
  gap: '4px 12px',
  margin: 0,
};

function fmt(value: number, decimals = 3): string {
  return Number.isFinite(value) ? value.toFixed(decimals) : '0.000';
}

export function InquiryOverlayPanel({
  mode,
  onModeChange,
  onClose,
  quickResult,
  distanceResult,
  areaResult,
  radiusResult,
  listReport,
  idResult,
  errorMessage,
}: InquiryOverlayPanelProps) {
  return (
    <section
      className="cad-inquiry-overlay"
      role="region"
      aria-label="Inquiry Readout"
      style={PANEL_STYLE}
      onKeyDown={event => {
        if (event.key === 'Escape') {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <header className="cad-inquiry-header" style={HEADER_STYLE}>
        <div>
          <strong style={{ color: '#0f172a' }}>MEASUREGEOM · Read-Only</strong>{' '}
          <span
            className="cad-inquiry-readonly-badge"
            style={{
              fontSize: '10px',
              color: '#166534',
              background: '#dcfce7',
              border: '1px solid #86efac',
              padding: '1px 6px',
              borderRadius: '3px',
              fontWeight: 600,
            }}
          >
            CLEAN
          </span>
        </div>
        <button type="button" className="acad-btn-subtle" onClick={onClose}>
          Đóng (Esc)
        </button>
      </header>

      <div
        className="cad-inquiry-modes"
        role="group"
        aria-label="Inquiry modes"
        style={PILLS_STYLE}
      >
        {MODE_PILLS.map(pill => {
          const active = mode === pill.id;
          return (
            <button
              key={pill.id}
              type="button"
              aria-pressed={active}
              onClick={() => onModeChange(pill.id)}
              style={{
                padding: '3px 8px',
                border: active ? '1px solid #1976d2' : '1px solid #cbd5e1',
                background: active ? '#e3f2fd' : '#f8fafc',
                color: active ? '#0d47a1' : '#475569',
                fontWeight: active ? 600 : 500,
                borderRadius: '4px',
              }}
            >
              {pill.label}
            </button>
          );
        })}
      </div>

      {errorMessage && (
        <p
          role="alert"
          style={{
            color: '#b91c1c',
            background: '#fef2f2',
            border: '1px solid #fecaca',
            padding: '6px 8px',
            borderRadius: '4px',
            marginBottom: '8px',
          }}
        >
          {errorMessage}
        </p>
      )}

      {mode === 'quick' && (
        <div className="cad-inquiry-body">
          {quickResult ? (
            <dl style={GRID_STYLE}>
              <dt style={{ color: '#64748b' }}>Con trỏ</dt>
              <dd style={{ margin: 0, fontFamily: 'monospace', color: '#0f172a' }}>
                ({fmt(quickResult.cursor.x)}, {fmt(quickResult.cursor.y)}) mm
              </dd>
              <dt style={{ color: '#64748b' }}>Khoảng ngang (H)</dt>
              <dd style={{ margin: 0, fontFamily: 'monospace', color: '#b45309', fontWeight: 600 }}>
                {quickResult.horizontal ? `${fmt(quickResult.horizontal.distance)} mm` : '—'}
              </dd>
              <dt style={{ color: '#64748b' }}>Khoảng dọc (V)</dt>
              <dd style={{ margin: 0, fontFamily: 'monospace', color: '#b45309', fontWeight: 600 }}>
                {quickResult.vertical ? `${fmt(quickResult.vertical.distance)} mm` : '—'}
              </dd>
              <dt style={{ color: '#64748b' }}>Góc đỉnh gần</dt>
              <dd style={{ margin: 0, fontFamily: 'monospace', color: '#0f172a' }}>
                {quickResult.nearbyCorner
                  ? `${fmt(quickResult.nearbyCorner.angleDeg, 2)}°${quickResult.nearbyCorner.isRightAngle ? ' (Vuông 90°)' : ''}`
                  : '—'}
              </dd>
            </dl>
          ) : (
            <p style={{ color: '#64748b', margin: 0 }}>
              Di chuột trên bản vẽ để đo nhanh khoảng cách ngang/dọc và góc đỉnh.
            </p>
          )}
        </div>
      )}

      {mode === 'distance' && (
        <div className="cad-inquiry-body">
          {distanceResult ? (
            <dl style={GRID_STYLE}>
              <dt style={{ color: '#64748b' }}>Distance (L)</dt>
              <dd style={{ margin: 0, fontFamily: 'monospace', color: '#15803d', fontWeight: 600 }}>
                {fmt(distanceResult.distance)} mm
              </dd>
              <dt style={{ color: '#64748b' }}>ΔX / ΔY</dt>
              <dd style={{ margin: 0, fontFamily: 'monospace', color: '#0f172a' }}>
                ΔX = {fmt(distanceResult.dx)} mm · ΔY = {fmt(distanceResult.dy)} mm
              </dd>
              <dt style={{ color: '#64748b' }}>Góc WCS</dt>
              <dd style={{ margin: 0, fontFamily: 'monospace', color: '#0f172a' }}>
                ∠{fmt(distanceResult.angleDeg, 2)}°
              </dd>
            </dl>
          ) : (
            <p style={{ color: '#64748b', margin: 0 }}>
              Chọn 2 điểm để đo khoảng cách L, ΔX, ΔY và góc WCS (DIST).
            </p>
          )}
        </div>
      )}

      {mode === 'area' && (
        <div className="cad-inquiry-body">
          {areaResult ? (
            <dl style={GRID_STYLE}>
              <dt style={{ color: '#64748b' }}>Biên ngoài</dt>
              <dd style={{ margin: 0, fontFamily: 'monospace', color: '#0f172a' }}>{areaResult.outerId}</dd>
              <dt style={{ color: '#64748b' }}>Net Area</dt>
              <dd style={{ margin: 0, fontFamily: 'monospace', color: '#15803d', fontWeight: 600 }}>
                {fmt(areaResult.netArea, 2)} mm²
              </dd>
              <dt style={{ color: '#64748b' }}>Gross Area</dt>
              <dd style={{ margin: 0, fontFamily: 'monospace', color: '#0f172a' }}>
                {fmt(areaResult.grossArea, 2)} mm²
              </dd>
              <dt style={{ color: '#64748b' }}>Holes Subtracted</dt>
              <dd style={{ margin: 0, fontFamily: 'monospace', color: '#0f172a' }}>
                {areaResult.holesCount} ({fmt(areaResult.holesArea, 2)} mm²)
              </dd>
              <dt style={{ color: '#64748b' }}>Total Cut Perimeter</dt>
              <dd style={{ margin: 0, fontFamily: 'monospace', color: '#b45309', fontWeight: 600 }}>
                {fmt(areaResult.totalCutPerimeter, 2)} mm
              </dd>
            </dl>
          ) : (
            <p style={{ color: '#64748b', margin: 0 }}>
              Chọn biên dạng kín hoặc điểm bên trong để tính diện tích ròng &amp; chu vi cắt (AREA).
            </p>
          )}
        </div>
      )}

      {mode === 'radius' && (
        <div className="cad-inquiry-body">
          {radiusResult ? (
            <dl style={GRID_STYLE}>
              <dt style={{ color: '#64748b' }}>Radius (R)</dt>
              <dd style={{ margin: 0, fontFamily: 'monospace', color: '#15803d', fontWeight: 600 }}>
                {fmt(radiusResult.radius)} mm
              </dd>
              <dt style={{ color: '#64748b' }}>Diameter (Ø)</dt>
              <dd style={{ margin: 0, fontFamily: 'monospace', color: '#0f172a' }}>
                {fmt(radiusResult.diameter)} mm
              </dd>
              <dt style={{ color: '#64748b' }}>Center</dt>
              <dd style={{ margin: 0, fontFamily: 'monospace', color: '#0f172a' }}>
                ({fmt(radiusResult.center.x)}, {fmt(radiusResult.center.y)}) mm
              </dd>
              {radiusResult.arcLength !== undefined && (
                <>
                  <dt style={{ color: '#64748b' }}>Arc Length</dt>
                  <dd style={{ margin: 0, fontFamily: 'monospace', color: '#0f172a' }}>
                    {fmt(radiusResult.arcLength)} mm
                  </dd>
                </>
              )}
            </dl>
          ) : (
            <p style={{ color: '#64748b', margin: 0 }}>
              Chọn CIRCLE, ARC hoặc đoạn cung của POLYLINE để đo bán kính &amp; đường kính.
            </p>
          )}
        </div>
      )}

      {mode === 'list' && (
        <div className="cad-inquiry-body">
          {listReport ? (
            <>
              <dl style={{ ...GRID_STYLE, marginBottom: '6px' }}>
                <dt style={{ color: '#64748b' }}>Entity</dt>
                <dd style={{ margin: 0, fontFamily: 'monospace', color: '#0f172a' }}>
                  {listReport.type} · {listReport.id}
                </dd>
                <dt style={{ color: '#64748b' }}>Layer / Style</dt>
                <dd style={{ margin: 0, fontFamily: 'monospace', color: '#0f172a' }}>
                  {listReport.layer} · {listReport.color} · {listReport.lineType}
                </dd>
                <dt style={{ color: '#64748b' }}>Length</dt>
                <dd style={{ margin: 0, fontFamily: 'monospace', color: '#0f172a' }}>
                  {fmt(listReport.length)} mm
                </dd>
                {listReport.area > 0 && (
                  <>
                    <dt style={{ color: '#64748b' }}>Area</dt>
                    <dd style={{ margin: 0, fontFamily: 'monospace', color: '#0f172a' }}>
                      {fmt(listReport.area, 2)} mm²
                    </dd>
                  </>
                )}
              </dl>
              <pre
                style={{
                  margin: 0,
                  padding: '6px 8px',
                  background: '#f8fafc',
                  border: '1px solid #cbd5e1',
                  borderRadius: '4px',
                  maxHeight: '140px',
                  overflow: 'auto',
                  fontSize: '10px',
                  lineHeight: 1.45,
                  color: '#1e293b',
                }}
              >
                {listReport.lines.join('\n')}
              </pre>
            </>
          ) : (
            <p style={{ color: '#64748b', margin: 0 }}>
              Chọn một đối tượng để xem báo cáo thuộc tính chi tiết (LIST).
            </p>
          )}
        </div>
      )}

      {mode === 'id' && (
        <div className="cad-inquiry-body">
          {idResult ? (
            <p
              style={{
                margin: 0,
                fontFamily: 'monospace',
                color: '#15803d',
                fontWeight: 600,
              }}
            >
              {idResult.text}
            </p>
          ) : (
            <p style={{ color: '#64748b', margin: 0 }}>
              Chọn điểm trên bản vẽ để đọc tọa độ WCS (X, Y, Z = 0.000 mm).
            </p>
          )}
        </div>
      )}
    </section>
  );
}
