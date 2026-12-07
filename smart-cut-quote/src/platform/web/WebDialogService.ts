import type { FileFilterSpec, IDialogService, IExtendedFileService } from '../types';

function buildAcceptString(filters?: FileFilterSpec[]): string {
  if (!filters || filters.length === 0) return '';
  const exts = filters.flatMap((f) => f.extensions.map((ext) => `.${ext.replace(/^\./, '')}`));
  return Array.from(new Set(exts)).join(',');
}

function triggerBrowserDownload(blob: Blob, fileName: string, openPreviewInBrowser = false): void {
  const url = URL.createObjectURL(blob);
  if (openPreviewInBrowser) {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export class WebDialogService implements IDialogService {
  constructor(private readonly files: IExtendedFileService) {}

  async openFiles(options: {
    multiple?: boolean;
    directory?: boolean;
    filters?: FileFilterSpec[];
  }): Promise<string[] | null> {
    if (typeof document === 'undefined') return null;
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.multiple = Boolean(options.multiple);
      const accept = buildAcceptString(options.filters);
      if (accept) input.accept = accept;
      input.style.display = 'none';
      input.setAttribute('data-testid', 'web-dialog-file-input');
      document.body.appendChild(input);

      let settled = false;
      const finish = (res: string[] | null) => {
        if (settled) return;
        settled = true;
        input.remove();
        resolve(res);
      };

      input.onchange = async () => {
        const list = input.files ? Array.from(input.files) : [];
        if (list.length === 0) {
          finish(null);
          return;
        }
        try {
          const paths: string[] = [];
          for (const f of list) {
            const bytes = new Uint8Array(await f.arrayBuffer());
            const vfsPath = await this.files.ingestBinaryFile(f.name, bytes);
            paths.push(vfsPath);
          }
          finish(paths);
        } catch {
          finish(null);
        }
      };

      input.oncancel = () => finish(null);
      input.click();
    });
  }

  async pickRawFile(options?: {
    filters?: FileFilterSpec[];
  }): Promise<{ name: string; bytes: Uint8Array } | null> {
    if (typeof document === 'undefined') return null;
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.multiple = false;
      const accept = buildAcceptString(options?.filters);
      if (accept) input.accept = accept;
      input.style.display = 'none';
      input.setAttribute('data-testid', 'web-dialog-file-input');
      document.body.appendChild(input);

      let settled = false;
      const finish = (res: { name: string; bytes: Uint8Array } | null) => {
        if (settled) return;
        settled = true;
        input.remove();
        resolve(res);
      };

      input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) {
          finish(null);
          return;
        }
        try {
          const bytes = new Uint8Array(await file.arrayBuffer());
          finish({ name: file.name, bytes });
        } catch {
          finish(null);
        }
      };

      input.oncancel = () => finish(null);
      input.click();
    });
  }

  async pickBrowserFiles(options?: {
    multiple?: boolean;
    filters?: FileFilterSpec[];
  }): Promise<File[] | null> {
    if (typeof document === 'undefined') return null;
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.multiple = Boolean(options?.multiple);
      const accept = buildAcceptString(options?.filters);
      if (accept) input.accept = accept;
      input.style.display = 'none';
      input.setAttribute('data-testid', 'web-dialog-file-input');
      document.body.appendChild(input);

      let settled = false;
      const finish = (res: File[] | null) => {
        if (settled) return;
        settled = true;
        input.remove();
        resolve(res);
      };

      input.onchange = () => {
        const list = input.files ? Array.from(input.files) : [];
        finish(list.length > 0 ? list : null);
      };

      input.oncancel = () => finish(null);
      input.click();
    });
  }

  async pickSaveTargetPath(options: {
    defaultPath: string;
  }): Promise<string | null> {
    const rawLeaf = options.defaultPath.split(/[/\\]/).pop() || 'drawing.dxf';
    const safeLeaf = rawLeaf.replace(/[^a-zA-Z0-9._-]/g, '_') || 'drawing.dxf';
    return `vfs://workspace/saved-${crypto.randomUUID()}/${safeLeaf}`;
  }

  async saveTextOutput(options: {
    defaultFileName: string;
    content: string;
    mimeType?: string;
  }): Promise<string | null> {
    const safeName = options.defaultFileName.split(/[/\\]/).pop() || 'export.dxf';
    const blob = new Blob([options.content], {
      type: options.mimeType ?? 'application/dxf;charset=utf-8',
    });
    triggerBrowserDownload(blob, safeName, false);
    return safeName;
  }

  async saveBinaryOutput(options: {
    defaultFileName: string;
    data: Uint8Array;
    mimeType: string;
    openPreviewInBrowser?: boolean;
  }): Promise<string | null> {
    const safeName = options.defaultFileName.split(/[/\\]/).pop() || 'export.bin';
    const copy = new Uint8Array(options.data);
    const blob = new Blob([copy], { type: options.mimeType });
    triggerBrowserDownload(blob, safeName, Boolean(options.openPreviewInBrowser));
    return safeName;
  }
}
