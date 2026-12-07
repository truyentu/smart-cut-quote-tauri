/**
 * Accessible Dark-Theme AutoCAD Select Color (256 ACI) & Linetype Manager Modal
 * Contract #35: F-FORGIVING-DXF-ACI-LTYPES (CAD-WORKFLOW-COMPLETION-B01)
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { CadIcon } from './CadIcons';
import {
  ACI_PALETTE,
  MECHANICAL_LINETYPES,
  MECHANICAL_LINETYPE_DEFS,
  aciToHex,
  hexToNearestAci,
  resolveMechanicalDashPattern,
} from './forgivingDxfCodec';

export interface AciColorLinetypeSelection {
  color: string;
  aciIndex: number | null;
  lineType: string;
}

export interface AciColorLinetypeModalProps {
  initialColor?: string;
  initialLineType?: string;
  allowByLayerByBlock?: boolean;
  onApply: (selection: AciColorLinetypeSelection) => void;
  onClose: () => void;
}

const QUICK_ACI_1_TO_9 = [
  { aci: 1, name: 'Red' },
  { aci: 2, name: 'Yellow' },
  { aci: 3, name: 'Green' },
  { aci: 4, name: 'Cyan' },
  { aci: 5, name: 'Blue' },
  { aci: 6, name: 'Magenta' },
  { aci: 7, name: 'White' },
  { aci: 8, name: 'Dark Gray' },
  { aci: 9, name: 'Light Gray' },
] as const;

const GRAYSCALE_250_TO_255 = [250, 251, 252, 253, 254, 255] as const;

/** Exact AutoCAD 2-band Index Color layout: upper 5 even rows (dark->vivid) & lower 5 odd rows (pastel->dark). */
const UPPER_BAND_INDICES: readonly number[] = (() => {
  const out: number[] = [];
  for (const offset of [8, 6, 4, 2, 0]) {
    for (let h = 0; h < 24; h++) out.push(10 + h * 10 + offset);
  }
  return out;
})();

const LOWER_BAND_INDICES: readonly number[] = (() => {
  const out: number[] = [];
  for (const offset of [1, 3, 5, 7, 9]) {
    for (let h = 0; h < 24; h++) out.push(10 + h * 10 + offset);
  }
  return out;
})();

function hexToRgbString(hex: string): string {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return 'ByLayer / ByBlock';
  const r = Number.parseInt(hex.slice(1, 3), 16);
  const g = Number.parseInt(hex.slice(3, 5), 16);
  const b = Number.parseInt(hex.slice(5, 7), 16);
  return `${r}, ${g}, ${b}`;
}

function normalizeInitialColor(raw: string | undefined): {
  color: string;
  aciIndex: number | null;
  hexText: string;
} {
  const val = (raw ?? 'ByLayer').trim();
  const lower = val.toLowerCase();
  if (lower === 'bylayer') return { color: 'ByLayer', aciIndex: 256, hexText: '#ffffff' };
  if (lower === 'byblock') return { color: 'ByBlock', aciIndex: 0, hexText: '#ffffff' };
  if (/^#[0-9a-f]{6}$/i.test(val)) {
    const lc = val.toLowerCase();
    const nearest = hexToNearestAci(lc);
    const exactMatch = ACI_PALETTE[nearest] === lc ? nearest : null;
    return { color: lc, aciIndex: exactMatch, hexText: lc };
  }
  return { color: '#ffffff', aciIndex: 7, hexText: '#ffffff' };
}

function normalizeInitialLineType(raw: string | undefined): string {
  if (!raw || !raw.trim()) return 'CONTINUOUS';
  const upper = raw.trim().toUpperCase();
  if (upper === 'BYLAYER') return 'ByLayer';
  if (upper === 'BYBLOCK') return 'ByBlock';
  if ((MECHANICAL_LINETYPES as readonly string[]).includes(upper)) return upper;
  return 'CONTINUOUS';
}

export function AciColorLinetypeModal({
  initialColor = 'ByLayer',
  initialLineType = 'CONTINUOUS',
  allowByLayerByBlock = true,
  onApply,
  onClose,
}: AciColorLinetypeModalProps) {
  const parsedInit = useMemo(() => normalizeInitialColor(initialColor), [initialColor]);
  const [selectedColor, setSelectedColor] = useState<string>(parsedInit.color);
  const [selectedAci, setSelectedAci] = useState<number | null>(parsedInit.aciIndex);
  const [trueColorHex, setTrueColorHex] = useState<string>(parsedInit.hexText);
  const [selectedLineType, setSelectedLineType] = useState<string>(() =>
    normalizeInitialLineType(initialLineType),
  );
  const [error, setError] = useState<string | null>(null);

  const dialogRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const previous = document.activeElement;
    dialogRef.current?.querySelector<HTMLElement>('button,input,select')?.focus();
    return () => {
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);

  function selectAciIndex(aci: number) {
    const hex = aciToHex(aci);
    setSelectedColor(hex);
    setSelectedAci(aci);
    setTrueColorHex(hex);
    setError(null);
  }

  function selectSpecialColor(special: 'ByLayer' | 'ByBlock') {
    setSelectedColor(special);
    setSelectedAci(special === 'ByLayer' ? 256 : 0);
    setError(null);
  }

  function handleTrueColorChange(nextHex: string) {
    setTrueColorHex(nextHex);
    const trimmed = nextHex.trim().toLowerCase();
    if (/^#[0-9a-f]{6}$/.test(trimmed)) {
      setSelectedColor(trimmed);
      const nearest = hexToNearestAci(trimmed);
      setSelectedAci(ACI_PALETTE[nearest] === trimmed ? nearest : null);
      setError(null);
    }
  }

  function handleApply() {
    if (
      selectedColor !== 'ByLayer' &&
      selectedColor !== 'ByBlock' &&
      !/^#[0-9a-f]{6}$/i.test(selectedColor)
    ) {
      setError('Mã màu TrueColor phải có định dạng #RRGGBB hợp lệ (VD: #ff7f00).');
      return;
    }
    if (
      selectedColor !== 'ByLayer' &&
      selectedColor !== 'ByBlock' &&
      trueColorHex.trim() &&
      !/^#[0-9a-f]{6}$/i.test(trueColorHex.trim())
    ) {
      setError('Mã màu TrueColor phải có định dạng #RRGGBB hợp lệ (VD: #ff7f00).');
      return;
    }
    onApply({
      color: selectedColor,
      aciIndex: selectedAci,
      lineType: selectedLineType,
    });
    onClose();
  }

  const oldSwatchColor =
    parsedInit.color === 'ByLayer' || parsedInit.color === 'ByBlock' ? '#a4e7c2' : parsedInit.color;
  const previewSwatchColor =
    selectedColor === 'ByLayer' || selectedColor === 'ByBlock' ? '#a4e7c2' : selectedColor;
  const nearestAciHint =
    selectedColor !== 'ByLayer' && selectedColor !== 'ByBlock'
      ? hexToNearestAci(selectedColor)
      : null;

  const linetypeChoices = useMemo(() => {
    const base: Array<{ value: string; label: string; desc: string; dash: number[] | undefined }> = [];
    if (allowByLayerByBlock) {
      base.push(
        { value: 'ByLayer', label: 'ByLayer', desc: 'Inherit from Layer', dash: [] },
        { value: 'ByBlock', label: 'ByBlock', desc: 'Inherit from Block', dash: [] },
      );
    }
    for (const lt of MECHANICAL_LINETYPES) {
      base.push({
        value: lt,
        label: lt,
        desc: MECHANICAL_LINETYPE_DEFS[lt].label,
        dash: resolveMechanicalDashPattern(lt, 1),
      });
    }
    return base;
  }, [allowByLayerByBlock]);

  return (
    <div className="cad-modal-backdrop">
      <section
        ref={dialogRef}
        className="cad-dialog cad-aci-color-modal acad-dialog acad-aci-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="ACI Color & Linetype Picker"
        onKeyDown={event => {
          if (event.key === 'Escape') {
            event.preventDefault();
            onClose();
            return;
          }
          if (event.key !== 'Tab' || !dialogRef.current) return;
          const controls = [
            ...dialogRef.current.querySelectorAll<HTMLElement>('button,input,select'),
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
          <CadIcon name="aciColor" size={16} />
          <h2>Select Color (ACI 1–255) &amp; Linetype Manager</h2>
        </div>

        {/* AutoCAD Index Color 2-Band Matrix (GUID-8046027B parity) */}
        <fieldset className="acad-fieldset">
          <legend>AutoCAD Color Index (ACI)</legend>
          <div className="acad-aci-bands" role="group" aria-label="ACI 10 to 249 palette grid">
            <div className="acad-aci-grid-24">
              {UPPER_BAND_INDICES.map(aci => {
                const hex = ACI_PALETTE[aci];
                const isSelected = selectedAci === aci;
                return (
                  <button
                    key={aci}
                    type="button"
                    className={`acad-aci-cell ${isSelected ? 'is-selected' : ''}`}
                    title={`ACI ${aci} (${hex})`}
                    aria-label={`ACI ${aci} (${hex})`}
                    aria-pressed={isSelected}
                    onClick={() => selectAciIndex(aci)}
                    style={{ background: hex }}
                  />
                );
              })}
            </div>
            <div className="acad-aci-grid-24">
              {LOWER_BAND_INDICES.map(aci => {
                const hex = ACI_PALETTE[aci];
                const isSelected = selectedAci === aci;
                return (
                  <button
                    key={aci}
                    type="button"
                    className={`acad-aci-cell ${isSelected ? 'is-selected' : ''}`}
                    title={`ACI ${aci} (${hex})`}
                    aria-label={`ACI ${aci} (${hex})`}
                    aria-pressed={isSelected}
                    onClick={() => selectAciIndex(aci)}
                    style={{ background: hex }}
                  />
                );
              })}
            </div>
          </div>

          <div className="acad-aci-readout-row" role="status" aria-live="polite">
            <span>
              Index color:{' '}
              <strong>
                {selectedAci !== null && selectedAci >= 1 && selectedAci <= 255
                  ? `ACI ${selectedAci}`
                  : selectedColor}
              </strong>
              {selectedAci === null && nearestAciHint !== null ? ` (nearest ACI ${nearestAciHint})` : ''}
            </span>
            <span>RGB: {hexToRgbString(selectedColor)}</span>
          </div>

          {/* Standard 1..9 + Grayscale 250..255 + ByLayer/ByBlock + AutoCAD Old/New Swatch */}
          <div className="acad-aci-lower-bar">
            <div className="acad-aci-quick-left">
              <div className="acad-aci-std-row">
                {QUICK_ACI_1_TO_9.map(({ aci, name }) => {
                  const hex = ACI_PALETTE[aci];
                  const isSelected = selectedAci === aci;
                  return (
                    <button
                      key={aci}
                      type="button"
                      className={`acad-aci-std-cell ${isSelected ? 'is-selected' : ''}`}
                      title={`ACI ${aci} ${name} (${hex})`}
                      aria-label={`ACI ${aci} ${name} (${hex})`}
                      aria-pressed={isSelected}
                      onClick={() => selectAciIndex(aci)}
                      style={{ background: hex }}
                    />
                  );
                })}
              </div>
              <div className="acad-aci-gray-row" role="group" aria-label="ACI 250 to 255 grayscale ramp">
                {GRAYSCALE_250_TO_255.map(aci => {
                  const hex = ACI_PALETTE[aci];
                  const isSelected = selectedAci === aci;
                  return (
                    <button
                      key={aci}
                      type="button"
                      className={`acad-aci-std-cell ${isSelected ? 'is-selected' : ''}`}
                      title={`ACI ${aci} (${hex})`}
                      aria-label={`ACI ${aci} (${hex})`}
                      aria-pressed={isSelected}
                      onClick={() => selectAciIndex(aci)}
                      style={{ background: hex }}
                    />
                  );
                })}
              </div>
            </div>

            <div className="acad-aci-mid-controls">
              {allowByLayerByBlock && (
                <div className="acad-aci-bylayer-row">
                  <button
                    type="button"
                    className="acad-btn-subtle"
                    aria-pressed={selectedColor === 'ByLayer'}
                    onClick={() => selectSpecialColor('ByLayer')}
                  >
                    ByLayer (256)
                  </button>
                  <button
                    type="button"
                    className="acad-btn-subtle"
                    aria-pressed={selectedColor === 'ByBlock'}
                    onClick={() => selectSpecialColor('ByBlock')}
                  >
                    ByBlock (0)
                  </button>
                </div>
              )}
              <label className="acad-aci-hex-label">
                <span>Color / TrueColor:</span>
                <input
                  type="text"
                  aria-label="TrueColor Hex"
                  value={trueColorHex}
                  onChange={event => handleTrueColorChange(event.target.value)}
                  placeholder="#ff7f00"
                />
              </label>
            </div>

            {/* AutoCAD Overlapping Old/New Swatch Box */}
            <div className="acad-aci-swatch-stack" aria-hidden="true" title="Old / New color preview">
              <span className="acad-aci-swatch-old" style={{ background: oldSwatchColor }} />
              <span className="acad-aci-swatch-new" style={{ background: previewSwatchColor }} />
            </div>
          </div>
        </fieldset>

        {/* AutoCAD Linetype Manager Table (GUID-3A4205D1 parity) */}
        <fieldset className="acad-fieldset">
          <legend>Linetype Manager (PLINEGEN = 1)</legend>
          <div className="acad-lt-table">
            <div className="acad-lt-thead">
              <span>Linetype</span>
              <span>Appearance</span>
              <span>Description</span>
            </div>
            {linetypeChoices.map(choice => {
              const isSelected = selectedLineType === choice.value;
              const dashStr =
                choice.dash && choice.dash.length > 0 ? choice.dash.join(' ') : undefined;
              return (
                <button
                  key={choice.value}
                  type="button"
                  className={`acad-lt-row ${isSelected ? 'is-selected' : ''}`}
                  aria-pressed={isSelected}
                  onClick={() => {
                    setSelectedLineType(choice.value);
                    setError(null);
                  }}
                >
                  <span className="acad-lt-name">{choice.label}</span>
                  <svg width="100%" height="12" viewBox="0 0 140 12" aria-hidden="true">
                    <line
                      x1="2"
                      y1="6"
                      x2="138"
                      y2="6"
                      stroke={previewSwatchColor}
                      strokeWidth="1.6"
                      strokeDasharray={dashStr}
                    />
                  </svg>
                  <span className="acad-lt-desc">
                    {choice.value === 'ByLayer' || choice.value === 'ByBlock'
                      ? choice.desc
                      : `${choice.label} (${choice.desc})`}
                  </span>
                </button>
              );
            })}
          </div>
        </fieldset>

        {error && (
          <p role="alert" className="acad-dialog-error">
            {error}
          </p>
        )}

        <div className="acad-dialog-footer">
          <button type="button" className="acad-btn-primary" onClick={handleApply}>
            Apply Style
          </button>
          <button type="button" className="acad-btn-subtle" onClick={onClose}>
            Đóng
          </button>
        </div>
      </section>
    </div>
  );
}
