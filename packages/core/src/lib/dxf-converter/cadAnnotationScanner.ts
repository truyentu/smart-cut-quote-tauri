/**
 * Extended ASCII DXF Annotation Scanner
 *
 * `dxf-parser` parses standard entities (`LINE`, `CIRCLE`, `ARC`, `LWPOLYLINE`, `POLYLINE`,
 * `SPLINE`, `ELLIPSE`, `INSERT`, `TEXT`, `MTEXT`, `DIMENSION`), but omits modern AutoCAD
 * annotation entities that Vietnamese fabrication shops frequently use:
 *   - `MULTILEADER` / `MLEADER` (callout arrows with text)
 *   - `LEADER` (arrow polyline pointing to a part, paired with nearby TEXT/MTEXT)
 *   - `ATTRIB` (block attribute instances attached after `INSERT`)
 *   - `ACAD_TABLE` (structured BOM tables)
 *   - `TABLES -> STYLE` font definitions (for TCVN3 `.Vn*` and `VNI-*` detection)
 *
 * This lightweight single-pass O(N) ASCII group-code scanner extracts those records
 * directly from raw DXF text without external dependencies or regex backtracking.
 */

import type { CadBomTable, CadLeaderCallout, DxfTextEntity, Point2D } from './types';

export interface ExtendedCadAnnotations {
  leaderCallouts: CadLeaderCallout[];
  attribTexts: DxfTextEntity[];
  bomTables: CadBomTable[];
  /** Map of UPPERCASE style name -> font filename (e.g. "STANDARD" -> ".VnArial.ttf") */
  styleFontMap: Record<string, string>;
}

interface GroupPair {
  code: number;
  value: string;
}

function scanGroupPairs(dxfContent: string): GroupPair[] {
  const lines = dxfContent.split(/\r?\n/);
  const pairs: GroupPair[] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = parseInt(lines[i].trim(), 10);
    if (!Number.isFinite(code)) continue;
    pairs.push({ code, value: lines[i + 1] ?? '' });
  }
  return pairs;
}

function parseNum(raw: string | undefined, fallback = 0): number {
  if (!raw) return fallback;
  const n = Number(raw.trim());
  return Number.isFinite(n) ? n : fallback;
}

function parseBomRowsFromTableCells(
  cells: string[],
  rowCount: number,
  columnCount: number,
): CadBomTable['parsedRows'] {
  if (rowCount < 2 || columnCount < 2 || cells.length === 0) return undefined;
  const rows: string[][] = [];
  for (let r = 0; r < rowCount; r++) {
    const row: string[] = [];
    for (let c = 0; c < columnCount; c++) {
      row.push((cells[r * columnCount + c] || '').trim());
    }
    rows.push(row);
  }

  let headerRowIdx = -1;
  let partCol = -1;
  let matCol = -1;
  let thkCol = -1;
  let qtyCol = -1;

  for (let r = 0; r < Math.min(rows.length, 3); r++) {
    const normalized = rows[r].map((cell) =>
      cell
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/gi, 'd')
        .toLowerCase(),
    );
    let pC = -1;
    let mC = -1;
    let tC = -1;
    let qC = -1;
    normalized.forEach((cell, cIdx) => {
      if (pC < 0 && /\b(ma|ky hieu|ten|part|item|chi tiet|code|name)\b/.test(cell)) pC = cIdx;
      if (mC < 0 && /\b(vat lieu|material|mat|vl)\b/.test(cell)) mC = cIdx;
      if (tC < 0 && /\b(do day|day|thick|thk|t\b)/.test(cell)) tC = cIdx;
      if (qC < 0 && /\b(sl|s\/l|so luong|qty|quantity|pcs)\b/.test(cell)) qC = cIdx;
    });
    if ((pC >= 0 || mC >= 0 || tC >= 0) && qC >= 0) {
      headerRowIdx = r;
      partCol = pC;
      matCol = mC;
      thkCol = tC;
      qtyCol = qC;
      break;
    }
  }

  if (headerRowIdx < 0) return undefined;

  const parsedRows: NonNullable<CadBomTable['parsedRows']> = [];
  for (let r = headerRowIdx + 1; r < rows.length; r++) {
    const row = rows[r];
    const joined = row.filter(Boolean).join(' | ');
    if (!joined) continue;
    parsedRows.push({
      partCode: partCol >= 0 ? row[partCol] || undefined : undefined,
      materialRaw: matCol >= 0 ? row[matCol] || undefined : undefined,
      thicknessRaw: thkCol >= 0 ? row[thkCol] || undefined : undefined,
      quantityRaw: qtyCol >= 0 ? row[qtyCol] || undefined : undefined,
      rawRowText: joined,
    });
  }

  return parsedRows.length > 0 ? parsedRows : undefined;
}

/**
 * Scan raw ASCII DXF content for extended CAD annotations not exposed by `dxf-parser`.
 */
export function scanExtendedCadAnnotations(dxfContent: string): ExtendedCadAnnotations {
  const result: ExtendedCadAnnotations = {
    leaderCallouts: [],
    attribTexts: [],
    bomTables: [],
    styleFontMap: {},
  };

  if (!dxfContent || dxfContent.length < 16) return result;
  const pairs = scanGroupPairs(dxfContent);
  if (pairs.length === 0) return result;

  let section = '';
  let inStyleTable = false;

  for (let i = 0; i < pairs.length; i++) {
    const { code, value } = pairs[i];
    const valTrim = value.trim();

    if (code === 0 && valTrim === 'SECTION') {
      if (i + 1 < pairs.length && pairs[i + 1].code === 2) {
        section = pairs[i + 1].value.trim().toUpperCase();
        i++;
      }
      continue;
    }
    if (code === 0 && valTrim === 'ENDSEC') {
      section = '';
      inStyleTable = false;
      continue;
    }

    // 1. TABLES -> STYLE font mapping (for TCVN3 / VNI detection)
    if (section === 'TABLES') {
      if (code === 0 && valTrim === 'TABLE') {
        if (i + 1 < pairs.length && pairs[i + 1].code === 2) {
          inStyleTable = pairs[i + 1].value.trim().toUpperCase() === 'STYLE';
          i++;
        }
        continue;
      }
      if (code === 0 && valTrim === 'ENDTAB') {
        inStyleTable = false;
        continue;
      }
      if (inStyleTable && code === 0 && valTrim === 'STYLE') {
        let styleName = '';
        let primaryFont = '';
        let bigFont = '';
        let j = i + 1;
        while (j < pairs.length && pairs[j].code !== 0) {
          const pc = pairs[j].code;
          const pv = pairs[j].value.trim();
          if (pc === 2) styleName = pv;
          else if (pc === 3) primaryFont = pv;
          else if (pc === 4 && pv) bigFont = pv;
          j++;
        }
        if (styleName && (primaryFont || bigFont)) {
          result.styleFontMap[styleName.toUpperCase()] = primaryFont || bigFont;
        }
        i = j - 1;
        continue;
      }
      continue;
    }

    // 2. ENTITIES section: MLEADER/MULTILEADER, LEADER, ATTRIB, ACAD_TABLE
    if (section !== 'ENTITIES' || code !== 0) continue;

    const entityType = valTrim.toUpperCase();

    if (entityType === 'ATTRIB') {
      let handle = '';
      let layer = '0';
      let tag = '';
      let textVal = '';
      let x = 0;
      let y = 0;
      let height = 2.5;
      let rotation = 0;
      let style = 'Standard';
      let flags = 0;
      let inPaperSpace = false;

      let j = i + 1;
      while (j < pairs.length && pairs[j].code !== 0) {
        const pc = pairs[j].code;
        const pv = pairs[j].value;
        if (pc === 5) handle = pv.trim();
        else if (pc === 8) layer = pv.trim() || '0';
        else if (pc === 67) inPaperSpace = parseNum(pv) === 1;
        else if (pc === 2) tag = pv.trim();
        else if (pc === 1) textVal = pv;
        else if (pc === 10) x = parseNum(pv);
        else if (pc === 20) y = parseNum(pv);
        else if (pc === 40) height = parseNum(pv, 2.5);
        else if (pc === 50) rotation = parseNum(pv);
        else if (pc === 7) style = pv.trim() || 'Standard';
        else if (pc === 70) flags = Math.round(parseNum(pv));
        j++;
      }

      const invisible = (flags & 1) !== 0;
      const trimmedVal = textVal.trim();
      if (!invisible && trimmedVal.length > 0) {
        const tagUpper = tag.toUpperCase();
        const isPureInt = /^\d+$/.test(trimmedVal);
        const isPureNum = /^\d+(?:[.,]\d+)?$/.test(trimmedVal);
        let formatted = trimmedVal;
        if (isPureInt && ['SL', 'S/L', 'QTY', 'QUANTITY', 'SOLUONG', 'SO_LUONG', 'PCS'].includes(tagUpper)) {
          formatted = `QTY: ${trimmedVal}`;
        } else if (isPureNum && ['T', 'THK', 'THICKNESS', 'DODAY', 'DO_DAY', 'DAY'].includes(tagUpper)) {
          formatted = `t=${trimmedVal}mm`;
        }
        result.attribTexts.push({
          id: handle ? `handle-${handle}` : `attrib-${result.attribTexts.length}`,
          type: 'ATTRIB',
          content: formatted,
          rawContent: formatted,
          position: { x, y },
          height: height > 0 ? height : 2.5,
          rotation,
          layer,
          hAlign: 'left',
          vAlign: 'baseline',
          style,
          inPaperSpace,
          attribTag: tag || undefined,
        });
      }
      i = j - 1;
      continue;
    }

    if (entityType === 'MULTILEADER' || entityType === 'MLEADER') {
      let handle = '';
      let layer = '0';
      let inPaperSpace = false;
      let inLeaderLine = false;
      let textContent = '';
      let textHeight = 2.5;
      let textX: number | null = null;
      let textY: number | null = null;
      let style = '';
      const leaderVertices: Point2D[] = [];
      let pendingX: number | null = null;

      let j = i + 1;
      while (j < pairs.length && pairs[j].code !== 0) {
        const pc = pairs[j].code;
        const pv = pairs[j].value;
        const pvTrim = pv.trim();

        if (pc === 5 && !handle) handle = pvTrim;
        else if (pc === 8 && layer === '0') layer = pvTrim || '0';
        else if (pc === 67) inPaperSpace = parseNum(pv) === 1;
        else if (pc === 304 && pvTrim === 'LEADER_LINE{') {
          inLeaderLine = true;
          pendingX = null;
        } else if (pc === 305 && inLeaderLine) {
          inLeaderLine = false;
          pendingX = null;
        } else if (inLeaderLine && pc === 10) {
          pendingX = parseNum(pv);
        } else if (inLeaderLine && pc === 20 && pendingX !== null) {
          leaderVertices.push({ x: pendingX, y: parseNum(pv) });
          pendingX = null;
        } else if (!inLeaderLine && pc === 304) {
          // Real MLeader text payload (group code 304 outside LEADER_LINE block)
          if (pvTrim !== 'CONTEXT_DATA{' && pvTrim !== 'LEADER{' && pvTrim !== '}') {
            textContent += pv;
          }
        } else if (!inLeaderLine && pc === 12) {
          textX = parseNum(pv);
        } else if (!inLeaderLine && pc === 22) {
          textY = parseNum(pv);
        } else if (!inLeaderLine && pc === 10 && leaderVertices.length === 0) {
          pendingX = parseNum(pv);
        } else if (!inLeaderLine && pc === 20 && pendingX !== null && leaderVertices.length === 0) {
          leaderVertices.push({ x: pendingX, y: parseNum(pv) });
          pendingX = null;
        } else if (pc === 41 && !inLeaderLine) {
          const h = parseNum(pv);
          if (h > 0 && h < 500) textHeight = h;
        } else if (pc === 7) {
          style = pvTrim;
        }
        j++;
      }

      if (leaderVertices.length > 0 || textContent.trim().length > 0) {
        const arrowTip = leaderVertices[0] || { x: textX ?? 0, y: textY ?? 0 };
        const tailPoint =
          textX !== null && textY !== null
            ? { x: textX, y: textY }
            : leaderVertices[leaderVertices.length - 1] || arrowTip;
        const vertices =
          leaderVertices.length >= 2
            ? leaderVertices
            : [arrowTip, tailPoint];
        result.leaderCallouts.push({
          id: handle ? `handle-${handle}` : `mleader-${result.leaderCallouts.length}`,
          type: 'MLEADER',
          arrowTip,
          tailPoint,
          vertices,
          rawText: textContent.trim() || undefined,
          content: textContent.trim() || undefined,
          layer,
          height: textHeight,
          style: style || undefined,
          inPaperSpace,
        });
      }
      i = j - 1;
      continue;
    }

    if (entityType === 'LEADER') {
      let handle = '';
      let layer = '0';
      let inPaperSpace = false;
      const verts: Point2D[] = [];
      let pendingX: number | null = null;

      let j = i + 1;
      while (j < pairs.length && pairs[j].code !== 0) {
        const pc = pairs[j].code;
        const pv = pairs[j].value;
        if (pc === 5 && !handle) handle = pv.trim();
        else if (pc === 8) layer = pv.trim() || '0';
        else if (pc === 67) inPaperSpace = parseNum(pv) === 1;
        else if (pc === 10) pendingX = parseNum(pv);
        else if (pc === 20 && pendingX !== null) {
          verts.push({ x: pendingX, y: parseNum(pv) });
          pendingX = null;
        }
        j++;
      }

      if (verts.length >= 2) {
        result.leaderCallouts.push({
          id: handle ? `handle-${handle}` : `leader-${result.leaderCallouts.length}`,
          type: 'LEADER',
          arrowTip: verts[0],
          tailPoint: verts[verts.length - 1],
          vertices: verts,
          layer,
          inPaperSpace,
        });
      }
      i = j - 1;
      continue;
    }

    if (entityType === 'ACAD_TABLE') {
      let handle = '';
      let layer = '0';
      let inPaperSpace = false;
      let posX = 0;
      let posY = 0;
      let rowCount = 0;
      let columnCount = 0;
      const cells: string[] = [];

      let j = i + 1;
      while (j < pairs.length && pairs[j].code !== 0) {
        const pc = pairs[j].code;
        const pv = pairs[j].value;
        if (pc === 5 && !handle) handle = pv.trim();
        else if (pc === 8 && layer === '0') layer = pv.trim() || '0';
        else if (pc === 67) inPaperSpace = parseNum(pv) === 1;
        else if (pc === 10 && posX === 0) posX = parseNum(pv);
        else if (pc === 20 && posY === 0) posY = parseNum(pv);
        else if (pc === 91 && rowCount === 0) rowCount = Math.max(0, Math.round(parseNum(pv)));
        else if (pc === 92 && columnCount === 0) columnCount = Math.max(0, Math.round(parseNum(pv)));
        else if (pc === 1 || pc === 302) {
          cells.push(pv.trim());
        }
        j++;
      }

      if (cells.length > 0) {
        result.bomTables.push({
          id: handle ? `handle-${handle}` : `table-${result.bomTables.length}`,
          layer,
          position: { x: posX, y: posY },
          rowCount: rowCount || 1,
          columnCount: columnCount || cells.length,
          cells,
          parsedRows: parseBomRowsFromTableCells(cells, rowCount, columnCount),
          inPaperSpace,
        });
      }
      i = j - 1;
    }
  }

  return result;
}
