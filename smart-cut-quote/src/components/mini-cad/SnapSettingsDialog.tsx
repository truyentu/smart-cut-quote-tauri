import { useEffect, useRef, useState } from 'react';
import { pointSnapModes, type PointSnapMode } from './pointSnap';
import { POLAR_INCREMENTS, type PolarIncrementDeg } from './otrackPolar';
import { CadIcon, type CadIconName } from './CadIcons';

export interface ExtendedSnapSettings {
  modes: PointSnapMode[];
  snapEnabled: boolean;
  otrackEnabled: boolean;
  polarEnabled: boolean;
  polarAngle: PolarIncrementDeg;
  dynHudEnabled: boolean;
  snapOverride: PointSnapMode | null;
}

export interface SnapSettingsDialogProps {
  modes: PointSnapMode[];
  onApply: (modes: PointSnapMode[]) => void;
  onClose: () => void;
  snapEnabled?: boolean;
  otrackEnabled?: boolean;
  polarEnabled?: boolean;
  polarAngle?: PolarIncrementDeg;
  dynHudEnabled?: boolean;
  snapOverride?: PointSnapMode | null;
  onApplyExtended?: (settings: ExtendedSnapSettings) => void;
}

const MODE_ICON: Record<PointSnapMode, CadIconName> = {
  endpoint: 'osnapEndpoint',
  midpoint: 'osnapMidpoint',
  center: 'osnapCenter',
  intersection: 'osnapIntersection',
  quadrant: 'osnapQuadrant',
  perpendicular: 'osnapPerpendicular',
  tangent: 'osnapTangent',
  nearest: 'osnapNearest',
};

const MODE_CODE: Record<PointSnapMode, string> = {
  endpoint: 'END',
  midpoint: 'MID',
  center: 'CEN',
  intersection: 'INT',
  quadrant: 'QUA',
  perpendicular: 'PER',
  tangent: 'TAN',
  nearest: 'NEA',
};

export function SnapSettingsDialog({
  modes,
  onApply,
  onClose,
  snapEnabled,
  otrackEnabled,
  polarEnabled,
  polarAngle,
  dynHudEnabled,
  snapOverride,
  onApplyExtended,
}: SnapSettingsDialogProps) {
  const [draft, setDraft] = useState<PointSnapMode[]>([...modes]);
  const [draftSnapEnabled, setDraftSnapEnabled] = useState<boolean>(snapEnabled ?? true);
  const [draftOtrackEnabled, setDraftOtrackEnabled] = useState<boolean>(otrackEnabled ?? false);
  const [draftPolarEnabled, setDraftPolarEnabled] = useState<boolean>(polarEnabled ?? false);
  const [draftPolarAngle, setDraftPolarAngle] = useState<PolarIncrementDeg>(polarAngle ?? 90);
  const [draftDynHudEnabled, setDraftDynHudEnabled] = useState<boolean>(dynHudEnabled ?? true);
  const [draftSnapOverride, setDraftSnapOverride] = useState<PointSnapMode | null>(
    snapOverride ?? null,
  );

  const showExtended =
    onApplyExtended !== undefined ||
    snapEnabled !== undefined ||
    otrackEnabled !== undefined ||
    polarEnabled !== undefined ||
    polarAngle !== undefined ||
    dynHudEnabled !== undefined ||
    snapOverride !== undefined;

  const dialog = useRef<HTMLElement>(null);

  useEffect(() => {
    const previous = document.activeElement;
    // Endpoint checkbox MUST stay the very first focusable input in this dialog.
    dialog.current?.querySelector<HTMLInputElement>('input')?.focus();
    return () => {
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);

  function handleApply() {
    onApply(draft);
    onApplyExtended?.({
      modes: draft,
      snapEnabled: draftSnapEnabled,
      otrackEnabled: draftOtrackEnabled,
      polarEnabled: draftPolarEnabled,
      polarAngle: draftPolarAngle,
      dynHudEnabled: draftDynHudEnabled,
      snapOverride: draftSnapOverride,
    });
    onClose();
  }

  return (
    <div className="cad-modal-backdrop">
      <section
        ref={dialog}
        className="cad-dialog acad-dialog acad-osnap-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Object snap settings"
        onKeyDown={event => {
          if (event.key === 'Escape') {
            event.preventDefault();
            onClose();
            return;
          }
          if (event.key !== 'Tab') return;
          const controls = [
            ...dialog.current!.querySelectorAll<HTMLElement>('input,button,select'),
          ]
            .filter(el => !('disabled' in el && (el as HTMLButtonElement).disabled))
            .sort((a, b) =>
              a === b ? 0 : a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
            );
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
          <CadIcon name="osnap" size={16} />
          <h2>Drafting Settings — Object Snap</h2>
        </div>
        <div className="acad-dialog-tabs-static" aria-hidden="true">
          <span className="is-active">Object Snap</span>
          <span>Polar Tracking</span>
          <span>Dynamic Input</span>
        </div>

        <p className="acad-dialog-sub">
          Bắt điểm hình học trong 8–10 px khi nhập tọa độ. Không tạo ràng buộc hình học.
        </p>

        {/* Keep Endpoint checkbox as the very first focusable control for focus-trap contract */}
        <fieldset className="acad-fieldset">
          <legend>Object Snap modes</legend>
          <div className="acad-osnap-layout">
            <div className="cad-snap-modes acad-osnap-grid">
              {pointSnapModes.map(mode => (
                <div key={mode} className="cad-snap-mode-row acad-osnap-row">
                  <CadIcon name={MODE_ICON[mode]} size={14} />
                  <label className="cad-snap-mode">
                    <input
                      type="checkbox"
                      checked={draft.includes(mode)}
                      onChange={event =>
                        setDraft(
                          event.target.checked
                            ? [...draft, mode]
                            : draft.filter(m => m !== mode),
                        )
                      }
                    />
                    <span>{mode[0].toUpperCase() + mode.slice(1)}</span>
                  </label>
                  <span className="cad-snap-badge" aria-hidden="true">
                    {MODE_CODE[mode]}
                  </span>
                </div>
              ))}
            </div>
            <div className="cad-snap-bulk-actions acad-osnap-side-btns">
              <button type="button" className="acad-btn-subtle" onClick={() => setDraft([...pointSnapModes])}>
                Select All
              </button>
              <button type="button" className="acad-btn-subtle" onClick={() => setDraft([])}>
                Clear All
              </button>
            </div>
          </div>
          {!draft.length && (
            <p className="acad-warn-note">Không có running snap mode được chọn.</p>
          )}
        </fieldset>

        {showExtended && (
          <fieldset className="cad-drafting-extended acad-fieldset">
            <legend>Tracking, Polar &amp; Dynamic Input</legend>
            <div className="acad-osnap-aids-grid">
              <label className="cad-snap-mode">
                <input
                  type="checkbox"
                  checked={draftSnapEnabled}
                  onChange={event => setDraftSnapEnabled(event.target.checked)}
                />
                Object Snap On (F3)
              </label>
              <label className="cad-snap-mode">
                <input
                  type="checkbox"
                  checked={draftOtrackEnabled}
                  onChange={event => setDraftOtrackEnabled(event.target.checked)}
                />
                Object Snap Tracking On (F11)
              </label>
              <label className="cad-snap-mode">
                <input
                  type="checkbox"
                  checked={draftPolarEnabled}
                  onChange={event => setDraftPolarEnabled(event.target.checked)}
                />
                Polar Tracking (F10)
              </label>
              <label className="cad-snap-mode">
                <input
                  type="checkbox"
                  checked={draftDynHudEnabled}
                  onChange={event => setDraftDynHudEnabled(event.target.checked)}
                />
                Dynamic Input (F12)
              </label>
            </div>
            <div className="acad-osnap-selects">
              <label className="cad-snap-mode">
                <span>Polar Angle</span>
                <select
                  aria-label="Polar increment angle"
                  value={draftPolarAngle}
                  onChange={event =>
                    setDraftPolarAngle(Number(event.target.value) as PolarIncrementDeg)
                  }
                >
                  {POLAR_INCREMENTS.map(deg => (
                    <option key={deg} value={deg}>
                      {deg}°
                    </option>
                  ))}
                </select>
              </label>
              <label className="cad-snap-mode">
                <span>One-Shot Next Point</span>
                <select
                  aria-label="One-Shot Next Point"
                  value={draftSnapOverride ?? ''}
                  onChange={event =>
                    setDraftSnapOverride((event.target.value || null) as PointSnapMode | null)
                  }
                >
                  <option value="">None</option>
                  {pointSnapModes.map(mode => (
                    <option key={mode} value={mode}>
                      {mode[0].toUpperCase() + mode.slice(1)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </fieldset>
        )}

        {/* Cancel followed by Apply MUST stay the final two focusable controls */}
        <div className="acad-dialog-footer">
          <button type="button" className="acad-btn-subtle" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="acad-btn-primary" onClick={handleApply}>
            Apply
          </button>
        </div>
      </section>
    </div>
  );
}
