/**
 * Client-side helper: convert a DWG File to a DXF File via the
 * /api/dwg-to-dxf backend endpoint.
 *
 * The web pipeline downstream (parsing, nesting) operates on DXF text
 * loaded from File/Blob, so converting File -> File keeps the rest of
 * the flow untouched.
 */

export interface DwgConvertApiResponse {
  success: boolean;
  dxf?: string;
  originalName?: string;
  inputBytes?: number;
  outputBytes?: number;
  elapsedMs?: number;
  adapter?: string;
  error?: string;
  code?: string;
}

/**
 * Send a .dwg File to the backend, receive DXF text, return a new File
 * with .dxf extension preserving the original base name.
 */
export async function convertDwgFileToDxfFile(dwgFile: File): Promise<File> {
  const form = new FormData();
  form.append('file', dwgFile, dwgFile.name);

  const res = await fetch('/api/dwg-to-dxf', {
    method: 'POST',
    body: form,
  });

  let json: DwgConvertApiResponse;
  try {
    json = (await res.json()) as DwgConvertApiResponse;
  } catch {
    throw new Error(`DWG conversion failed: HTTP ${res.status}`);
  }

  if (!res.ok || !json.success || !json.dxf) {
    throw new Error(json.error || `DWG conversion failed: HTTP ${res.status}`);
  }

  const baseName = dwgFile.name.replace(/\.dwg$/i, '');
  const dxfName = `${baseName}.dxf`;
  return new File([json.dxf], dxfName, {
    type: 'application/dxf',
    lastModified: Date.now(),
  });
}

/** Convert several DWG files in sequence (avoid hammering ODA Converter). */
export async function convertDwgFilesSequential(files: File[]): Promise<File[]> {
  const out: File[] = [];
  for (const f of files) {
    out.push(await convertDwgFileToDxfFile(f));
  }
  return out;
}
