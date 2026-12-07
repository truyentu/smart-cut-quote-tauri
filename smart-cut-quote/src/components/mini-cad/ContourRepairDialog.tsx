/**
 * CNC Open-Contour Diagnostic & Auto-Fix Modal Dialog for MiniCAD
 * Replaces legacy DXF Healing with a real 1-Undo-step gap/open-contour repair workflow.
 */

import { useEffect, useRef, useState } from 'react';
import type { CADEntity } from '../../lib/dxf-editor/types';
import type { BlockDefinition, CncIntent } from './cadEntities';
import { CadIcon } from './CadIcons';
import {
  CONTOUR_REPAIR_MAX_TOLERANCE,
  CONTOUR_REPAIR_MIN_TOLERANCE,
  CONTOUR_REPAIR_PRESETS,
  auditContourRepair,
  type ContourRepairAuditResult,
  type ContourRepairIssue,
  type ContourRepairOptions,
} from './contourRepair';

export interface ContourRepairDialogProps {
  entities: ReadonlyMap<string, CADEntity> | CADEntity[];
  cncIntents?: ReadonlyMap<string, CncIntent>;
  blocks?: ReadonlyMap<string, BlockDefinition>;
  isEditable?: (entity: CADEntity) => boolean;
  initialTolerance?: number;
  onPreview?: (audit: ContourRepairAuditResult) => void;
  onLocateIssue?: (issue: ContourRepairIssue) => void;
  onApply: (audit: ContourRepairAuditResult, options: ContourRepairOptions) => void;
  onOpenOverkill?: () => void;
  onClose: () => void;
}

const KIND_LABEL: Record<ContourRepairIssue['kind'], string> = {
  gap: 'Khe hở (Gap)',
  'open-polyline': 'Polyline hở',
  micro: 'Micro-entity',
  dangling: 'Đầu hở (Thủ công)',
};

export function ContourRepairDialog({
  entities,
  cncIntents,
  blocks,
  isEditable,
  initialTolerance = 0.5,
  onPreview,
  onLocateIssue,
  onApply,
  onOpenOverkill,
  onClose,
}: ContourRepairDialogProps) {
  const [toleranceText, setToleranceText] = useState<string>(String(initialTolerance));
  const [audit, setAudit] = useState<ContourRepairAuditResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLElement>(null);

  function parseOptions(rawText = toleranceText): ContourRepairOptions {
    const trimmed = rawText.trim();
    const numeric = /^\+?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(trimmed)
      ? Number(trimmed)
      : NaN;
    if (
      !Number.isFinite(numeric) ||
      numeric < CONTOUR_REPAIR_MIN_TOLERANCE ||
      numeric > CONTOUR_REPAIR_MAX_TOLERANCE
    ) {
      throw new Error(
        `Dung sai phải là số hữu hạn trong khoảng [${CONTOUR_REPAIR_MIN_TOLERANCE}, ${CONTOUR_REPAIR_MAX_TOLERANCE}] mm.`,
      );
    }
    return { tolerance: numeric };
  }

  function runScan(rawText = toleranceText, targetEntities: ReadonlyMap<string, CADEntity> | CADEntity[] = entities) {
    try {
      const options = parseOptions(rawText);
      const list = Array.isArray(targetEntities) ? targetEntities : [...targetEntities.values()];
      const result = auditContourRepair(list, options, isEditable, cncIntents, blocks);
      setError(null);
      setAudit(result);
      onPreview?.(result);
    } catch (cause) {
      setAudit(null);
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  useEffect(() => {
    const previous = document.activeElement;
    dialogRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
    return () => {
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);

  // Auto-scan whenever dialog mounts or underlying entities change (e.g. after Apply / Undo)
  useEffect(() => {
    runScan(toleranceText, entities);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entities]);

  function handleApply() {
    if (!audit || audit.fixedCount <= 0) return;
    try {
      const options = parseOptions();
      onApply(audit, options);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  return (
    <div className="cad-modal-backdrop">
      <section
        ref={dialogRef}
        className="cad-dialog cad-overkill-dialog acad-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Kiểm tra & Vá biên hở"
        onKeyDown={event => {
          if (event.key === 'Escape') {
            event.preventDefault();
            onClose();
            return;
          }
          if (event.key !== 'Tab' || !dialogRef.current) return;
          const controls = [
            ...dialogRef.current.querySelectorAll<HTMLElement>('input,button,select'),
          ].filter(el => !('disabled' in el && (el as HTMLButtonElement).disabled));
          if (!controls.length) return;
          const first = controls[0];
          const last = controls[controls.length - 1];
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
          }
        }}
      >
        <div className="acad-dialog-titlebar">
          <CadIcon name="repair" size={16} />
          <h2>Kiểm tra &amp; Vá biên hở (REPAIR)</h2>
        </div>
        <p className="acad-dialog-sub">
          Quét khe hở (Gap), Polyline chưa đóng kín, đoạn siêu ngắn và đầu thừa trên nét cắt [CUT].
          Bỏ qua chữ/kích thước/đường chấn. Tự động vá ghi 1 bước Undo an toàn.
        </p>

        <fieldset className="acad-fieldset">
          <legend>Dung sai khép kín (Gap Tolerance)</legend>
          <div className="acad-field-inline">
            <label className="acad-field-row">
              <span>Tolerance (mm):</span>
              <input
                type="text"
                aria-label="Gap tolerance (mm)"
                value={toleranceText}
                onChange={event => setToleranceText(event.target.value)}
                onKeyDown={event => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    runScan(toleranceText, entities);
                  }
                }}
              />
            </label>
            <div className="acad-preset-chips">
              {CONTOUR_REPAIR_PRESETS.map(preset => (
                <button
                  key={preset.value}
                  type="button"
                  className={`acad-chip-btn ${toleranceText === String(preset.value) ? 'is-active' : ''}`}
                  onClick={() => {
                    const next = String(preset.value);
                    setToleranceText(next);
                    runScan(next, entities);
                  }}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
        </fieldset>

        {error && (
          <p role="alert" className="acad-dialog-error">
            {error}
          </p>
        )}

        {audit && (
          <div className="acad-audit-box" role="status" aria-label="Contour repair audit breakdown">
            <div className="acad-audit-head">
              <strong style={{ color: audit.issues.length === 0 ? '#15803d' : '#c2410c' }}>
                {audit.issues.length === 0
                  ? 'Biên cắt đã khép kín (0 lỗi)'
                  : `Phát hiện ${audit.issues.length} lỗi biên hở (${audit.fixedCount} tự động vá được, ${audit.manualCount} cần sửa tay)`}
              </strong>
            </div>
            <ul>
              <li>Khe hở tự khép (Gaps): {audit.gapFixedCount}</li>
              <li>Polyline chưa đóng kín: {audit.openPolylineFixedCount}</li>
              <li>Micro-entity loại bỏ: {audit.microRemovedCount}</li>
              <li>Đầu hở vượt dung sai (cần sửa tay): {audit.danglingCount}</li>
              {audit.skippedLockedCount > 0 && (
                <li>Đối tượng trên layer khóa bỏ qua: {audit.skippedLockedCount}</li>
              )}
            </ul>

            {audit.issues.length > 0 && (
              <ul
                style={{
                  maxHeight: 160,
                  overflowY: 'auto',
                  marginTop: 8,
                  padding: '4px 0',
                  borderTop: '1px solid rgba(148,163,184,0.35)',
                  listStyle: 'none',
                }}
              >
                {audit.issues.map(issue => (
                  <li
                    key={issue.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      padding: '4px 2px',
                    }}
                  >
                    <span style={{ fontSize: 12 }}>
                      <strong style={{ color: issue.autoFixable ? '#d97706' : '#dc2626' }}>
                        [{KIND_LABEL[issue.kind]}]
                      </strong>{' '}
                      {issue.description}
                    </span>
                    {onLocateIssue && (
                      <button
                        type="button"
                        className="acad-chip-btn"
                        onClick={() => onLocateIssue(issue)}
                      >
                        Zoom tới lỗi
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}

            {audit.issues.length === 0 && (
              <span className="acad-audit-clean">
                Tất cả biên cắt đều kín — sẵn sàng Apply vào báo giá hoặc Export DXF.
              </span>
            )}
          </div>
        )}

        <div className="cad-overkill-actions acad-dialog-footer">
          <button type="button" className="acad-btn-subtle" onClick={() => runScan(toleranceText, entities)}>
            Quét lại (Scan)
          </button>
          {onOpenOverkill && (
            <button type="button" className="acad-btn-subtle" onClick={onOpenOverkill}>
              Mở Overkill
            </button>
          )}
          <button
            type="button"
            className="acad-btn-primary"
            disabled={!audit || audit.fixedCount === 0}
            onClick={handleApply}
          >
            {audit && audit.fixedCount > 0
              ? `Tự động vá (${audit.fixedCount} lỗi)`
              : 'Tự động vá (0 lỗi)'}
          </button>
          <button type="button" className="acad-btn-subtle" onClick={onClose}>
            Đóng
          </button>
        </div>
      </section>
    </div>
  );
}
