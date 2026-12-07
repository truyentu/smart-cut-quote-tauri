import { useEffect, useRef } from 'react';
import { getCadTabs } from './workspaceSession';
import { CadIcon } from './CadIcons';
import { useWebGuestMode } from '../../services/webGuestMode';

export function CadCloseDialog({
  id,
  busy,
  error,
  onCancel,
  onDiscard,
  onSave,
  onExport,
}: {
  id: string;
  busy: boolean;
  error: string;
  onCancel(): void;
  onDiscard(): void;
  onSave(): void;
  onExport(): void;
}) {
  const panel = useRef<HTMLElement>(null);
  const guestRestricted = useWebGuestMode() !== 'none';
  useEffect(() => {
    panel.current?.querySelector<HTMLButtonElement>('button')?.focus();
  }, []);
  const tab = getCadTabs().find((item) => item.id === id);
  if (!tab) return null;
  return (
    <div className="cad-modal-backdrop">
      <section
        className="cad-dialog acad-dialog"
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label="Đóng bản vẽ có thay đổi"
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            if (!busy) onCancel();
          }
          if (event.key === 'Tab') {
            const buttons = [
              ...panel.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'),
            ];
            const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
            event.preventDefault();
            buttons[(index + (event.shiftKey ? buttons.length - 1 : 1)) % buttons.length]?.focus();
          }
        }}
      >
        <header className="acad-dialog-titlebar">
          <CadIcon name="save" size={15} />
          <h2>Đóng bản vẽ có thay đổi?</h2>
        </header>
        <p className="cad-file-path">{tab.source?.path ?? `Drawing${tab.drawingNumber}`}</p>
        <p className="acad-dialog-lead">
          Save ghi revision hiện tại sau khi stage, đọc lại và xác minh. Export copy &amp; close tạo bản copy mới; file nguồn được giữ nguyên.
        </p>
        <p className="acad-dialog-lead">
          Bản copy gồm geometry/layer/style được hỗ trợ. Future defaults, view mask và lịch sử chỉ ở session.
        </p>
        {error && (
          <p role="alert" className="cad-bridge-error acad-dialog-error">
            {error}
          </p>
        )}
        <footer className="acad-dialog-footer">
          <button className="acad-btn-subtle" disabled={busy} onClick={onCancel}>
            Cancel
          </button>
          <button className="acad-btn-primary" disabled={busy} onClick={onSave}>
            {busy ? 'Đang lưu và kiểm tra…' : guestRestricted ? '🔒 Save (Đăng ký)' : 'Save'}
          </button>
          <button className="acad-btn-subtle" disabled={busy} onClick={onExport}>
            {busy
              ? 'Đang xuất và kiểm tra…'
              : guestRestricted
                ? '🔒 Export copy & close (Đăng ký)'
                : 'Export copy & close'}
          </button>
          <button className="acad-btn-subtle" disabled={busy} onClick={onDiscard}>
            Discard
          </button>
        </footer>
      </section>
    </div>
  );
}
