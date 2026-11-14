/**
 * API Route: Convert DWG file to DXF text.
 * POST /api/dwg-to-dxf
 *
 * Body: multipart/form-data with field "file" = .dwg file.
 * Response: { success, dxf, originalName, inputBytes, outputBytes, elapsedMs }
 *
 * Uses @smart-cut/core convertDwgBuffer which spawns ODAFileConverter on the
 * server (localhost backend). Windows-only at present.
 */

import { NextRequest, NextResponse } from 'next/server';
import { convertDwgBuffer, DwgConvertError } from '@smart-cut/core';

// Force Node.js runtime — we need child_process and fs.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BYTES = 100 * 1024 * 1024; // 100 MB hard cap.

export async function POST(request: NextRequest) {
  try {
    const form = await request.formData();
    const file = form.get('file');

    if (!file || !(file instanceof File)) {
      return NextResponse.json(
        { success: false, error: 'Missing "file" field in form-data' },
        { status: 400 },
      );
    }

    if (!/\.dwg$/i.test(file.name)) {
      return NextResponse.json(
        { success: false, error: `Expected .dwg, got "${file.name}"` },
        { status: 400 },
      );
    }

    if (file.size > MAX_BYTES) {
      return NextResponse.json(
        { success: false, error: `File too large (${file.size} bytes; max ${MAX_BYTES})` },
        { status: 413 },
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = new Uint8Array(arrayBuffer);

    const result = await convertDwgBuffer(buffer, { targetVersion: 'ACAD2018', audit: true });

    return NextResponse.json({
      success: true,
      dxf: result.dxf,
      originalName: file.name,
      inputBytes: result.inputBytes,
      outputBytes: result.outputBytes,
      elapsedMs: result.elapsedMs,
      adapter: result.adapter,
    });
  } catch (e) {
    const err = e as Error & { code?: string };
    const code = err instanceof DwgConvertError ? err.code : 'UNKNOWN';
    const status = code === 'BINARY_NOT_FOUND' ? 503 : code === 'INVALID_INPUT' ? 400 : 500;
    console.error('[dwg-to-dxf] failed:', err);
    return NextResponse.json(
      { success: false, error: err.message, code },
      { status },
    );
  }
}
