/**
 * Staged CNC Overkill Cleanup Modal Dialog (AutoCAD Delete Duplicate Objects parity)
 * Contract #13: F-CNC-OVERKILL-CLEANUP (CAD-MODIFY-CLEANUP-B01)
 */

import { useEffect, useRef, useState } from 'react';
import type { CADEntity } from '../../lib/dxf-editor/types';
import { CadIcon } from './CadIcons';
import {
  OVERKILL_MAX_TOLERANCE,
  OVERKILL_MIN_TOLERANCE,
  OVERKILL_PRESETS,
  auditOverkill,
  type OverkillAuditResult,
  type OverkillOptions,
} from './overkillCleanup';

export interface OverkillDialogProps {
  entities: CADEntity[];
  isEditable?: (entity: CADEntity) => boolean;
  initialOptions?: Partial<OverkillOptions>;
  onPreview?: (audit: OverkillAuditResult, options: OverkillOptions) => void;
  onApply: (audit: OverkillAuditResult, options: OverkillOptions) => void;
  onClose: () => void;
}

export function OverkillDialog({
  entities,
  isEditable,
  initialOptions,
  onPreview,
  onApply,
  onClose,
}: OverkillDialogProps) {
  const [toleranceText, setToleranceText] = useState<string>(
    String(initialOptions?.tolerance ?? 0.01),
  );
  const [ignoreLayer, setIgnoreLayer] = useState<boolean>(initialOptions?.ignoreLayer ?? false);
  const [ignoreColor, setIgnoreColor] = useState<boolean>(initialOptions?.ignoreColor ?? false);
  const [ignoreLineType, setIgnoreLineType] = useState<boolean>(
    initialOptions?.ignoreLineType ?? false,
  );
  const [ignoreLineWeight, setIgnoreLineWeight] = useState<boolean>(
    initialOptions?.ignoreLineWeight ?? false,
  );
  const [audit, setAudit] = useState<OverkillAuditResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const dialogRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const previous = document.activeElement;
    dialogRef.current?.querySelector<HTMLInputElement>('input')?.focus();
    return () => {
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);

  function parseOptions(): OverkillOptions {
    const trimmed = toleranceText.trim();
    const numeric = /^\+?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(trimmed)
      ? Number(trimmed)
      : NaN;
    if (
      !Number.isFinite(numeric) ||
      numeric < OVERKILL_MIN_TOLERANCE ||
      numeric > OVERKILL_MAX_TOLERANCE
    ) {
      throw new Error(
        `Dung sai Tolerance phải là số hữu hạn trong khoảng [${OVERKILL_MIN_TOLERANCE}, ${OVERKILL_MAX_TOLERANCE}] mm.`,
      );
    }
    return {
      tolerance: numeric,
      ignoreLayer,
      ignoreColor,
      ignoreLineType,
      ignoreLineWeight,
    };
  }

  function invalidatePreview() {
    setAudit(null);
    setError(null);
  }

  function handlePreview() {
    try {
      const options = parseOptions();
      const result = auditOverkill(entities, options, isEditable);
      setError(null);
      setAudit(result);
      onPreview?.(result, options);
    } catch (cause) {
      setAudit(null);
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  function handleApply() {
    if (!audit) return;
    try {
      const options = parseOptions();
      const hasChanges = audit.removedCount > 0 || audit.polylineVerticesCleaned > 0;
      if (!hasChanges) {
        onClose();
        return;
      }
      onApply(audit, options);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  const hasChanges = !!audit && (audit.removedCount > 0 || audit.polylineVerticesCleaned > 0);

  return (
    <div className="cad-modal-backdrop">
      <section
        ref={dialogRef}
        className="cad-dialog cad-overkill-dialog acad-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="CNC Overkill Cleanup"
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
          <CadIcon name="overkill" size={16} />
          <h2>Delete Duplicate Objects (OVERKILL)</h2>
        </div>
        <p className="acad-dialog-sub">
          Quét trùng lặp, đoạn thẳng đồng tuyến chồng đè, micro-entity và đỉnh trùng POLYLINE.
          Chạy Preview chỉ đọc — Apply ghi 1 bước Undo.
        </p>

        <fieldset className="acad-fieldset">
          <legend>Object Comparison Settings</legend>
          <div className="acad-field-inline">
            <label className="acad-field-row">
              <span>Tolerance (mm):</span>
              <input
                type="text"
                aria-label="Tolerance (mm)"
                value={toleranceText}
                onChange={event => {
                  setToleranceText(event.target.value);
                  invalidatePreview();
                }}
              />
            </label>
            <div className="acad-preset-chips">
              {OVERKILL_PRESETS.map(preset => (
                <button
                  key={preset.value}
                  type="button"
                  className={`acad-chip-btn ${toleranceText === String(preset.value) ? 'is-active' : ''}`}
                  onClick={() => {
                    setToleranceText(String(preset.value));
                    invalidatePreview();
                  }}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="acad-sub-label">Ignore object property:</div>
          <div className="acad-check-grid-2">
            <label className="acad-check-row">
              <input
                type="checkbox"
                checked={ignoreColor}
                onChange={event => {
                  setIgnoreColor(event.target.checked);
                  invalidatePreview();
                }}
              />
              Color
            </label>
            <label className="acad-check-row">
              <input
                type="checkbox"
                checked={ignoreLayer}
                onChange={event => {
                  setIgnoreLayer(event.target.checked);
                  invalidatePreview();
                }}
              />
              Layer
            </label>
            <label className="acad-check-row">
              <input
                type="checkbox"
                checked={ignoreLineType}
                onChange={event => {
                  setIgnoreLineType(event.target.checked);
                  invalidatePreview();
                }}
              />
              Linetype
            </label>
            <label className="acad-check-row">
              <input
                type="checkbox"
                checked={ignoreLineWeight}
                onChange={event => {
                  setIgnoreLineWeight(event.target.checked);
                  invalidatePreview();
                }}
              />
              Lineweight
            </label>
          </div>
        </fieldset>

        <fieldset className="acad-fieldset">
          <legend>Options (CNC Optimization)</legend>
          <ul className="acad-options-summary">
            <li>✓ Optimize segments within polylines (remove duplicate vertices)</li>
            <li>✓ Combine co-linear objects that partially overlap or align end-to-end</li>
            <li>✓ Remove zero-length / micro CNC slivers &amp; preserve locked layers</li>
          </ul>
        </fieldset>

        {error && (
          <p role="alert" className="acad-dialog-error">
            {error}
          </p>
        )}

        {audit && (
          <div className="acad-audit-box" role="status" aria-label="Overkill audit breakdown">
            <div className="acad-audit-head">
              <strong style={{ color: '#a21caf' }}>
                Trước → Sau: {audit.beforeCount} → {audit.afterCount}
              </strong>
              <span>(Loại bỏ {audit.removedCount} đối tượng)</span>
            </div>
            <ul>
              <li>Trùng lặp (Duplicates): {audit.duplicateCount}</li>
              <li>Gộp đồng tuyến (Collinear merges): {audit.collinearMergedCount}</li>
              <li>Micro-entity loại bỏ: {audit.microRemovedCount}</li>
              <li>Đỉnh trùng POLYLINE đã gộp: {audit.polylineVerticesCleaned}</li>
              <li>Đối tượng khóa bỏ qua (Locked skipped): {audit.skippedLockedCount}</li>
            </ul>
            {!hasChanges && (
              <span className="acad-audit-clean">
                Không phát hiện vấn đề nào — bản vẽ đã sạch (Apply sẽ thoát an toàn không ghi Undo).
              </span>
            )}
          </div>
        )}

        <div className="cad-overkill-actions acad-dialog-footer">
          <button type="button" className="acad-btn-subtle" onClick={handlePreview}>
            Quét kiểm tra (Preview)
          </button>
          <button type="button" className="acad-btn-primary" disabled={!audit} onClick={handleApply}>
            Làm sạch (Apply)
          </button>
          <button type="button" className="acad-btn-subtle" onClick={onClose}>
            Đóng
          </button>
        </div>
      </section>
    </div>
  );
}
