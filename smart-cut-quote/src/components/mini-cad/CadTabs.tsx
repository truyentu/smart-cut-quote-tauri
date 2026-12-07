import { cadTabIsDirty, getCadTabs, getCadWorkspace } from './workspaceSession';
import { CadIcon } from './CadIcons';

export function CadTabs({ blocked, onNew, onSwitch, onClose }: {
  blocked: boolean; onNew(): void; onSwitch(id: string): void; onClose(id: string): void;
}) {
  const active = getCadWorkspace();
  return (
    <div className="cad-tabs acad-file-tabs" inert={blocked}>
      <div role="tablist" aria-label="Drawings" className="cad-tab-list">
        {getCadTabs().map(tab => {
          const isActive = tab.id === active.id;
          const label = tab.source?.path.split(/[\\/]/).pop() ?? `Drawing${tab.drawingNumber}`;
          return (
            <div className={`cad-tab-entry ${isActive ? 'is-active' : ''}`} key={tab.id}>
              <button
                type="button"
                role="tab"
                aria-selected={isActive}
                tabIndex={isActive ? 0 : -1}
                title={tab.source?.path}
                onClick={() => onSwitch(tab.id)}
                onKeyDown={event => {
                  const tabs = getCadTabs();
                  const index = tabs.findIndex(item => item.id === tab.id);
                  const next =
                    event.key === 'ArrowRight'
                      ? (index + 1) % tabs.length
                      : event.key === 'ArrowLeft'
                        ? (index + tabs.length - 1) % tabs.length
                        : event.key === 'Home'
                          ? 0
                          : event.key === 'End'
                            ? tabs.length - 1
                            : -1;
                  if (next >= 0) {
                    event.preventDefault();
                    onSwitch(tabs[next].id);
                    event.currentTarget
                      .closest('[role=tablist]')
                      ?.querySelectorAll<HTMLButtonElement>('[role=tab]')
                      [next]?.focus();
                  }
                }}
              >
                <CadIcon name="new" size={12} />
                <span className="acad-tab-title">
                  {label}
                  {cadTabIsDirty(tab.id) ? ' *' : ''}
                </span>
              </button>
              <button
                type="button"
                className="cad-tab-close"
                aria-label={`Close drawing ${tab.drawingNumber}`}
                title="Đóng bản vẽ"
                onClick={() => onClose(tab.id)}
              >
                ×
              </button>
            </div>
          );
        })}
      </div>
      <button
        type="button"
        className="acad-tab-add"
        aria-label="New drawing"
        onClick={onNew}
        title="Bản vẽ mới"
      >
        +
      </button>
      <span className="acad-tab-space-tag">MODEL SPACE · WORLD XY</span>
    </div>
  );
}
