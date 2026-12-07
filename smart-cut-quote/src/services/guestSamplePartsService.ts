/**
 * Built-in 3 realistic Vietnamese laser/CNC sheet metal DXF sample parts
 * for 1-click Guest / Web SaaS trial testing without requiring local DXF files.
 */

import { getAppPlatform } from '../platform';
import {
  getAllClients,
  getAllMachines,
  getAllMaterials,
  type MaterialStock,
} from './database';
import {
  processAndSplitDxfFiles,
  type DxfAnalysisResult,
} from './dxfPartSplitterService';
import { useQuoteStore } from '../stores/quoteStore';
import { buildDxfMaterialFieldsFromStock } from '../utils/materialSelectionMode';
import type { DxfFile } from '../types/quote';

interface Point2 {
  x: number;
  y: number;
}

interface CircleSpec {
  cx: number;
  cy: number;
  r: number;
}

function buildAc1015Dxf(opts: {
  closedPolygons?: Point2[][];
  circles?: CircleSpec[];
}): string {
  const lines: string[] = [
    '0', 'SECTION',
    '2', 'HEADER',
    '9', '$ACADVER',
    '1', 'AC1015',
    '9', '$INSUNITS',
    '70', '4',
    '0', 'ENDSEC',
    '0', 'SECTION',
    '2', 'TABLES',
    '0', 'TABLE',
    '2', 'LTYPE',
    '70', '1',
    '0', 'LTYPE',
    '5', '10',
    '100', 'AcDbSymbolTableRecord',
    '100', 'AcDbLinetypeTableRecord',
    '2', 'CONTINUOUS',
    '70', '0',
    '3', 'Solid line',
    '72', '65',
    '73', '0',
    '40', '0',
    '0', 'ENDTAB',
    '0', 'TABLE',
    '2', 'LAYER',
    '70', '1',
    '0', 'LAYER',
    '5', '11',
    '100', 'AcDbSymbolTableRecord',
    '100', 'AcDbLayerTableRecord',
    '2', '0',
    '70', '0',
    '62', '7',
    '6', 'CONTINUOUS',
    '0', 'ENDTAB',
    '0', 'ENDSEC',
    '0', 'SECTION',
    '2', 'BLOCKS',
    '0', 'ENDSEC',
    '0', 'SECTION',
    '2', 'ENTITIES',
  ];

  let handleCounter = 0x20;
  const nextHandle = () => (handleCounter++).toString(16).toUpperCase();

  for (const poly of opts.closedPolygons ?? []) {
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      lines.push(
        '0', 'LINE',
        '5', nextHandle(),
        '100', 'AcDbEntity',
        '8', '0',
        '100', 'AcDbLine',
        '10', String(a.x),
        '20', String(a.y),
        '30', '0',
        '11', String(b.x),
        '21', String(b.y),
        '31', '0',
      );
    }
  }

  for (const c of opts.circles ?? []) {
    lines.push(
      '0', 'CIRCLE',
      '5', nextHandle(),
      '100', 'AcDbEntity',
      '8', '0',
      '100', 'AcDbCircle',
      '10', String(c.cx),
      '20', String(c.cy),
      '30', '0',
      '40', String(c.r),
    );
  }

  lines.push('0', 'ENDSEC', '0', 'EOF', '');
  return lines.join('\n');
}

export interface GuestSamplePartSpec {
  fileName: string;
  quantity: number;
  dxfContent: string;
}

export const GUEST_SAMPLE_PARTS: readonly GuestSamplePartSpec[] = [
  {
    fileName: 'Ban_ma_4_lo_180x120.dxf',
    quantity: 4,
    dxfContent: buildAc1015Dxf({
      closedPolygons: [
        [
          { x: 0, y: 0 },
          { x: 180, y: 0 },
          { x: 180, y: 120 },
          { x: 0, y: 120 },
        ],
      ],
      circles: [
        { cx: 20, cy: 20, r: 7 },
        { cx: 160, cy: 20, r: 7 },
        { cx: 160, cy: 100, r: 7 },
        { cx: 20, cy: 100, r: 7 },
      ],
    }),
  },
  {
    fileName: 'Mat_bich_tron_D150.dxf',
    quantity: 3,
    dxfContent: buildAc1015Dxf({
      circles: [
        { cx: 75, cy: 75, r: 75 },
        { cx: 75, cy: 75, r: 30 },
        { cx: 130, cy: 75, r: 6 },
        { cx: 20, cy: 75, r: 6 },
        { cx: 75, cy: 130, r: 6 },
        { cx: 75, cy: 20, r: 6 },
      ],
    }),
  },
  {
    fileName: 'Ke_goc_chu_L_200x140.dxf',
    quantity: 5,
    dxfContent: buildAc1015Dxf({
      closedPolygons: [
        [
          { x: 0, y: 0 },
          { x: 200, y: 0 },
          { x: 200, y: 60 },
          { x: 60, y: 60 },
          { x: 60, y: 140 },
          { x: 0, y: 140 },
        ],
      ],
      circles: [
        { cx: 30, cy: 110, r: 5 },
        { cx: 165, cy: 30, r: 5 },
      ],
    }),
  },
];

function pickDefaultSampleMaterial(materials: MaterialStock[]): MaterialStock | null {
  if (!materials.length) return null;
  return (
    materials.find(
      (m) => m.name.toLowerCase().includes('mild steel') && Math.abs(m.thickness - 2.0) < 0.05,
    ) ??
    materials.find(
      (m) => m.name.toLowerCase().includes('stainless') && Math.abs(m.thickness - 2.0) < 0.05,
    ) ??
    materials[0]
  );
}

export async function loadThreeSamplePartsIntoQuote(): Promise<{
  files: DxfFile[];
  analysisResults: Map<string, DxfAnalysisResult>;
}> {
  const platform = getAppPlatform();
  const vfsPaths: string[] = [];
  const qtyByFileName = new Map<string, number>();

  for (const spec of GUEST_SAMPLE_PARTS) {
    const vfsPath = await platform.files.ingestTextFile(spec.fileName, spec.dxfContent);
    vfsPaths.push(vfsPath);
    qtyByFileName.set(spec.fileName.toLowerCase(), spec.quantity);
  }

  const { files: parsedFiles, analysisResults } = await processAndSplitDxfFiles(vfsPaths);

  const [materials, machines, clients] = await Promise.all([
    getAllMaterials().catch(() => []),
    getAllMachines().catch(() => []),
    getAllClients().catch(() => []),
  ]);

  const defaultMat = pickDefaultSampleMaterial(materials);
  const defaultMachineId = machines[0]?.id ?? 'default_laser';

  const enrichedFiles: DxfFile[] = parsedFiles.map((file) => {
    const qty = qtyByFileName.get(file.name.toLowerCase()) ?? file.quantity ?? 2;
    const matPatch = defaultMat ? buildDxfMaterialFieldsFromStock(defaultMat) : {};
    return {
      ...file,
      ...matPatch,
      quantity: qty,
      machine: file.machine || defaultMachineId,
      selected: true,
    };
  });

  const store = useQuoteStore.getState();
  if (!store.client) {
    const defaultClient =
      clients.find((c) => c.id === 'cash_sales') ??
      clients[0] ??
      null;
    if (defaultClient) {
      store.setClient({
        id: defaultClient.id,
        name: defaultClient.company_name,
        company: defaultClient.company_name,
        email: defaultClient.email || '',
        phone: defaultClient.phone || '',
      });
    } else {
      store.setClient({
        id: 'cash_sales',
        name: 'CASH SALES',
        company: 'CASH SALES',
      });
    }
  }

  const sampleNames = new Set(GUEST_SAMPLE_PARTS.map((spec) => spec.fileName.toLowerCase()));
  const existingNonSampleFiles = store.files.filter(
    (f) => !sampleNames.has(f.name.toLowerCase()),
  );
  if (existingNonSampleFiles.length !== store.files.length) {
    useQuoteStore.setState({ files: [...existingNonSampleFiles, ...enrichedFiles] });
  } else {
    store.addFiles(enrichedFiles);
  }
  store.addDxfAnalysisResults(analysisResults);
  store.setShowSplitPreview(false);

  return { files: enrichedFiles, analysisResults };
}
