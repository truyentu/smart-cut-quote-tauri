import { useEffect, useRef } from 'react';
import type { useCadFiles } from './useCadFiles';
import { CadIcon } from './CadIcons';

export function CadFileDialogs({ files }: { files: ReturnType<typeof useCadFiles> }) {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    panel.current?.querySelector<HTMLButtonElement>('button')?.focus();
  }, [files.pending]);
  if (!files.pending) return null;
  const { inventory, issues, path, document, forgiving } = files.pending;
  const canForgiving = !document && !!forgiving && forgiving.ok && !forgiving.framingError;
  const unsupportedEntries = Object.entries(forgiving?.dxfMeta?.unsupportedCounts ?? {});
  const displayVersion = inventory.version || forgiving?.inventory.version || 'Chưa xác định version';
  const displayUnits = inventory.units ?? forgiving?.inventory.units ?? null;
  const displayUnitLabel =
    displayUnits === 4
      ? 'mm'
      : displayUnits === 1
        ? 'inch'
        : displayUnits === 0 || displayUnits === null
          ? 'Unitless / chưa khai báo'
          : `Đơn vị #${displayUnits}`;
  const displayCounts =
    Object.keys(inventory.counts).length > 0
      ? inventory.counts
      : (forgiving?.inventory.counts ?? {});
  const totalEntities = Object.values(displayCounts).reduce((a, b) => a + b, 0);

  return (
    <div className="cad-modal-backdrop">
      <section
        ref={panel}
        className="cad-dialog acad-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="DXF inventory"
        onKeyDown={event => {
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            files.dismiss();
          }
          if (event.key === 'Tab') {
            const buttons = [...panel.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
            const index = buttons.indexOf(window.document.activeElement as HTMLButtonElement);
            event.preventDefault();
            buttons[(index + (event.shiftKey ? buttons.length - 1 : 1)) % buttons.length]?.focus();
          }
        }}
      >
        <header className="acad-dialog-titlebar">
          <CadIcon name="open" size={15} />
          <h2>DXF inventory</h2>
        </header>
        <p className="cad-file-path">{path}</p>
        <p className="acad-dialog-lead">
          {displayVersion} · {displayUnitLabel} · {totalEntities} entities
        </p>
        <fieldset className="acad-groupbox">
          <legend>Entity Breakdown</legend>
          <ul className="acad-options-summary">
            {Object.entries(displayCounts).map(([type, count]) => (
              <li key={type}>
                {type}: {count}
              </li>
            ))}
          </ul>
        </fieldset>
        {!canForgiving && issues.length > 0 ? (
          <p role="alert" className="acad-dialog-error">Không mở file: {issues.join('; ')}</p>
        ) : document ? (
          <p className="acad-dialog-lead">
            {document.layers ? `${document.layers.layers.size} layers · style có kiểm tra` : 'Layer 0'} · WCS XY ·
            Line/Circle/Arc/straight Polyline. Giữ file nguồn; Export tạo bản copy mới.
          </p>
        ) : null}
        {canForgiving && forgiving && (
          <p className="cad-forgiving-summary acad-dialog-notice">
            Chế độ tương thích (Forgiving DXF · {forgiving.inventory.version}): nạp được {forgiving.entities.length}{' '}
            đối tượng 2D, {forgiving.layerDoc?.layers.size ?? 1} layer
            {forgiving.auxDoc?.blocks.size ? `, ${forgiving.auxDoc.blocks.size} block` : ''}
            {unsupportedEntries.length > 0
              ? ` · bảo toàn passthrough: ${unsupportedEntries.map(([k, v]) => `${k}×${v}`).join(', ')}`
              : ''}
            {issues.length > 0 ? ` (${issues[0]})` : ''}.
          </p>
        )}
        {(document || canForgiving) && files.dirty && (
          <p className="acad-warn-note">Bản vẽ hiện tại có thay đổi và được giữ nguyên trong tab riêng.</p>
        )}
        <footer className="acad-dialog-footer">
          <button className="acad-btn-subtle" disabled={files.busy} onClick={files.dismiss}>
            Giữ bản vẽ hiện tại
          </button>
          {document && (
            <button className="acad-btn-primary" disabled={files.busy} onClick={files.confirm}>
              {files.busy ? 'Đang kiểm tra nguồn…' : 'Mở bản vẽ'}
            </button>
          )}
          {canForgiving && (
            <button className="acad-btn-primary" disabled={files.busy} onClick={files.confirmForgiving}>
              {files.busy ? 'Đang nạp DXF…' : 'Mở chế độ tương thích (Forgiving DXF)'}
            </button>
          )}
        </footer>
      </section>
    </div>
  );
}
