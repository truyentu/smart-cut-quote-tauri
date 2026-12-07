/**
 * Canonical OpenCV ArUco DICT_4X4_50 Dictionary & SmartCut Board Layouts.
 *
 * Bit patterns match OpenCV `modules/objdetect/src/aruco/predefined_dictionaries.hpp`
 * (`DICT_4X4_1000_BYTES[0..49][0]`) and `scripts/generate-aruco-board.mjs` 100%.
 */

import type { BoardType, Point2D } from '../types';

/**
 * Canonical OpenCV DICT_4X4_50 rotation-0 packed bytes [byte0, byte1].
 * Bit order: MSB-first row-major across the 4x4 inner bit grid (1 = white, 0 = black).
 */
export const DICT_4X4_50_BYTES: readonly (readonly [number, number])[] = [
  [181, 50],  // ID 0
  [15, 154],  // ID 1
  [51, 45],   // ID 2
  [153, 70],  // ID 3
  [84, 158],  // ID 4
  [121, 205], // ID 5
  [158, 46],  // ID 6
  [196, 242], // ID 7
  [254, 218], // ID 8
  [207, 86],  // ID 9
  [249, 145], // ID 10
  [17, 167],  // ID 11
  [14, 183],  // ID 12
  [42, 15],   // ID 13
  [36, 177],  // ID 14
  [38, 62],   // ID 15
  [70, 101],  // ID 16
  [102, 0],   // ID 17
  [108, 94],  // ID 18
  [118, 175], // ID 19
  [134, 139], // ID 20
  [176, 43],  // ID 21
  [204, 213], // ID 22
  [221, 130], // ID 23
  [254, 71],  // ID 24
  [148, 113], // ID 25
  [172, 228], // ID 26
  [165, 84],  // ID 27
  [33, 35],   // ID 28
  [52, 111],  // ID 29
  [68, 21],   // ID 30
  [87, 178],  // ID 31
  [158, 207], // ID 32
  [240, 203], // ID 33
  [8, 174],   // ID 34
  [9, 41],    // ID 35
  [24, 117],  // ID 36
  [4, 255],   // ID 37
  [13, 246],  // ID 38
  [28, 90],   // ID 39
  [23, 24],   // ID 40
  [42, 40],   // ID 41
  [50, 140],  // ID 42
  [56, 178],  // ID 43
  [36, 232],  // ID 44
  [46, 235],  // ID 45
  [45, 63],   // ID 46
  [75, 100],  // ID 47
  [80, 46],   // ID 48
  [80, 19],   // ID 49
];

/** Returns the 4x4 inner bit matrix for a DICT_4X4_50 marker (0 = black, 1 = white). */
export function getArucoInner4x4(id: number): number[][] {
  const pair = DICT_4X4_50_BYTES[id];
  if (!pair) {
    throw new RangeError(`Invalid DICT_4X4_50 marker ID: ${id} (expected 0..49)`);
  }
  const word = (pair[0] << 8) | pair[1];
  const grid: number[][] = [];
  for (let r = 0; r < 4; r++) {
    const row: number[] = [];
    for (let c = 0; c < 4; c++) {
      row.push((word >> (15 - (r * 4 + c))) & 1);
    }
    grid.push(row);
  }
  return grid;
}

/** Returns the full 6x6 ArUco grid (outer 1-cell border = 0/black, inner 4x4 = dictionary bits). */
export function getAruco6x6Grid(id: number): number[][] {
  const inner = getArucoInner4x4(id);
  const grid: number[][] = Array.from({ length: 6 }, () => Array<number>(6).fill(0));
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      grid[r + 1][c + 1] = inner[r][c];
    }
  }
  return grid;
}

/** Rotates a 4x4 bit grid clockwise `times` (mod 4) times. */
export function rotate4x4CW(grid: readonly (readonly number[])[], times: number): number[][] {
  const k = ((times % 4) + 4) % 4;
  let cur: number[][] = grid.map((row) => [...row]);
  for (let t = 0; t < k; t++) {
    const next: number[][] = Array.from({ length: 4 }, () => Array<number>(4).fill(0));
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        next[c][3 - r] = cur[r][c];
      }
    }
    cur = next;
  }
  return cur;
}

function pack4x4Bits(grid: readonly (readonly number[])[]): number {
  let word = 0;
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      word = (word << 1) | (grid[r][c] ? 1 : 0);
    }
  }
  return word;
}

function popcount16(x: number): number {
  let v = x & 0xffff;
  let count = 0;
  while (v !== 0) {
    v &= v - 1;
    count++;
  }
  return count;
}

// Precomputed lookup table: 50 markers x 4 CW rotations as 16-bit integers.
// Entry [id][rot] holds `rotate4x4CW(canonical(id), rot)`.
const PRECOMPUTED_ROT_WORDS: readonly (readonly [number, number, number, number])[] =
  DICT_4X4_50_BYTES.map((_, id) => {
    const base = getArucoInner4x4(id);
    return [
      pack4x4Bits(base),
      pack4x4Bits(rotate4x4CW(base, 1)),
      pack4x4Bits(rotate4x4CW(base, 2)),
      pack4x4Bits(rotate4x4CW(base, 3)),
    ] as const;
  });

export interface ArucoMatchResult {
  id: number;
  /**
   * Number of 90-deg CW steps the sampled image is rotated relative to the canonical upright marker.
   * Given clockwise quad corners [c0, c1, c2, c3], the marker's canonical [TL, TR, BR, BL] corners
   * are `[quad[rotation], quad[(rotation+1)%4], quad[(rotation+2)%4], quad[(rotation+3)%4]]`.
   */
  rotation: 0 | 1 | 2 | 3;
  hamming: number;
}

/**
 * Matches a sampled 4x4 bit grid against all 50 canonical DICT_4X4_50 markers across 4 rotations.
 * Rejects ambiguous ties and matches exceeding `maxHamming` (default 1).
 */
export function matchAruco4x4(
  sampled4x4: readonly (readonly number[])[],
  maxHamming = 1
): ArucoMatchResult | null {
  const sampleWord = pack4x4Bits(sampled4x4);
  let bestId = -1;
  let bestRot: 0 | 1 | 2 | 3 = 0;
  let bestDist = maxHamming + 1;
  let tie = false;

  for (let id = 0; id < PRECOMPUTED_ROT_WORDS.length; id++) {
    const rots = PRECOMPUTED_ROT_WORDS[id];
    for (let rot = 0; rot < 4; rot++) {
      const d = popcount16(sampleWord ^ rots[rot]);
      if (d < bestDist) {
        bestDist = d;
        bestId = id;
        bestRot = rot as 0 | 1 | 2 | 3;
        tie = false;
      } else if (d === bestDist && bestId !== -1 && (id !== bestId || rot !== bestRot)) {
        tie = true;
      }
    }
  }

  if (bestId < 0 || bestDist > maxHamming || tie) {
    return null;
  }
  return { id: bestId, rotation: bestRot, hamming: bestDist };
}

// ============================================================================
// Calibration Board Layouts (Exact match to scripts/generate-aruco-board.mjs)
// ============================================================================

export interface BoardMarkerSpec {
  id: number;
  label: string;
  sizeMm: number;
  /** Bottom-left corner in DXF coordinates (Y-up) */
  dxfX0Mm: number;
  dxfY0Mm: number;
  /** Center in DXF coordinates (Y-up) */
  centerDxfMm: Point2D;
  /** Top-left corner in board top-down coordinates (Y-down, matching rectified image) */
  topDownX0Mm: number;
  topDownY0Mm: number;
  /** Canonical [TL, TR, BR, BL] corners in board top-down mm (Y-down) */
  cornersTopDownMm: [Point2D, Point2D, Point2D, Point2D];
  /** Center in board top-down mm (Y-down) */
  centerTopDownMm: Point2D;
}

export interface BoardLayoutSpec {
  boardType: BoardType;
  widthMm: number;
  heightMm: number;
  markerSizeMm: number;
  markers: readonly BoardMarkerSpec[];
}

function makeMarkerSpec(
  boardHeightMm: number,
  id: number,
  label: string,
  dxfX0Mm: number,
  dxfY0Mm: number,
  sizeMm: number
): BoardMarkerSpec {
  const topDownX0Mm = dxfX0Mm;
  const topDownY0Mm = boardHeightMm - (dxfY0Mm + sizeMm);
  const cornersTopDownMm: [Point2D, Point2D, Point2D, Point2D] = [
    { x: topDownX0Mm, y: topDownY0Mm },
    { x: topDownX0Mm + sizeMm, y: topDownY0Mm },
    { x: topDownX0Mm + sizeMm, y: topDownY0Mm + sizeMm },
    { x: topDownX0Mm, y: topDownY0Mm + sizeMm },
  ];
  return {
    id,
    label,
    sizeMm,
    dxfX0Mm,
    dxfY0Mm,
    centerDxfMm: { x: dxfX0Mm + sizeMm / 2, y: dxfY0Mm + sizeMm / 2 },
    topDownX0Mm,
    topDownY0Mm,
    cornersTopDownMm,
    centerTopDownMm: { x: topDownX0Mm + sizeMm / 2, y: topDownY0Mm + sizeMm / 2 },
  };
}

export const A4_BOARD_LAYOUT: BoardLayoutSpec = {
  boardType: 'a4-board',
  widthMm: 297,
  heightMm: 210,
  markerSizeMm: 36,
  markers: [
    makeMarkerSpec(210, 0, 'TL', 12, 162, 36),
    makeMarkerSpec(210, 1, 'TR', 249, 162, 36),
    makeMarkerSpec(210, 2, 'BR', 249, 12, 36),
    makeMarkerSpec(210, 3, 'BL', 12, 12, 36),
  ],
};

export const LSQUARE_BOARD_LAYOUT: BoardLayoutSpec = {
  boardType: 'lsquare-300x200',
  widthMm: 300,
  heightMm: 200,
  markerSizeMm: 32,
  markers: [
    makeMarkerSpec(200, 10, 'V-TOP', 8, 160, 32),
    makeMarkerSpec(200, 11, 'HEEL', 8, 8, 32),
    makeMarkerSpec(200, 12, 'H-MID', 134, 8, 32),
    makeMarkerSpec(200, 13, 'H-END', 260, 8, 32),
  ],
};

export function getBoardLayout(boardType: BoardType): BoardLayoutSpec {
  return boardType === 'lsquare-300x200' ? LSQUARE_BOARD_LAYOUT : A4_BOARD_LAYOUT;
}

export function detectBoardTypeFromMarkerIds(ids: readonly number[]): BoardType | null {
  const idSet = new Set(ids);
  let a4Hits = 0;
  for (const m of A4_BOARD_LAYOUT.markers) if (idSet.has(m.id)) a4Hits++;
  let lsHits = 0;
  for (const m of LSQUARE_BOARD_LAYOUT.markers) if (idSet.has(m.id)) lsHits++;
  if (a4Hits === 0 && lsHits === 0) return null;
  return lsHits > a4Hits ? 'lsquare-300x200' : 'a4-board';
}
