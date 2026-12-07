/**
 * Parametric Quick Part Generator (Expanded Workshop Catalog — 25 CNC Templates)
 *
 * Generates CNC-ready, true-geometry AC1021 mm ($INSUNITS = 4) DXF files for 25
 * common Vietnamese sheet-metal & laser-cutting workshop shapes across 5 categories:
 *   1. Tấm & Bản mã kết cấu (7): Rectangle, Base Plate, Grid Plate, Frame Cutout,
 *      L-Bracket, T-Plate, U-Plate, Trapezoid Plate
 *   2. Mặt bích, Vòng & Tai bắt (7): Round Flange (+ DN presets), Square Flange,
 *      Washer/Disc, Sector Ring, Lifting Lug, Link Strap, Slotted Plate
 *   3. Ke góc & Lắp máy (4): Right-Triangle Gusset, Chamfered/Lightened Gusset,
 *      Regular Polygon, Motor/Fan Mount (+ NEMA/Fan presets)
 *   4. Trải phẳng 2D Gập chấn & Phễu (3): Box Pan Flat Pattern, U-Channel Flat Pattern,
 *      Concentric Cone Flat Pattern
 *   5. Truyền động & Tem máy (3): Involute Spur Gear, Roller Chain Sprocket (+ ISO/ANSI presets),
 *      Machine Nameplate / Tag
 *
 * Every output uses exact LINE, ARC, CIRCLE entities and passes strict MiniCAD inspectDxf()
 * & preparePartDocument() verification.
 */

import type { CADEntity } from '../lib/dxf-editor/types';
import { inspectDxf, writeDxfCopy } from '../components/mini-cad/dxfDocument';
import {
  EPS,
  MIN_WALL_MM,
  TAU,
  arcPoint,
  buildBoreWithKeyway,
  buildClosedPolygonLines,
  buildInvoluteGearOuter,
  buildRectContour,
  buildSprocketOuter,
  buildStadiumContour,
  computeBendDeduction90,
  makeArc,
  makeCircle,
  makeLine,
  normAngle,
  normalizeToOrigin,
  roundCoord,
  type PreviewGuide,
} from './parametricGenerators';

export type { PreviewGuide };

export type ParametricCategory =
  | 'plates'
  | 'flanges'
  | 'structural'
  | 'sheet_metal'
  | 'transmission';

export type ParametricShapeKind =
  // 1. Tấm & Bản mã kết cấu
  | 'rectangle'
  | 'base_plate'
  | 'grid_plate'
  | 'frame_cutout'
  | 'l_bracket'
  | 't_plate'
  | 'u_plate'
  | 'trapezoid_plate'
  // 2. Mặt bích, Vòng & Tai bắt
  | 'flange'
  | 'square_flange'
  | 'washer'
  | 'sector_ring'
  | 'lifting_lug'
  | 'link_strap'
  | 'slotted_plate'
  // 3. Ke góc & Lắp máy
  | 'gusset_triangle'
  | 'gusset_chamfered'
  | 'regular_polygon'
  | 'motor_mount'
  // 4. Trải phẳng 2D Gập chấn & Phễu
  | 'box_pan_flat'
  | 'u_channel_flat'
  | 'cone_flat'
  // 5. Truyền động & Tem máy
  | 'spur_gear'
  | 'sprocket'
  | 'nameplate';

export interface ParametricTemplateMeta {
  kind: ParametricShapeKind;
  category: ParametricCategory;
  label: string;
  shortDesc: string;
  keywords: string;
}

export const PARAMETRIC_CATEGORIES: { id: 'all' | ParametricCategory; label: string }[] = [
  { id: 'all', label: 'Tất cả' },
  { id: 'plates', label: 'Tấm & Bản mã' },
  { id: 'flanges', label: 'Mặt bích & Tai' },
  { id: 'structural', label: 'Ke góc & Lắp máy' },
  { id: 'sheet_metal', label: 'Gập chấn & Phễu' },
  { id: 'transmission', label: 'Truyền động & Tem' },
];

export const PARAMETRIC_TEMPLATE_CATALOG: ParametricTemplateMeta[] = [
  // Category 1: Plates & Structural Base Plates
  { kind: 'rectangle', category: 'plates', label: 'Tấm chữ nhật', shortDesc: 'W × H (+ bo R / vát C)', keywords: 'tam chu nhat hinh vuong bo goc vat goc' },
  { kind: 'base_plate', category: 'plates', label: 'Bản mã 4 lỗ', shortDesc: 'Tấm + 4 lỗ góc (+ tâm)', keywords: 'ban ma chan cot 4 lo bulong' },
  { kind: 'grid_plate', category: 'plates', label: 'Bản mã lưới lỗ', shortDesc: 'Lưới M × N lỗ đều', keywords: 'ban ma luoi lo mat ban san nhieu lo' },
  { kind: 'frame_cutout', category: 'plates', label: 'Khung khoét lõi', shortDesc: 'Mặt tủ điện / khung đệm', keywords: 'khung khoet loi mat tu dien cua so dem' },
  { kind: 'l_bracket', category: 'plates', label: 'Bản mã chữ L', shortDesc: 'Chữ L + bo góc / lỗ', keywords: 'ban ma chu l ke goc bat vit' },
  { kind: 't_plate', category: 'plates', label: 'Bản mã chữ T', shortDesc: 'Nối dầm chữ T + lỗ', keywords: 'ban ma chu t noi dam ket cau' },
  { kind: 'u_plate', category: 'plates', label: 'Bản mã chữ U', shortDesc: 'Ngàm kẹp / ốp cột chữ U', keywords: 'ban ma chu u ngam kep op cot' },
  { kind: 'trapezoid_plate', category: 'plates', label: 'Tấm hình thang', shortDesc: 'Bản mã vát / thành phễu', keywords: 'tam hinh thang vat canh ma gau' },

  // Category 2: Flanges, Rings & Mounting Lugs
  { kind: 'flange', category: 'flanges', label: 'Mặt bích tròn', shortDesc: 'OD / ID + vòng lỗ PCD', keywords: 'mat bich tron pcd dn50 dn80 dn100 ong nuoc' },
  { kind: 'square_flange', category: 'flanges', label: 'Mặt bích vuông', shortDesc: 'Vuông + lỗ tròn + 4/N lỗ', keywords: 'mat bich vuong bom quat lo tron' },
  { kind: 'washer', category: 'flanges', label: 'Vòng đệm / Đĩa', shortDesc: 'Đĩa đặc hoặc vòng tròn', keywords: 'vong dem long den dia tron nap bit' },
  { kind: 'sector_ring', category: 'flanges', label: 'Vành quạt / Nửa bích', shortDesc: 'Cung tròn R1–R2 + góc', keywords: 'vanh quat nua mat bich cung tron sector' },
  { kind: 'lifting_lug', category: 'flanges', label: 'Tai cẩu / Tai móc', shortDesc: 'Đầu tròn + chân hàn', keywords: 'tai cau tai moc tai bat lo padeye lug' },
  { kind: 'link_strap', category: 'flanges', label: 'Thanh giằng 2 lỗ', shortDesc: 'Tay đòn / khớp nối trục', keywords: 'thanh giang tay don khop noi 2 lo link strap' },
  { kind: 'slotted_plate', category: 'flanges', label: 'Tấm rãnh trượt', shortDesc: '1–2 rãnh ô-van căn chỉnh', keywords: 'tam ranh truot lo ovan slot chinh tam' },

  // Category 3: Gussets, Polygons & Mounts
  { kind: 'gusset_triangle', category: 'structural', label: 'Ke tam giác', shortDesc: 'Tam giác vuông + vát hàn', keywords: 'ke tam giac vuong vat han tang cung' },
  { kind: 'gusset_chamfered', category: 'structural', label: 'Ke tăng cứng vát', shortDesc: 'Cắt đầu tù + lỗ giảm tải', keywords: 'ke tang cung vat dau khoet lo giam khoi luong' },
  { kind: 'regular_polygon', category: 'structural', label: 'Đa giác đều', shortDesc: 'Lục giác / Bát giác + lỗ', keywords: 'da giac deu luc giac bat giac 6 canh 8 canh' },
  { kind: 'motor_mount', category: 'structural', label: 'Mặt lắp Motor/Quạt', shortDesc: 'Chuẩn NEMA 17/23/34 & Quạt', keywords: 'mat lap motor dong co quat nema 17 23 34' },

  // Category 4: Sheet Metal 2D Flat Patterns
  { kind: 'box_pan_flat', category: 'sheet_metal', label: 'Khay/Nắp hộp 4 cạnh', shortDesc: 'Trải phẳng 2D + trừ K-factor', keywords: 'khay nap hop gap chan trai phang box pan flat pattern' },
  { kind: 'u_channel_flat', category: 'sheet_metal', label: 'Máng chữ U (Chấn)', shortDesc: 'Phôi phẳng gập 2 cạnh U', keywords: 'mang chu u thanh c gap chan trai phang channel' },
  { kind: 'cone_flat', category: 'sheet_metal', label: 'Phễu / Côn thu tròn', shortDesc: 'Trải phẳng vành quạt 1:1', keywords: 'pheu con thu tron trai phang hvac ong gio cone' },

  // Category 5: Transmission & Nameplates
  { kind: 'spur_gear', category: 'transmission', label: 'Bánh răng thẳng', shortDesc: 'Thân khai chuẩn + rãnh then', keywords: 'banh rang thang involute gear module then hoa' },
  { kind: 'sprocket', category: 'transmission', label: 'Đĩa xích (Nhông)', shortDesc: 'Xích 06B/08B/10B/ANSI + then', keywords: 'dia xich nhong xich sprocket 08b 10b ansi40 50' },
  { kind: 'nameplate', category: 'transmission', label: 'Tem máy / Bảng tên', shortDesc: 'Thẻ tên bo góc + lỗ treo', keywords: 'tem may bang ten the treo nameplate tag' },
];

// ============================================================================
// Parameter Interfaces (25 templates)
// ============================================================================

export interface RectangleParams {
  kind: 'rectangle';
  width: number;
  height: number;
  cornerRadius: number;
  cornerChamfer?: number;
}

export interface BasePlateParams {
  kind: 'base_plate';
  width: number;
  height: number;
  cornerRadius: number;
  holeDiameter: number;
  edgeOffsetX: number;
  edgeOffsetY: number;
  centerHoleDiameter: number;
}

export interface GridPlateParams {
  kind: 'grid_plate';
  width: number;
  height: number;
  cornerRadius: number;
  rows: number;
  cols: number;
  holeDiameter: number;
  marginX: number;
  marginY: number;
}

export interface FrameCutoutParams {
  kind: 'frame_cutout';
  width: number;
  height: number;
  outerRadius: number;
  cutoutWidth: number;
  cutoutHeight: number;
  cutoutRadius: number;
  mountHoleDiameter: number;
  mountHoleMargin: number;
}

export interface LBracketParams {
  kind: 'l_bracket';
  width: number;
  height: number;
  legWidthX: number;
  legHeightY: number;
  innerFilletRadius: number;
  holeDiameter: number;
  holeCount: 0 | 2 | 3;
}

export interface TPlateParams {
  kind: 't_plate';
  width: number;
  height: number;
  stemWidth: number;
  topBarHeight: number;
  innerFilletRadius: number;
  holeDiameter: number;
  includeHoles: boolean;
}

export interface UPlateParams {
  kind: 'u_plate';
  width: number;
  height: number;
  legWidth: number;
  baseHeight: number;
  innerFilletRadius: number;
  holeDiameter: number;
  includeHoles: boolean;
}

export interface TrapezoidPlateParams {
  kind: 'trapezoid_plate';
  bottomWidth: number;
  topWidth: number;
  height: number;
  holeDiameter: number;
  holeCount: 0 | 2;
}

export interface FlangeParams {
  kind: 'flange';
  outerDiameter: number;
  innerDiameter: number;
  boltCount: number;
  boltHoleDiameter: number;
  boltCircleDiameter: number;
  startAngleDeg: number;
}

export interface SquareFlangeParams {
  kind: 'square_flange';
  size: number;
  cornerRadius: number;
  innerDiameter: number;
  boltPattern: '4_corner' | 'pcd';
  boltCount: number;
  boltHoleDiameter: number;
  boltSpan: number; // Pitch square distance for 4_corner, or PCD diameter for 'pcd'
}

export interface WasherParams {
  kind: 'washer';
  outerDiameter: number;
  innerDiameter: number;
}

export interface SectorRingParams {
  kind: 'sector_ring';
  outerRadius: number;
  innerRadius: number;
  sweepAngleDeg: number;
  boltCount: number;
  boltHoleDiameter: number;
}

export interface LiftingLugParams {
  kind: 'lifting_lug';
  baseWidth: number;
  totalHeight: number;
  headRadius: number;
  holeDiameter: number;
}

export interface LinkStrapParams {
  kind: 'link_strap';
  centerDistance: number;
  end1Radius: number;
  end2Radius: number;
  hole1Diameter: number;
  hole2Diameter: number;
}

export interface SlottedPlateParams {
  kind: 'slotted_plate';
  width: number;
  height: number;
  cornerRadius: number;
  slotLength: number;
  slotWidth: number;
  slotCount: 1 | 2;
  slotSpacing: number;
}

export interface GussetTriangleParams {
  kind: 'gusset_triangle';
  width: number;
  height: number;
  cornerChamfer: number;
}

export interface GussetChamferedParams {
  kind: 'gusset_chamfered';
  width: number;
  height: number;
  cornerChamfer: number;
  tipFlatX: number;
  tipFlatY: number;
  lightenHoleDiameter: number;
}

export interface RegularPolygonParams {
  kind: 'regular_polygon';
  sides: number;
  outerDiameter: number; // Circumscribed circle diameter
  innerDiameter: number;
  boltCount: number;
  boltCircleDiameter: number;
  boltHoleDiameter: number;
}

export interface MotorMountParams {
  kind: 'motor_mount';
  plateSize: number;
  cornerRadius: number;
  centerBoreDiameter: number;
  mountPitch: number;
  mountHoleDiameter: number;
  slotTravel: number; // 0 = round holes, > 0 = slotted holes along X
}

export interface BoxPanFlatParams {
  kind: 'box_pan_flat';
  outerLength: number;
  outerWidth: number;
  flangeHeight: number;
  thickness: number;
  kFactor: number;
  reliefGap: number;
}

export interface UChannelFlatParams {
  kind: 'u_channel_flat';
  length: number;
  webWidth: number;
  flangeHeight: number;
  thickness: number;
  kFactor: number;
  holeCount: number;
  holeDiameter: number;
}

export interface ConeFlatParams {
  kind: 'cone_flat';
  bottomDiameter: number;
  topDiameter: number;
  verticalHeight: number;
}

export interface SpurGearParams {
  kind: 'spur_gear';
  teeth: number;
  moduleMm: number;
  pressureAngleDeg: number;
  boreDiameter: number;
  keywayWidth: number;
  keywayDepth: number;
}

export interface SprocketParams {
  kind: 'sprocket';
  teeth: number;
  pitchMm: number;
  rollerDiameter: number;
  boreDiameter: number;
  keywayWidth: number;
  keywayDepth: number;
}

export interface NameplateParams {
  kind: 'nameplate';
  width: number;
  height: number;
  cornerRadius: number;
  holeLayout: '2_sides' | '4_corners' | 'top_hang';
  holeDiameter: number;
  holeMargin: number;
}

export type ParametricPartParams =
  | RectangleParams
  | BasePlateParams
  | GridPlateParams
  | FrameCutoutParams
  | LBracketParams
  | TPlateParams
  | UPlateParams
  | TrapezoidPlateParams
  | FlangeParams
  | SquareFlangeParams
  | WasherParams
  | SectorRingParams
  | LiftingLugParams
  | LinkStrapParams
  | SlottedPlateParams
  | GussetTriangleParams
  | GussetChamferedParams
  | RegularPolygonParams
  | MotorMountParams
  | BoxPanFlatParams
  | UChannelFlatParams
  | ConeFlatParams
  | SpurGearParams
  | SprocketParams
  | NameplateParams;

export interface ParametricPartResult {
  entities: CADEntity[];
  dxfContent: string;
  suggestedName: string;
  bounds: { width: number; height: number };
  perimeterMm: number;
  areaMm2: number;
  holeCount: number;
  guides: PreviewGuide[];
  flatInfo?: string;
}

export interface ParametricValidationResult {
  valid: boolean;
  errors: string[];
}

// ============================================================================
// Standard Workshop Presets (DN Flanges, NEMA/Fan Mounts, Roller Chains)
// ============================================================================

export const FLANGE_DN_PRESETS: { label: string; params: Omit<FlangeParams, 'kind'> }[] = [
  { label: 'DN50 PN16', params: { outerDiameter: 165, innerDiameter: 61, boltCount: 4, boltHoleDiameter: 18, boltCircleDiameter: 125, startAngleDeg: 45 } },
  { label: 'DN80 PN16', params: { outerDiameter: 200, innerDiameter: 90, boltCount: 8, boltHoleDiameter: 18, boltCircleDiameter: 160, startAngleDeg: 22.5 } },
  { label: 'DN100 PN16', params: { outerDiameter: 220, innerDiameter: 116, boltCount: 8, boltHoleDiameter: 18, boltCircleDiameter: 180, startAngleDeg: 22.5 } },
  { label: 'DN150 PN16', params: { outerDiameter: 285, innerDiameter: 170, boltCount: 8, boltHoleDiameter: 22, boltCircleDiameter: 240, startAngleDeg: 22.5 } },
  { label: 'DN200 PN16', params: { outerDiameter: 340, innerDiameter: 221, boltCount: 12, boltHoleDiameter: 22, boltCircleDiameter: 295, startAngleDeg: 15 } },
];

export const MOTOR_MOUNT_PRESETS: { label: string; params: Omit<MotorMountParams, 'kind'> }[] = [
  { label: 'NEMA 17', params: { plateSize: 45, cornerRadius: 4, centerBoreDiameter: 23, mountPitch: 31, mountHoleDiameter: 3.5, slotTravel: 0 } },
  { label: 'NEMA 23', params: { plateSize: 60, cornerRadius: 5, centerBoreDiameter: 38.5, mountPitch: 47.14, mountHoleDiameter: 5.5, slotTravel: 0 } },
  { label: 'NEMA 34', params: { plateSize: 90, cornerRadius: 6, centerBoreDiameter: 73.5, mountPitch: 69.6, mountHoleDiameter: 6.5, slotTravel: 0 } },
  { label: 'Quạt 80mm', params: { plateSize: 82, cornerRadius: 5, centerBoreDiameter: 74, mountPitch: 71.5, mountHoleDiameter: 4.5, slotTravel: 0 } },
  { label: 'Quạt 120mm', params: { plateSize: 122, cornerRadius: 6, centerBoreDiameter: 114, mountPitch: 105, mountHoleDiameter: 4.8, slotTravel: 0 } },
];

export const SPROCKET_CHAIN_PRESETS: { label: string; pitchMm: number; rollerDiameter: number }[] = [
  { label: '06B (9.525)', pitchMm: 9.525, rollerDiameter: 6.35 },
  { label: '08B (12.7)', pitchMm: 12.7, rollerDiameter: 8.51 },
  { label: '10B (15.875)', pitchMm: 15.875, rollerDiameter: 10.16 },
  { label: 'ANSI 40 (12.7)', pitchMm: 12.7, rollerDiameter: 7.92 },
  { label: 'ANSI 50 (15.875)', pitchMm: 15.875, rollerDiameter: 10.16 },
  { label: 'ANSI 60 (19.05)', pitchMm: 19.05, rollerDiameter: 11.91 },
];

function isPosFinite(v: number): boolean {
  return Number.isFinite(v) && v > 0;
}

function isNonNegFinite(v: number): boolean {
  return Number.isFinite(v) && v >= 0;
}

// ============================================================================
// Defaults & Suggested Filenames
// ============================================================================

export function getDefaultParametricParams(kind: ParametricShapeKind): ParametricPartParams {
  switch (kind) {
    case 'rectangle':
      return { kind: 'rectangle', width: 300, height: 200, cornerRadius: 0, cornerChamfer: 0 };
    case 'base_plate':
      return {
        kind: 'base_plate',
        width: 250,
        height: 200,
        cornerRadius: 10,
        holeDiameter: 14,
        edgeOffsetX: 30,
        edgeOffsetY: 30,
        centerHoleDiameter: 0,
      };
    case 'grid_plate':
      return {
        kind: 'grid_plate',
        width: 300,
        height: 200,
        cornerRadius: 8,
        rows: 3,
        cols: 4,
        holeDiameter: 12,
        marginX: 30,
        marginY: 30,
      };
    case 'frame_cutout':
      return {
        kind: 'frame_cutout',
        width: 320,
        height: 240,
        outerRadius: 10,
        cutoutWidth: 220,
        cutoutHeight: 140,
        cutoutRadius: 8,
        mountHoleDiameter: 8,
        mountHoleMargin: 20,
      };
    case 'l_bracket':
      return {
        kind: 'l_bracket',
        width: 200,
        height: 150,
        legWidthX: 50,
        legHeightY: 50,
        innerFilletRadius: 10,
        holeDiameter: 12,
        holeCount: 2,
      };
    case 't_plate':
      return {
        kind: 't_plate',
        width: 240,
        height: 180,
        stemWidth: 70,
        topBarHeight: 60,
        innerFilletRadius: 10,
        holeDiameter: 14,
        includeHoles: true,
      };
    case 'u_plate':
      return {
        kind: 'u_plate',
        width: 200,
        height: 160,
        legWidth: 45,
        baseHeight: 50,
        innerFilletRadius: 8,
        holeDiameter: 12,
        includeHoles: true,
      };
    case 'trapezoid_plate':
      return {
        kind: 'trapezoid_plate',
        bottomWidth: 260,
        topWidth: 140,
        height: 150,
        holeDiameter: 14,
        holeCount: 2,
      };
    case 'flange':
      return {
        kind: 'flange',
        outerDiameter: 200,
        innerDiameter: 100,
        boltCount: 8,
        boltHoleDiameter: 14,
        boltCircleDiameter: 160,
        startAngleDeg: 22.5,
      };
    case 'square_flange':
      return {
        kind: 'square_flange',
        size: 180,
        cornerRadius: 12,
        innerDiameter: 90,
        boltPattern: '4_corner',
        boltCount: 4,
        boltHoleDiameter: 14,
        boltSpan: 130,
      };
    case 'washer':
      return { kind: 'washer', outerDiameter: 120, innerDiameter: 50 };
    case 'sector_ring':
      return {
        kind: 'sector_ring',
        outerRadius: 160,
        innerRadius: 90,
        sweepAngleDeg: 180,
        boltCount: 4,
        boltHoleDiameter: 12,
      };
    case 'lifting_lug':
      return {
        kind: 'lifting_lug',
        baseWidth: 140,
        totalHeight: 160,
        headRadius: 45,
        holeDiameter: 32,
      };
    case 'link_strap':
      return {
        kind: 'link_strap',
        centerDistance: 160,
        end1Radius: 32,
        end2Radius: 24,
        hole1Diameter: 24,
        hole2Diameter: 16,
      };
    case 'slotted_plate':
      return {
        kind: 'slotted_plate',
        width: 240,
        height: 120,
        cornerRadius: 10,
        slotLength: 60,
        slotWidth: 14,
        slotCount: 2,
        slotSpacing: 120,
      };
    case 'gusset_triangle':
      return { kind: 'gusset_triangle', width: 150, height: 150, cornerChamfer: 15 };
    case 'gusset_chamfered':
      return {
        kind: 'gusset_chamfered',
        width: 180,
        height: 180,
        cornerChamfer: 15,
        tipFlatX: 25,
        tipFlatY: 25,
        lightenHoleDiameter: 40,
      };
    case 'regular_polygon':
      return {
        kind: 'regular_polygon',
        sides: 6,
        outerDiameter: 180,
        innerDiameter: 60,
        boltCount: 6,
        boltCircleDiameter: 120,
        boltHoleDiameter: 12,
      };
    case 'motor_mount':
      return {
        kind: 'motor_mount',
        plateSize: 60,
        cornerRadius: 5,
        centerBoreDiameter: 38.5,
        mountPitch: 47.14,
        mountHoleDiameter: 5.5,
        slotTravel: 0,
      };
    case 'box_pan_flat':
      return {
        kind: 'box_pan_flat',
        outerLength: 200,
        outerWidth: 150,
        flangeHeight: 40,
        thickness: 2,
        kFactor: 0.4,
        reliefGap: 2,
      };
    case 'u_channel_flat':
      return {
        kind: 'u_channel_flat',
        length: 300,
        webWidth: 100,
        flangeHeight: 45,
        thickness: 2,
        kFactor: 0.4,
        holeCount: 3,
        holeDiameter: 10,
      };
    case 'cone_flat':
      return {
        kind: 'cone_flat',
        bottomDiameter: 260,
        topDiameter: 120,
        verticalHeight: 180,
      };
    case 'spur_gear':
      return {
        kind: 'spur_gear',
        teeth: 20,
        moduleMm: 4,
        pressureAngleDeg: 20,
        boreDiameter: 20,
        keywayWidth: 6,
        keywayDepth: 2.8,
      };
    case 'sprocket':
      return {
        kind: 'sprocket',
        teeth: 18,
        pitchMm: 12.7,
        rollerDiameter: 8.51,
        boreDiameter: 20,
        keywayWidth: 6,
        keywayDepth: 2.8,
      };
    case 'nameplate':
      return {
        kind: 'nameplate',
        width: 120,
        height: 50,
        cornerRadius: 5,
        holeLayout: '4_corners',
        holeDiameter: 4,
        holeMargin: 7,
      };
  }
}

export function buildSuggestedPartName(params: ParametricPartParams): string {
  const f = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10));
  switch (params.kind) {
    case 'rectangle':
      if (params.cornerRadius > 0) return `TamCN_${f(params.width)}x${f(params.height)}_R${f(params.cornerRadius)}`;
      if ((params.cornerChamfer || 0) > 0) return `TamCN_${f(params.width)}x${f(params.height)}_C${f(params.cornerChamfer || 0)}`;
      return `TamCN_${f(params.width)}x${f(params.height)}`;
    case 'base_plate':
      return `BanMa_${f(params.width)}x${f(params.height)}_4LoD${f(params.holeDiameter)}`;
    case 'grid_plate':
      return `BanMaLuoi_${f(params.width)}x${f(params.height)}_${params.rows}x${params.cols}LoD${f(params.holeDiameter)}`;
    case 'frame_cutout':
      return `KhungKhoet_${f(params.width)}x${f(params.height)}_Loi${f(params.cutoutWidth)}x${f(params.cutoutHeight)}`;
    case 'l_bracket':
      return `BanMaL_${f(params.width)}x${f(params.height)}`;
    case 't_plate':
      return `BanMaT_${f(params.width)}x${f(params.height)}`;
    case 'u_plate':
      return `BanMaU_${f(params.width)}x${f(params.height)}`;
    case 'trapezoid_plate':
      return `HinhThang_${f(params.bottomWidth)}_${f(params.topWidth)}x${f(params.height)}`;
    case 'flange':
      return params.boltCount > 0
        ? `MatBich_D${f(params.outerDiameter)}_d${f(params.innerDiameter)}_${params.boltCount}LoD${f(params.boltHoleDiameter)}`
        : `MatBich_D${f(params.outerDiameter)}_d${f(params.innerDiameter)}`;
    case 'square_flange':
      return `MatBichVuong_${f(params.size)}x${f(params.size)}_d${f(params.innerDiameter)}`;
    case 'washer':
      return params.innerDiameter > 0
        ? `VongDem_D${f(params.outerDiameter)}_d${f(params.innerDiameter)}`
        : `DiaTron_D${f(params.outerDiameter)}`;
    case 'sector_ring':
      return `VanhQuat_R${f(params.outerRadius)}_r${f(params.innerRadius)}_${f(params.sweepAngleDeg)}deg`;
    case 'lifting_lug':
      return `TaiCau_${f(params.baseWidth)}x${f(params.totalHeight)}_LoD${f(params.holeDiameter)}`;
    case 'link_strap':
      return `ThanhGiang_L${f(params.centerDistance)}_R${f(params.end1Radius)}_${f(params.end2Radius)}`;
    case 'slotted_plate':
      return `TamRanh_${f(params.width)}x${f(params.height)}_${params.slotCount}Ranh`;
    case 'gusset_triangle':
      return `KeTamGiac_${f(params.width)}x${f(params.height)}`;
    case 'gusset_chamfered':
      return `KeTangCung_${f(params.width)}x${f(params.height)}`;
    case 'regular_polygon':
      return `DaGiac${params.sides}_D${f(params.outerDiameter)}`;
    case 'motor_mount':
      return `MatLapMotor_${f(params.plateSize)}x${f(params.plateSize)}_P${f(params.mountPitch)}`;
    case 'box_pan_flat':
      return `NapHop_TraiPhang_${f(params.outerLength)}x${f(params.outerWidth)}x${f(params.flangeHeight)}`;
    case 'u_channel_flat':
      return `MangU_TraiPhang_${f(params.length)}x${f(params.webWidth)}x${f(params.flangeHeight)}`;
    case 'cone_flat':
      return `ConThu_TraiPhang_D${f(params.bottomDiameter)}_d${f(params.topDiameter)}_H${f(params.verticalHeight)}`;
    case 'spur_gear':
      return `BanhRang_Z${params.teeth}_M${f(params.moduleMm)}`;
    case 'sprocket':
      return `DiaXich_Z${params.teeth}_P${f(params.pitchMm)}`;
    case 'nameplate':
      return `TemMay_${f(params.width)}x${f(params.height)}`;
  }
}

// ============================================================================
// Validation
// ============================================================================

function validateBoreAndKeyway(
  boreDiameter: number,
  keywayWidth: number,
  keywayDepth: number,
  maxSafeRadius: number,
  errors: string[]
) {
  if (!isNonNegFinite(boreDiameter)) {
    errors.push('Đường kính lỗ trục không hợp lệ');
    return;
  }
  if (boreDiameter === 0) return;
  if (boreDiameter < 4) {
    errors.push('Đường kính lỗ trục phải ≥ 4 mm (hoặc 0 nếu không khoan)');
    return;
  }
  const r = boreDiameter / 2;
  if (r > maxSafeRadius - MIN_WALL_MM * 2) {
    errors.push(`Lỗ trục quá lớn so với đường kính chân răng (tối đa Ø${Math.floor((maxSafeRadius - MIN_WALL_MM * 2) * 2)} mm)`);
    return;
  }
  if (!isNonNegFinite(keywayWidth) || !isNonNegFinite(keywayDepth)) {
    errors.push('Kích thước rãnh then không hợp lệ');
    return;
  }
  if (keywayWidth > 0 && keywayDepth > 0) {
    if (keywayWidth < 2 || keywayWidth >= boreDiameter * 0.65) {
      errors.push('Bề rộng rãnh then phải từ 2 mm đến < 65% đường kính lỗ trục');
    }
    if (keywayDepth < 1 || r + keywayDepth > maxSafeRadius - MIN_WALL_MM * 2) {
      errors.push('Độ sâu rãnh then quá lớn — chạm sát chân răng');
    }
  }
}

export function validateParametricPart(params: ParametricPartParams): ParametricValidationResult {
  const errors: string[] = [];

  switch (params.kind) {
    case 'rectangle': {
      if (!isPosFinite(params.width) || params.width < 5 || params.width > 6000) {
        errors.push('Chiều dài (W) phải từ 5 đến 6000 mm');
      }
      if (!isPosFinite(params.height) || params.height < 5 || params.height > 6000) {
        errors.push('Chiều rộng (H) phải từ 5 đến 6000 mm');
      }
      const r = params.cornerRadius;
      const c = params.cornerChamfer ?? 0;
      if (!isNonNegFinite(r)) {
        errors.push('Bán kính bo góc (R) không hợp lệ');
      } else if (r > 0 && r >= Math.min(params.width, params.height) / 2 - 0.5) {
        errors.push('Bán kính bo góc (R) phải nhỏ hơn một nửa cạnh ngắn nhất');
      }
      if (!isNonNegFinite(c)) {
        errors.push('Kích thước vát góc (C) không hợp lệ');
      } else if (c > 0 && c >= Math.min(params.width, params.height) / 2 - 0.5) {
        errors.push('Kích thước vát góc (C) phải nhỏ hơn một nửa cạnh ngắn nhất');
      }
      break;
    }

    case 'base_plate': {
      if (!isPosFinite(params.width) || params.width < 15 || params.width > 6000) {
        errors.push('Chiều dài (W) phải từ 15 đến 6000 mm');
      }
      if (!isPosFinite(params.height) || params.height < 15 || params.height > 6000) {
        errors.push('Chiều rộng (H) phải từ 15 đến 6000 mm');
      }
      if (
        !isNonNegFinite(params.cornerRadius) ||
        (params.cornerRadius > 0 && params.cornerRadius >= Math.min(params.width, params.height) / 2 - 0.5)
      ) {
        errors.push('Bán kính bo góc (R) quá lớn so với kích thước tấm');
      }
      if (!isPosFinite(params.holeDiameter) || params.holeDiameter < 2) {
        errors.push('Đường kính lỗ góc (Ø) phải ≥ 2 mm');
      }
      const r = params.holeDiameter / 2;
      if (!isPosFinite(params.edgeOffsetX) || params.edgeOffsetX - r < MIN_WALL_MM) {
        errors.push(`Tâm lỗ cách mép X phải ≥ ${(r + MIN_WALL_MM).toFixed(1)} mm (để giữ thành tối thiểu ${MIN_WALL_MM}mm)`);
      }
      if (!isPosFinite(params.edgeOffsetY) || params.edgeOffsetY - r < MIN_WALL_MM) {
        errors.push(`Tâm lỗ cách mép Y phải ≥ ${(r + MIN_WALL_MM).toFixed(1)} mm (để giữ thành tối thiểu ${MIN_WALL_MM}mm)`);
      }
      if (params.width - 2 * params.edgeOffsetX <= params.holeDiameter + MIN_WALL_MM) {
        errors.push('2 lỗ góc theo chiều dài (W) đang quá sát hoặc chồng nhau');
      }
      if (params.height - 2 * params.edgeOffsetY <= params.holeDiameter + MIN_WALL_MM) {
        errors.push('2 lỗ góc theo chiều rộng (H) đang quá sát hoặc chồng nhau');
      }
      if (!isNonNegFinite(params.centerHoleDiameter)) {
        errors.push('Đường kính lỗ tâm không hợp lệ');
      } else if (params.centerHoleDiameter > 0) {
        if (params.centerHoleDiameter < 2) {
          errors.push('Đường kính lỗ tâm phải ≥ 2 mm (hoặc nhập 0 nếu không khoan)');
        }
        if (params.centerHoleDiameter >= Math.min(params.width, params.height) - MIN_WALL_MM * 2) {
          errors.push('Lỗ tâm vượt quá kích thước tấm');
        }
        const distToCorner = Math.hypot(
          params.width / 2 - params.edgeOffsetX,
          params.height / 2 - params.edgeOffsetY
        );
        if (distToCorner <= (params.centerHoleDiameter + params.holeDiameter) / 2 + MIN_WALL_MM) {
          errors.push('Lỗ tâm đang chạm hoặc giao với 4 lỗ góc');
        }
      }
      break;
    }

    case 'grid_plate': {
      if (!isPosFinite(params.width) || params.width < 20 || params.width > 6000) {
        errors.push('Chiều dài (W) phải từ 20 đến 6000 mm');
      }
      if (!isPosFinite(params.height) || params.height < 20 || params.height > 6000) {
        errors.push('Chiều rộng (H) phải từ 20 đến 6000 mm');
      }
      if (!isNonNegFinite(params.cornerRadius) || (params.cornerRadius > 0 && params.cornerRadius >= Math.min(params.width, params.height) / 2 - 0.5)) {
        errors.push('Bán kính bo góc (R) quá lớn');
      }
      if (!Number.isInteger(params.rows) || params.rows < 1 || params.rows > 20) {
        errors.push('Số hàng lỗ (M) phải là số nguyên từ 1 đến 20');
      }
      if (!Number.isInteger(params.cols) || params.cols < 1 || params.cols > 20) {
        errors.push('Số cột lỗ (N) phải là số nguyên từ 1 đến 20');
      }
      if (params.rows * params.cols > 200) {
        errors.push('Tổng số lỗ lưới tối đa 200 lỗ để đảm bảo hiệu năng nesting');
      }
      if (!isPosFinite(params.holeDiameter) || params.holeDiameter < 2) {
        errors.push('Đường kính lỗ phải ≥ 2 mm');
      }
      const r = params.holeDiameter / 2;
      if (!isPosFinite(params.marginX) || params.marginX - r < MIN_WALL_MM) {
        errors.push(`Lề mép X phải ≥ ${(r + MIN_WALL_MM).toFixed(1)} mm`);
      }
      if (!isPosFinite(params.marginY) || params.marginY - r < MIN_WALL_MM) {
        errors.push(`Lề mép Y phải ≥ ${(r + MIN_WALL_MM).toFixed(1)} mm`);
      }
      if (params.cols > 1) {
        const pitchX = (params.width - 2 * params.marginX) / (params.cols - 1);
        if (pitchX <= params.holeDiameter + MIN_WALL_MM) {
          errors.push('Các cột lỗ đang quá sát hoặc chồng nhau theo phương X');
        }
      } else if (params.width < params.holeDiameter + MIN_WALL_MM * 2) {
        errors.push('Chiều dài tấm quá nhỏ so với đường kính lỗ');
      }
      if (params.rows > 1) {
        const pitchY = (params.height - 2 * params.marginY) / (params.rows - 1);
        if (pitchY <= params.holeDiameter + MIN_WALL_MM) {
          errors.push('Các hàng lỗ đang quá sát hoặc chồng nhau theo phương Y');
        }
      } else if (params.height < params.holeDiameter + MIN_WALL_MM * 2) {
        errors.push('Chiều rộng tấm quá nhỏ so với đường kính lỗ');
      }
      break;
    }

    case 'frame_cutout': {
      if (!isPosFinite(params.width) || params.width < 30 || params.width > 6000) {
        errors.push('Chiều dài ngoài (W) phải từ 30 đến 6000 mm');
      }
      if (!isPosFinite(params.height) || params.height < 30 || params.height > 6000) {
        errors.push('Chiều rộng ngoài (H) phải từ 30 đến 6000 mm');
      }
      if (!isPosFinite(params.cutoutWidth) || !isPosFinite(params.cutoutHeight)) {
        errors.push('Kích thước khoét lõi phải > 0');
      }
      const wallX = (params.width - params.cutoutWidth) / 2;
      const wallY = (params.height - params.cutoutHeight) / 2;
      if (wallX < 4) errors.push('Bản rộng viền trái/phải phải ≥ 4 mm');
      if (wallY < 4) errors.push('Bản rộng viền trên/dưới phải ≥ 4 mm');
      if (!isNonNegFinite(params.outerRadius) || (params.outerRadius > 0 && params.outerRadius >= Math.min(params.width, params.height) / 2 - 0.5)) {
        errors.push('Bo góc ngoài quá lớn');
      }
      if (!isNonNegFinite(params.cutoutRadius) || (params.cutoutRadius > 0 && params.cutoutRadius >= Math.min(params.cutoutWidth, params.cutoutHeight) / 2 - 0.5)) {
        errors.push('Bo góc lỗ khoét quá lớn');
      }
      if (!isNonNegFinite(params.mountHoleDiameter)) {
        errors.push('Đường kính lỗ bắt góc không hợp lệ');
      } else if (params.mountHoleDiameter > 0) {
        const hr = params.mountHoleDiameter / 2;
        if (params.mountHoleDiameter < 2) errors.push('Đường kính lỗ bắt góc phải ≥ 2 mm');
        if (!isPosFinite(params.mountHoleMargin) || params.mountHoleMargin - hr < MIN_WALL_MM) {
          errors.push(`Khoảng cách tâm lỗ góc cách mép phải ≥ ${(hr + MIN_WALL_MM).toFixed(1)} mm`);
        }
        // Check hole does not intersect inner cutout box
        const holeInsideCutoutX = params.mountHoleMargin + hr + MIN_WALL_MM > wallX;
        const holeInsideCutoutY = params.mountHoleMargin + hr + MIN_WALL_MM > wallY;
        if (holeInsideCutoutX && holeInsideCutoutY) {
          errors.push('4 lỗ bắt góc đang chạm vào ô khoét lõi bên trong');
        }
      }
      break;
    }

    case 'l_bracket': {
      if (!isPosFinite(params.width) || params.width < 20 || params.width > 6000) {
        errors.push('Chiều dài (W) phải từ 20 đến 6000 mm');
      }
      if (!isPosFinite(params.height) || params.height < 20 || params.height > 6000) {
        errors.push('Chiều cao (H) phải từ 20 đến 6000 mm');
      }
      if (!isPosFinite(params.legWidthX) || params.legWidthX < 8 || params.legWidthX > params.width - 8) {
        errors.push('Bản rộng cánh đứng (A) phải từ 8 mm đến nhỏ hơn W - 8 mm');
      }
      if (!isPosFinite(params.legHeightY) || params.legHeightY < 8 || params.legHeightY > params.height - 8) {
        errors.push('Bản rộng cánh ngang (B) phải từ 8 mm đến nhỏ hơn H - 8 mm');
      }
      if (!isNonNegFinite(params.innerFilletRadius)) {
        errors.push('Bán kính bo góc trong không hợp lệ');
      } else if (
        params.innerFilletRadius > 0 &&
        params.innerFilletRadius > Math.min(params.width - params.legWidthX, params.height - params.legHeightY) - 1
      ) {
        errors.push('Bán kính bo góc trong vượt quá khoảng trống hai cánh');
      }
      if (params.holeCount > 0) {
        if (!isPosFinite(params.holeDiameter) || params.holeDiameter < 2) {
          errors.push('Đường kính lỗ bắt vít phải ≥ 2 mm');
        } else if (params.holeDiameter >= Math.min(params.legWidthX, params.legHeightY) - MIN_WALL_MM * 2) {
          errors.push('Đường kính lỗ quá lớn so với bản rộng cánh chữ L');
        }
      }
      break;
    }

    case 't_plate': {
      if (!isPosFinite(params.width) || params.width < 30 || params.width > 6000) {
        errors.push('Chiều rộng cánh ngang (W) phải từ 30 đến 6000 mm');
      }
      if (!isPosFinite(params.height) || params.height < 30 || params.height > 6000) {
        errors.push('Tổng chiều cao (H) phải từ 30 đến 6000 mm');
      }
      if (!isPosFinite(params.stemWidth) || params.stemWidth < 10 || params.stemWidth > params.width - 16) {
        errors.push('Bề rộng chân đứng phải từ 10 mm đến nhỏ hơn W - 16 mm');
      }
      if (!isPosFinite(params.topBarHeight) || params.topBarHeight < 10 || params.topBarHeight > params.height - 10) {
        errors.push('Bề rộng thanh ngang phải từ 10 mm đến nhỏ hơn H - 10 mm');
      }
      const sideSpace = (params.width - params.stemWidth) / 2;
      const stemLen = params.height - params.topBarHeight;
      if (!isNonNegFinite(params.innerFilletRadius) || (params.innerFilletRadius > 0 && params.innerFilletRadius > Math.min(sideSpace, stemLen) - 1)) {
        errors.push('Bo góc trong vượt quá chiều dài vai/chân chữ T');
      }
      if (params.includeHoles) {
        if (!isPosFinite(params.holeDiameter) || params.holeDiameter < 2) {
          errors.push('Đường kính lỗ phải ≥ 2 mm');
        } else {
          const minBand = Math.min(params.stemWidth, params.topBarHeight, sideSpace, stemLen);
          if (params.holeDiameter >= minBand - MIN_WALL_MM * 2) {
            errors.push('Đường kính lỗ quá lớn so với bản rộng cánh/chân chữ T');
          }
        }
      }
      break;
    }

    case 'u_plate': {
      if (!isPosFinite(params.width) || params.width < 30 || params.width > 6000) {
        errors.push('Tổng chiều rộng (W) phải từ 30 đến 6000 mm');
      }
      if (!isPosFinite(params.height) || params.height < 30 || params.height > 6000) {
        errors.push('Tổng chiều cao (H) phải từ 30 đến 6000 mm');
      }
      if (!isPosFinite(params.legWidth) || params.legWidth < 8 || params.legWidth * 2 > params.width - 10) {
        errors.push('Bản rộng mỗi cánh đứng phải từ 8 mm và 2 × cánh < W - 10 mm');
      }
      if (!isPosFinite(params.baseHeight) || params.baseHeight < 8 || params.baseHeight > params.height - 10) {
        errors.push('Bản rộng đáy chữ U phải từ 8 mm đến nhỏ hơn H - 10 mm');
      }
      const slotW = params.width - 2 * params.legWidth;
      const slotH = params.height - params.baseHeight;
      if (!isNonNegFinite(params.innerFilletRadius) || (params.innerFilletRadius > 0 && params.innerFilletRadius > Math.min(slotW / 2 - 0.5, slotH - 1))) {
        errors.push('Bo góc trong vượt quá khe chữ U');
      }
      if (params.includeHoles) {
        if (!isPosFinite(params.holeDiameter) || params.holeDiameter < 2) {
          errors.push('Đường kính lỗ phải ≥ 2 mm');
        } else if (params.holeDiameter >= Math.min(params.legWidth, slotH) - MIN_WALL_MM * 2) {
          errors.push('Đường kính lỗ quá lớn so với bản rộng cánh đứng');
        }
      }
      break;
    }

    case 'trapezoid_plate': {
      if (!isPosFinite(params.bottomWidth) || params.bottomWidth < 15 || params.bottomWidth > 6000) {
        errors.push('Đáy dưới (W1) phải từ 15 đến 6000 mm');
      }
      if (!isPosFinite(params.topWidth) || params.topWidth < 10 || params.topWidth > 6000) {
        errors.push('Đáy trên (W2) phải từ 10 đến 6000 mm');
      }
      if (!isPosFinite(params.height) || params.height < 15 || params.height > 6000) {
        errors.push('Chiều cao (H) phải từ 15 đến 6000 mm');
      }
      if (params.holeCount > 0) {
        const midW = (params.bottomWidth + params.topWidth) / 2;
        if (!isPosFinite(params.holeDiameter) || params.holeDiameter < 2) {
          errors.push('Đường kính lỗ phải ≥ 2 mm');
        } else if (
          params.holeDiameter >= params.height - MIN_WALL_MM * 4 ||
          params.holeDiameter * 2.5 >= midW - MIN_WALL_MM * 4
        ) {
          errors.push('Đường kính lỗ quá lớn so với kích thước hình thang');
        }
      }
      break;
    }

    case 'flange': {
      if (!isPosFinite(params.outerDiameter) || params.outerDiameter < 15 || params.outerDiameter > 4000) {
        errors.push('Đường kính ngoài (OD) phải từ 15 đến 4000 mm');
      }
      if (!isNonNegFinite(params.innerDiameter)) {
        errors.push('Đường kính lỗ trong (ID) không hợp lệ');
      } else if (params.innerDiameter > 0) {
        if (params.innerDiameter < 2) {
          errors.push('Đường kính lỗ trong (ID) phải ≥ 2 mm hoặc bằng 0');
        }
        if (params.innerDiameter >= params.outerDiameter - MIN_WALL_MM * 2) {
          errors.push('Đường kính trong (ID) phải nhỏ hơn đường kính ngoài (OD) ít nhất 3 mm');
        }
      }
      if (!Number.isInteger(params.boltCount) || params.boltCount < 0 || params.boltCount > 36) {
        errors.push('Số lỗ bu-lông phải là số nguyên từ 0 đến 36');
      }
      if (params.boltCount > 0) {
        if (!isPosFinite(params.boltHoleDiameter) || params.boltHoleDiameter < 2) {
          errors.push('Đường kính lỗ bu-lông phải ≥ 2 mm');
        }
        if (!isPosFinite(params.boltCircleDiameter)) {
          errors.push('Đường kính vòng chia lỗ (PCD) không hợp lệ');
        }
        const halfPcd = params.boltCircleDiameter / 2;
        const boltR = params.boltHoleDiameter / 2;
        if (halfPcd + boltR > params.outerDiameter / 2 - MIN_WALL_MM) {
          errors.push('Vòng lỗ bu-lông (PCD) quá lớn — lỗ chạm ra mép ngoài OD');
        }
        if (params.innerDiameter > 0 && halfPcd - boltR < params.innerDiameter / 2 + MIN_WALL_MM) {
          errors.push('Vòng lỗ bu-lông (PCD) quá nhỏ — lỗ chạm vào mép lỗ trong ID');
        }
        if (params.boltCount >= 2) {
          const chord = params.boltCircleDiameter * Math.sin(Math.PI / params.boltCount);
          if (chord <= params.boltHoleDiameter + MIN_WALL_MM) {
            errors.push('Các lỗ bu-lông trên vòng chia đang quá sát hoặc chồng nhau');
          }
        }
      }
      break;
    }

    case 'square_flange': {
      if (!isPosFinite(params.size) || params.size < 25 || params.size > 4000) {
        errors.push('Cạnh mặt bích vuông phải từ 25 đến 4000 mm');
      }
      if (!isNonNegFinite(params.cornerRadius) || (params.cornerRadius > 0 && params.cornerRadius >= params.size / 2 - 1)) {
        errors.push('Bo góc (R) quá lớn');
      }
      if (!isNonNegFinite(params.innerDiameter) || (params.innerDiameter > 0 && params.innerDiameter >= params.size - MIN_WALL_MM * 4)) {
        errors.push('Đường kính lỗ tâm (ID) quá lớn so với cạnh vuông');
      }
      const count = params.boltPattern === '4_corner' ? 4 : params.boltCount;
      if (count > 0) {
        if (!Number.isInteger(count) || count > 24) errors.push('Số lỗ bu-lông phải từ 0 đến 24');
        if (!isPosFinite(params.boltHoleDiameter) || params.boltHoleDiameter < 2) {
          errors.push('Đường kính lỗ bu-lông phải ≥ 2 mm');
        }
        const br = params.boltHoleDiameter / 2;
        if (params.boltPattern === '4_corner') {
          const halfSpan = params.boltSpan / 2;
          if (!isPosFinite(params.boltSpan) || halfSpan + br > params.size / 2 - MIN_WALL_MM) {
            errors.push('Tâm lỗ góc vượt sát ra mép ngoài tấm vuông');
          }
          const cornerDist = Math.hypot(halfSpan, halfSpan);
          if (params.innerDiameter > 0 && cornerDist - br < params.innerDiameter / 2 + MIN_WALL_MM) {
            errors.push('4 lỗ góc đang chạm vào lỗ tròn tâm');
          }
          if (params.boltSpan <= params.boltHoleDiameter + MIN_WALL_MM) {
            errors.push('Khoảng cách giữa các lỗ góc quá nhỏ');
          }
        } else {
          const halfPcd = params.boltSpan / 2;
          if (!isPosFinite(params.boltSpan) || halfPcd + br > params.size / 2 - MIN_WALL_MM) {
            errors.push('Vòng chia lỗ (PCD) vượt quá cạnh mặt bích vuông');
          }
          if (params.innerDiameter > 0 && halfPcd - br < params.innerDiameter / 2 + MIN_WALL_MM) {
            errors.push('Vòng chia lỗ (PCD) chạm vào lỗ tròn tâm');
          }
          if (count >= 2 && params.boltSpan * Math.sin(Math.PI / count) <= params.boltHoleDiameter + MIN_WALL_MM) {
            errors.push('Các lỗ trên vòng chia đang quá sát nhau');
          }
        }
      }
      break;
    }

    case 'washer': {
      if (!isPosFinite(params.outerDiameter) || params.outerDiameter < 5 || params.outerDiameter > 4000) {
        errors.push('Đường kính ngoài (OD) phải từ 5 đến 4000 mm');
      }
      if (!isNonNegFinite(params.innerDiameter)) {
        errors.push('Đường kính trong (ID) không hợp lệ');
      } else if (params.innerDiameter > 0) {
        if (params.innerDiameter < 2) errors.push('Đường kính lỗ trong (ID) phải ≥ 2 mm hoặc bằng 0');
        if (params.innerDiameter >= params.outerDiameter - MIN_WALL_MM * 2) {
          errors.push('Đường kính trong (ID) phải nhỏ hơn đường kính ngoài (OD) ít nhất 3 mm');
        }
      }
      break;
    }

    case 'sector_ring': {
      if (!isPosFinite(params.outerRadius) || params.outerRadius < 15 || params.outerRadius > 3000) {
        errors.push('Bán kính ngoài (R1) phải từ 15 đến 3000 mm');
      }
      if (!isNonNegFinite(params.innerRadius) || params.innerRadius >= params.outerRadius - 5) {
        errors.push('Bán kính trong (R2) phải nhỏ hơn R1 ít nhất 5 mm');
      }
      if (!isPosFinite(params.sweepAngleDeg) || params.sweepAngleDeg < 15 || params.sweepAngleDeg > 330) {
        errors.push('Góc mở phải từ 15° đến 330°');
      }
      if (!Number.isInteger(params.boltCount) || params.boltCount < 0 || params.boltCount > 24) {
        errors.push('Số lỗ bu-lông phải là số nguyên từ 0 đến 24');
      }
      if (params.boltCount > 0) {
        const ringBand = params.outerRadius - params.innerRadius;
        if (!isPosFinite(params.boltHoleDiameter) || params.boltHoleDiameter < 2) {
          errors.push('Đường kính lỗ phải ≥ 2 mm');
        } else if (params.boltHoleDiameter >= ringBand - MIN_WALL_MM * 2) {
          errors.push('Đường kính lỗ quá lớn so với bản rộng vành (R1 - R2)');
        }
        const midR = (params.outerRadius + params.innerRadius) / 2;
        const stepRad = (params.sweepAngleDeg * Math.PI) / 180 / (params.boltCount + 1);
        if (midR * stepRad < params.boltHoleDiameter + MIN_WALL_MM) {
          errors.push('Các lỗ trên cung đang quá sát nhau hoặc chạm mép cạnh');
        }
      }
      break;
    }

    case 'lifting_lug': {
      if (!isPosFinite(params.baseWidth) || params.baseWidth < 20 || params.baseWidth > 3000) {
        errors.push('Chiều rộng chân đế phải từ 20 đến 3000 mm');
      }
      if (!isPosFinite(params.headRadius) || params.headRadius < 10 || params.headRadius > 1500) {
        errors.push('Bán kính đầu tai phải từ 10 đến 1500 mm');
      }
      if (params.baseWidth < params.headRadius * 2) {
        errors.push('Chiều rộng chân đế phải ≥ 2 × bán kính đầu tai');
      }
      if (!isPosFinite(params.totalHeight) || params.totalHeight < params.headRadius * 2 + 5 || params.totalHeight > 3000) {
        errors.push('Tổng chiều cao phải ≥ 2 × R đầu tai + 5 mm');
      }
      if (!isNonNegFinite(params.holeDiameter)) {
        errors.push('Đường kính lỗ chốt không hợp lệ');
      } else if (params.holeDiameter > 0 && params.holeDiameter >= params.headRadius * 2 - MIN_WALL_MM * 4) {
        errors.push('Đường kính lỗ chốt quá lớn so với bán kính đầu tai');
      }
      break;
    }

    case 'link_strap': {
      if (!isPosFinite(params.centerDistance) || params.centerDistance < 15 || params.centerDistance > 4000) {
        errors.push('Khoảng cách tâm 2 lỗ (L) phải từ 15 đến 4000 mm');
      }
      if (!isPosFinite(params.end1Radius) || params.end1Radius < 6 || !isPosFinite(params.end2Radius) || params.end2Radius < 6) {
        errors.push('Bán kính 2 đầu (R1, R2) phải ≥ 6 mm');
      }
      if (Math.abs(params.end1Radius - params.end2Radius) >= params.centerDistance - 2) {
        errors.push('Chênh lệch bán kính 2 đầu phải nhỏ hơn khoảng cách tâm L');
      }
      if (params.hole1Diameter > 0 && params.hole1Diameter >= params.end1Radius * 2 - MIN_WALL_MM * 2) {
        errors.push('Lỗ đầu 1 quá lớn so với bán kính R1');
      }
      if (params.hole2Diameter > 0 && params.hole2Diameter >= params.end2Radius * 2 - MIN_WALL_MM * 2) {
        errors.push('Lỗ đầu 2 quá lớn so với bán kính R2');
      }
      if (params.hole1Diameter / 2 + params.hole2Diameter / 2 + MIN_WALL_MM >= params.centerDistance) {
        errors.push('2 lỗ đầu đang chạm nhau do khoảng cách tâm quá ngắn');
      }
      break;
    }

    case 'slotted_plate': {
      if (!isPosFinite(params.width) || params.width < 25 || params.width > 6000) {
        errors.push('Chiều dài (W) phải từ 25 đến 6000 mm');
      }
      if (!isPosFinite(params.height) || params.height < 20 || params.height > 6000) {
        errors.push('Chiều rộng (H) phải từ 20 đến 6000 mm');
      }
      if (!isNonNegFinite(params.cornerRadius) || (params.cornerRadius > 0 && params.cornerRadius >= Math.min(params.width, params.height) / 2 - 0.5)) {
        errors.push('Bo góc (R) quá lớn');
      }
      if (!isPosFinite(params.slotWidth) || params.slotWidth < 3) {
        errors.push('Bề rộng rãnh phải ≥ 3 mm');
      }
      if (!isPosFinite(params.slotLength) || params.slotLength < params.slotWidth) {
        errors.push('Tổng chiều dài rãnh phải ≥ bề rộng rãnh');
      }
      if (params.slotWidth >= params.height - MIN_WALL_MM * 4) {
        errors.push('Bề rộng rãnh quá lớn so với chiều rộng tấm H');
      }
      if (params.slotCount === 1) {
        if (params.slotLength >= params.width - MIN_WALL_MM * 4) {
          errors.push('Chiều dài rãnh vượt quá chiều dài tấm W');
        }
      } else {
        if (!isPosFinite(params.slotSpacing) || params.slotSpacing <= params.slotLength + MIN_WALL_MM * 2) {
          errors.push('Khoảng cách tâm 2 rãnh phải lớn hơn chiều dài rãnh + 3 mm');
        }
        if (params.slotSpacing + params.slotLength >= params.width - MIN_WALL_MM * 4) {
          errors.push('2 rãnh trượt vượt quá chiều dài tấm W');
        }
      }
      break;
    }

    case 'gusset_triangle': {
      if (!isPosFinite(params.width) || params.width < 15 || params.width > 6000) {
        errors.push('Cạnh đáy (W) phải từ 15 đến 6000 mm');
      }
      if (!isPosFinite(params.height) || params.height < 15 || params.height > 6000) {
        errors.push('Chiều cao (H) phải từ 15 đến 6000 mm');
      }
      if (!isNonNegFinite(params.cornerChamfer)) {
        errors.push('Kích thước vát góc hàn không hợp lệ');
      } else if (params.cornerChamfer > Math.min(params.width, params.height) * 0.45) {
        errors.push('Độ vát góc vuông phải ≤ 45% cạnh ngắn nhất');
      }
      break;
    }

    case 'gusset_chamfered': {
      if (!isPosFinite(params.width) || params.width < 25 || params.width > 6000) {
        errors.push('Cạnh đáy (W) phải từ 25 đến 6000 mm');
      }
      if (!isPosFinite(params.height) || params.height < 25 || params.height > 6000) {
        errors.push('Chiều cao (H) phải từ 25 đến 6000 mm');
      }
      if (!isNonNegFinite(params.cornerChamfer) || params.cornerChamfer > Math.min(params.width, params.height) * 0.35) {
        errors.push('Vát góc hàn phải ≤ 35% cạnh ngắn nhất');
      }
      if (!isNonNegFinite(params.tipFlatX) || params.tipFlatX > params.height * 0.45) {
        errors.push('Đầu tù cạnh X phải ≤ 45% chiều cao H');
      }
      if (!isNonNegFinite(params.tipFlatY) || params.tipFlatY > params.width * 0.45) {
        errors.push('Đầu tù cạnh Y phải ≤ 45% cạnh đáy W');
      }
      if (!isNonNegFinite(params.lightenHoleDiameter)) {
        errors.push('Lỗ giảm khối lượng không hợp lệ');
      } else if (params.lightenHoleDiameter > 0) {
        // Compute inradius check at centroid (W/3, H/3)
        const r = params.lightenHoleDiameter / 2;
        const cx = params.width / 3;
        const cy = params.height / 3;
        const distToChamfer = (cx + cy - params.cornerChamfer) / Math.SQRT2;
        const dx = params.width - params.tipFlatY;
        const dy = params.height - params.tipFlatX;
        const distToHyp =
          Math.abs((params.height - params.tipFlatX) * (cx - params.width) + (params.width - params.tipFlatY) * (cy - params.tipFlatX)) /
          Math.hypot(dx, dy);
        const clearance = Math.min(cx, cy, distToChamfer, distToHyp);
        if (r > clearance - MIN_WALL_MM * 2) {
          errors.push('Lỗ giảm khối lượng quá lớn — chạm mép ke tăng cứng');
        }
      }
      break;
    }

    case 'regular_polygon': {
      if (!Number.isInteger(params.sides) || params.sides < 3 || params.sides > 12) {
        errors.push('Số cạnh phải là số nguyên từ 3 đến 12');
      }
      if (!isPosFinite(params.outerDiameter) || params.outerDiameter < 15 || params.outerDiameter > 4000) {
        errors.push('Đường kính ngoại tiếp (OD) phải từ 15 đến 4000 mm');
      }
      const inRadius = (params.outerDiameter / 2) * Math.cos(Math.PI / Math.max(3, params.sides));
      if (!isNonNegFinite(params.innerDiameter) || (params.innerDiameter > 0 && params.innerDiameter / 2 > inRadius - MIN_WALL_MM * 2)) {
        errors.push('Lỗ tâm quá lớn so với đường tròn nội tiếp đa giác');
      }
      if (!Number.isInteger(params.boltCount) || params.boltCount < 0 || params.boltCount > 24) {
        errors.push('Số lỗ bu-lông phải từ 0 đến 24');
      }
      if (params.boltCount > 0) {
        const br = params.boltHoleDiameter / 2;
        if (!isPosFinite(params.boltHoleDiameter) || params.boltHoleDiameter < 2) {
          errors.push('Đường kính lỗ bu-lông phải ≥ 2 mm');
        }
        if (params.boltCircleDiameter / 2 + br > inRadius - MIN_WALL_MM) {
          errors.push('Vòng chia lỗ (PCD) vượt ra sát mép đa giác');
        }
        if (params.innerDiameter > 0 && params.boltCircleDiameter / 2 - br < params.innerDiameter / 2 + MIN_WALL_MM) {
          errors.push('Vòng chia lỗ (PCD) chạm vào lỗ tâm');
        }
        if (params.boltCount >= 2 && params.boltCircleDiameter * Math.sin(Math.PI / params.boltCount) <= params.boltHoleDiameter + MIN_WALL_MM) {
          errors.push('Các lỗ bu-lông quá sát nhau');
        }
      }
      break;
    }

    case 'motor_mount': {
      if (!isPosFinite(params.plateSize) || params.plateSize < 25 || params.plateSize > 2000) {
        errors.push('Kích thước tấm lắp phải từ 25 đến 2000 mm');
      }
      if (!isNonNegFinite(params.cornerRadius) || (params.cornerRadius > 0 && params.cornerRadius >= params.plateSize / 2 - 1)) {
        errors.push('Bo góc (R) quá lớn');
      }
      if (!isPosFinite(params.centerBoreDiameter) || params.centerBoreDiameter >= params.plateSize - MIN_WALL_MM * 2) {
        errors.push('Đường kính lỗ định tâm không hợp lệ');
      }
      const halfP = params.mountPitch / 2;
      const hr = params.mountHoleDiameter / 2;
      const halfSlot = (params.slotTravel || 0) / 2;
      if (!isPosFinite(params.mountHoleDiameter) || params.mountHoleDiameter < 2) {
        errors.push('Đường kính 4 lỗ bắt motor phải ≥ 2 mm');
      }
      if (!isPosFinite(params.mountPitch) || halfP + halfSlot + hr > params.plateSize / 2 - MIN_WALL_MM) {
        errors.push('Khoảng cách 4 lỗ bắt motor (kèm rãnh chỉnh) vượt ra mép tấm');
      }
      const innerCornerDist = Math.hypot(Math.max(0, halfP - halfSlot), halfP);
      if (innerCornerDist - hr < params.centerBoreDiameter / 2 + MIN_WALL_MM) {
        errors.push('4 lỗ bắt motor chạm vào lỗ tròn định tâm ở giữa');
      }
      break;
    }

    case 'box_pan_flat': {
      if (!isPosFinite(params.outerLength) || params.outerLength < 20 || params.outerLength > 3000) {
        errors.push('Chiều dài hộp (L) phải từ 20 đến 3000 mm');
      }
      if (!isPosFinite(params.outerWidth) || params.outerWidth < 20 || params.outerWidth > 3000) {
        errors.push('Chiều rộng hộp (W) phải từ 20 đến 3000 mm');
      }
      if (!isPosFinite(params.flangeHeight) || params.flangeHeight < 8 || params.flangeHeight > 1000) {
        errors.push('Chiều cao thành gập (H) phải từ 8 đến 1000 mm');
      }
      if (!isPosFinite(params.thickness) || params.thickness < 0.4 || params.thickness > 16) {
        errors.push('Độ dày tôn (T) phải từ 0.4 đến 16 mm');
      }
      if (!Number.isFinite(params.kFactor) || params.kFactor < 0.2 || params.kFactor > 0.6) {
        errors.push('Hệ số K phải trong khoảng 0.20 – 0.60');
      }
      if (!isNonNegFinite(params.reliefGap) || params.reliefGap > 20) {
        errors.push('Khe hở thoát góc chấn phải từ 0 đến 20 mm');
      }
      const { bendDeduction } = computeBendDeduction90(params.thickness, params.kFactor);
      const flatF = params.flangeHeight - bendDeduction / 2;
      if (flatF <= 3) errors.push('Chiều cao thành gập quá nhỏ so với độ dày tôn');
      const flatL = params.outerLength + 2 * params.flangeHeight - 2 * bendDeduction;
      const flatW = params.outerWidth + 2 * params.flangeHeight - 2 * bendDeduction;
      if (flatL - 2 * (flatF + params.reliefGap) < 10 || flatW - 2 * (flatF + params.reliefGap) < 10) {
        errors.push('Khe thoát góc lớn hơn bề rộng mặt đáy');
      }
      break;
    }

    case 'u_channel_flat': {
      if (!isPosFinite(params.length) || params.length < 20 || params.length > 6000) {
        errors.push('Chiều dài máng phải từ 20 đến 6000 mm');
      }
      if (!isPosFinite(params.webWidth) || params.webWidth < 15 || params.webWidth > 2000) {
        errors.push('Bề rộng đáy U phải từ 15 đến 2000 mm');
      }
      if (!isPosFinite(params.flangeHeight) || params.flangeHeight < 8 || params.flangeHeight > 1000) {
        errors.push('Chiều cao 2 thành U phải từ 8 đến 1000 mm');
      }
      if (!isPosFinite(params.thickness) || params.thickness < 0.4 || params.thickness > 16) {
        errors.push('Độ dày tôn (T) phải từ 0.4 đến 16 mm');
      }
      if (!Number.isFinite(params.kFactor) || params.kFactor < 0.2 || params.kFactor > 0.6) {
        errors.push('Hệ số K phải trong khoảng 0.20 – 0.60');
      }
      if (!Number.isInteger(params.holeCount) || params.holeCount < 0 || params.holeCount > 20) {
        errors.push('Số lỗ dọc đáy phải từ 0 đến 20');
      }
      if (params.holeCount > 0) {
        if (!isPosFinite(params.holeDiameter) || params.holeDiameter < 2) {
          errors.push('Đường kính lỗ phải ≥ 2 mm');
        } else if (params.holeDiameter >= params.webWidth - params.thickness * 4 - MIN_WALL_MM * 2) {
          errors.push('Đường kính lỗ quá lớn so với bề rộng đáy chữ U');
        }
        const pitch = params.length / (params.holeCount + 1);
        if (pitch <= params.holeDiameter + MIN_WALL_MM) {
          errors.push('Các lỗ dọc đáy đang quá sát nhau');
        }
      }
      break;
    }

    case 'cone_flat': {
      if (!isPosFinite(params.bottomDiameter) || params.bottomDiameter < 20 || params.bottomDiameter > 4000) {
        errors.push('Đường kính đáy lớn (D) phải từ 20 đến 4000 mm');
      }
      if (!isPosFinite(params.topDiameter) || params.topDiameter < 5 || params.topDiameter >= params.bottomDiameter - 4) {
        errors.push('Đường kính miệng nhỏ (d) phải ≥ 5 mm và nhỏ hơn D ít nhất 4 mm');
      }
      if (!isPosFinite(params.verticalHeight) || params.verticalHeight < 5 || params.verticalHeight > 3000) {
        errors.push('Chiều cao côn (H) phải từ 5 đến 3000 mm');
      }
      if (errors.length === 0) {
        const Rb = params.bottomDiameter / 2;
        const Rt = params.topDiameter / 2;
        const slant = Math.hypot(params.verticalHeight, Rb - Rt);
        const rOut = (Rb * slant) / (Rb - Rt);
        const sweepDeg = ((TAU * Rb) / rOut) * (180 / Math.PI);
        if (sweepDeg > 350) {
          errors.push(`Phễu quá dẹt (góc triển khai ${sweepDeg.toFixed(1)}° > 350°) — cần tăng chiều cao H hoặc cắt làm 2 mảnh`);
        }
        if (rOut > 10000) {
          errors.push('Côn quá gần hình trụ thẳng (bán kính triển khai > 10 m)');
        }
      }
      break;
    }

    case 'spur_gear': {
      if (!Number.isInteger(params.teeth) || params.teeth < 8 || params.teeth > 60) {
        errors.push('Số răng (Z) phải là số nguyên từ 8 đến 60');
      }
      if (!isPosFinite(params.moduleMm) || params.moduleMm < 1 || params.moduleMm > 25) {
        errors.push('Mô-đun (M) phải từ 1 đến 25 mm');
      }
      if (!isPosFinite(params.pressureAngleDeg) || params.pressureAngleDeg < 14.5 || params.pressureAngleDeg > 25) {
        errors.push('Góc ăn khớp (α) phải từ 14.5° đến 25° (chuẩn 20°)');
      }
      const rootR = (params.moduleMm * params.teeth) / 2 - 1.25 * params.moduleMm;
      if (rootR < 4) errors.push('Đường kính chân răng quá nhỏ — cần tăng Z hoặc mô-đun M');
      validateBoreAndKeyway(params.boreDiameter, params.keywayWidth, params.keywayDepth, rootR, errors);
      break;
    }

    case 'sprocket': {
      if (!Number.isInteger(params.teeth) || params.teeth < 8 || params.teeth > 60) {
        errors.push('Số răng (Z) phải là số nguyên từ 8 đến 60');
      }
      if (!isPosFinite(params.pitchMm) || params.pitchMm < 6 || params.pitchMm > 50.8) {
        errors.push('Bước xích (P) phải từ 6 đến 50.8 mm');
      }
      if (!isPosFinite(params.rollerDiameter) || params.rollerDiameter < 3 || params.rollerDiameter >= params.pitchMm * 0.72) {
        errors.push('Đường kính con lăn phải từ 3 mm đến < 72% bước xích');
      }
      if (errors.length === 0) {
        const pitchR = params.pitchMm / (2 * Math.sin(Math.PI / params.teeth));
        const rootR = pitchR - 0.505 * params.rollerDiameter;
        validateBoreAndKeyway(params.boreDiameter, params.keywayWidth, params.keywayDepth, rootR, errors);
      }
      break;
    }

    case 'nameplate': {
      if (!isPosFinite(params.width) || params.width < 20 || params.width > 2000) {
        errors.push('Chiều dài tem (W) phải từ 20 đến 2000 mm');
      }
      if (!isPosFinite(params.height) || params.height < 12 || params.height > 1000) {
        errors.push('Chiều rộng tem (H) phải từ 12 đến 1000 mm');
      }
      if (!isNonNegFinite(params.cornerRadius) || (params.cornerRadius > 0 && params.cornerRadius >= Math.min(params.width, params.height) / 2 - 0.5)) {
        errors.push('Bo góc (R) quá lớn');
      }
      if (!isPosFinite(params.holeDiameter) || params.holeDiameter < 2) {
        errors.push('Đường kính lỗ treo phải ≥ 2 mm');
      }
      const r = params.holeDiameter / 2;
      if (!isPosFinite(params.holeMargin) || params.holeMargin - r < MIN_WALL_MM) {
        errors.push(`Khoảng cách tâm lỗ cách mép phải ≥ ${(r + MIN_WALL_MM).toFixed(1)} mm`);
      }
      if (params.holeLayout === '4_corners') {
        if (params.width - 2 * params.holeMargin <= params.holeDiameter + MIN_WALL_MM ||
            params.height - 2 * params.holeMargin <= params.holeDiameter + MIN_WALL_MM) {
          errors.push('4 lỗ góc đang quá sát nhau');
        }
      } else if (params.holeLayout === '2_sides') {
        if (params.width - 2 * params.holeMargin <= params.holeDiameter + MIN_WALL_MM) {
          errors.push('2 lỗ hai bên đang quá sát nhau');
        }
      } else if (params.height < params.holeMargin + r + MIN_WALL_MM) {
        errors.push('Lỗ treo vượt ra ngoài chiều cao tem');
      }
      break;
    }
  }

  return { valid: errors.length === 0, errors };
}

// ============================================================================
// Geometry Generation for all 25 Templates
// ============================================================================

export function generateParametricPart(params: ParametricPartParams): ParametricPartResult {
  const validation = validateParametricPart(params);
  if (!validation.valid) {
    throw new Error(validation.errors[0]);
  }

  const rawEntities: CADEntity[] = [];
  const rawGuides: PreviewGuide[] = [];
  let perimeterMm = 0;
  let areaMm2 = 0;
  let holeCount = 0;
  let flatInfo: string | undefined;

  switch (params.kind) {
    case 'rectangle': {
      const rect = buildRectContour(
        0,
        0,
        params.width,
        params.height,
        params.cornerRadius,
        params.cornerChamfer ?? 0,
        'rect'
      );
      rawEntities.push(...rect.entities);
      perimeterMm = rect.perimeterMm;
      areaMm2 = rect.areaMm2;
      break;
    }

    case 'base_plate': {
      const rect = buildRectContour(0, 0, params.width, params.height, params.cornerRadius, 0, 'bp');
      rawEntities.push(...rect.entities);
      perimeterMm = rect.perimeterMm;
      areaMm2 = rect.areaMm2;

      const r = params.holeDiameter / 2;
      const centers: [number, number][] = [
        [params.edgeOffsetX, params.edgeOffsetY],
        [params.width - params.edgeOffsetX, params.edgeOffsetY],
        [params.width - params.edgeOffsetX, params.height - params.edgeOffsetY],
        [params.edgeOffsetX, params.height - params.edgeOffsetY],
      ];
      centers.forEach(([cx, cy], idx) => {
        rawEntities.push(makeCircle(`bp:h${idx + 1}`, cx, cy, r));
        perimeterMm += Math.PI * params.holeDiameter;
        areaMm2 -= Math.PI * r * r;
        holeCount += 1;
      });
      if (params.centerHoleDiameter > EPS) {
        const cr = params.centerHoleDiameter / 2;
        rawEntities.push(makeCircle('bp:hc', params.width / 2, params.height / 2, cr));
        perimeterMm += Math.PI * params.centerHoleDiameter;
        areaMm2 -= Math.PI * cr * cr;
        holeCount += 1;
      }
      break;
    }

    case 'grid_plate': {
      const rect = buildRectContour(0, 0, params.width, params.height, params.cornerRadius, 0, 'gp');
      rawEntities.push(...rect.entities);
      perimeterMm = rect.perimeterMm;
      areaMm2 = rect.areaMm2;

      const r = params.holeDiameter / 2;
      let idx = 0;
      for (let row = 0; row < params.rows; row++) {
        const cy =
          params.rows === 1
            ? params.height / 2
            : params.marginY + (row * (params.height - 2 * params.marginY)) / (params.rows - 1);
        for (let col = 0; col < params.cols; col++) {
          const cx =
            params.cols === 1
              ? params.width / 2
              : params.marginX + (col * (params.width - 2 * params.marginX)) / (params.cols - 1);
          idx += 1;
          rawEntities.push(makeCircle(`gp:h${idx}`, cx, cy, r));
          perimeterMm += Math.PI * params.holeDiameter;
          areaMm2 -= Math.PI * r * r;
          holeCount += 1;
        }
      }
      break;
    }

    case 'frame_cutout': {
      const outer = buildRectContour(0, 0, params.width, params.height, params.outerRadius, 0, 'fr_out');
      rawEntities.push(...outer.entities);
      perimeterMm = outer.perimeterMm;
      areaMm2 = outer.areaMm2;

      const ox = (params.width - params.cutoutWidth) / 2;
      const oy = (params.height - params.cutoutHeight) / 2;
      const inner = buildRectContour(ox, oy, params.cutoutWidth, params.cutoutHeight, params.cutoutRadius, 0, 'fr_in');
      rawEntities.push(...inner.entities);
      perimeterMm += inner.perimeterMm;
      areaMm2 -= inner.areaMm2;
      holeCount += 1;

      if (params.mountHoleDiameter > EPS) {
        const hr = params.mountHoleDiameter / 2;
        const m = params.mountHoleMargin;
        const pts: [number, number][] = [
          [m, m],
          [params.width - m, m],
          [params.width - m, params.height - m],
          [m, params.height - m],
        ];
        pts.forEach(([cx, cy], idx) => {
          rawEntities.push(makeCircle(`fr:m${idx + 1}`, cx, cy, hr));
          perimeterMm += Math.PI * params.mountHoleDiameter;
          areaMm2 -= Math.PI * hr * hr;
          holeCount += 1;
        });
      }
      break;
    }

    case 'l_bracket': {
      const { width: W, height: H, legWidthX: A, legHeightY: B } = params;
      const R = params.innerFilletRadius > EPS ? params.innerFilletRadius : 0;
      rawEntities.push(makeLine('lb:1', 0, 0, W, 0), makeLine('lb:2', W, 0, W, B));
      if (R > 0) {
        rawEntities.push(
          makeLine('lb:3', W, B, A + R, B),
          makeArc('lb:arc', A + R, B + R, R, Math.PI, 1.5 * Math.PI),
          makeLine('lb:4', A, B + R, A, H)
        );
      } else {
        rawEntities.push(makeLine('lb:3', W, B, A, B), makeLine('lb:4', A, B, A, H));
      }
      rawEntities.push(makeLine('lb:5', A, H, 0, H), makeLine('lb:6', 0, H, 0, 0));
      perimeterMm = 2 * (W + H) - (R > 0 ? (2 - Math.PI / 2) * R : 0);
      areaMm2 = W * B + A * (H - B) + (R > 0 ? (1 - Math.PI / 4) * R * R : 0);

      if (params.holeCount > 0 && params.holeDiameter > EPS) {
        const hr = params.holeDiameter / 2;
        const holePoints: [number, number][] = [
          [A + (W - A) / 2, B / 2],
          [A / 2, B + (H - B) / 2],
        ];
        if (params.holeCount === 3) holePoints.push([A / 2, B / 2]);
        holePoints.forEach(([hx, hy], idx) => {
          rawEntities.push(makeCircle(`lb:h${idx + 1}`, hx, hy, hr));
          perimeterMm += Math.PI * params.holeDiameter;
          areaMm2 -= Math.PI * hr * hr;
          holeCount += 1;
        });
      }
      break;
    }

    case 't_plate': {
      const { width: W, height: H, stemWidth: S, topBarHeight: T } = params;
      const R = params.innerFilletRadius > EPS ? params.innerFilletRadius : 0;
      const sx = (W - S) / 2;
      const sy = H - T;

      rawEntities.push(makeLine('tp:bot', sx, 0, sx + S, 0));
      if (R > 0) {
        rawEntities.push(
          makeLine('tp:sr', sx + S, 0, sx + S, sy - R),
          makeArc('tp:fr', sx + S + R, sy - R, R, Math.PI / 2, Math.PI),
          makeLine('tp:wr', sx + S + R, sy, W, sy)
        );
      } else {
        rawEntities.push(makeLine('tp:sr', sx + S, 0, sx + S, sy), makeLine('tp:wr', sx + S, sy, W, sy));
      }
      rawEntities.push(
        makeLine('tp:rr', W, sy, W, H),
        makeLine('tp:top', W, H, 0, H),
        makeLine('tp:ll', 0, H, 0, sy)
      );
      if (R > 0) {
        rawEntities.push(
          makeLine('tp:wl', 0, sy, sx - R, sy),
          makeArc('tp:fl', sx - R, sy - R, R, 0, Math.PI / 2),
          makeLine('tp:sl', sx, sy - R, sx, 0)
        );
      } else {
        rawEntities.push(makeLine('tp:wl', 0, sy, sx, sy), makeLine('tp:sl', sx, sy, sx, 0));
      }

      perimeterMm = 2 * (W + H) - (R > 0 ? 2 * (2 - Math.PI / 2) * R : 0);
      areaMm2 = W * T + S * sy + (R > 0 ? 2 * (1 - Math.PI / 4) * R * R : 0);

      if (params.includeHoles && params.holeDiameter > EPS) {
        const hr = params.holeDiameter / 2;
        const pts: [number, number][] = [
          [sx / 2, sy + T / 2],
          [W - sx / 2, sy + T / 2],
          [W / 2, sy / 2],
        ];
        pts.forEach(([hx, hy], idx) => {
          rawEntities.push(makeCircle(`tp:h${idx + 1}`, hx, hy, hr));
          perimeterMm += Math.PI * params.holeDiameter;
          areaMm2 -= Math.PI * hr * hr;
          holeCount += 1;
        });
      }
      break;
    }

    case 'u_plate': {
      const { width: W, height: H, legWidth: L, baseHeight: B } = params;
      const R = params.innerFilletRadius > EPS ? params.innerFilletRadius : 0;

      rawEntities.push(
        makeLine('up:bot', 0, 0, W, 0),
        makeLine('up:r', W, 0, W, H),
        makeLine('up:tr', W, H, W - L, H)
      );
      if (R > 0) {
        rawEntities.push(
          makeLine('up:ir', W - L, H, W - L, B + R),
          makeArc('up:fr', W - L - R, B + R, R, 1.5 * Math.PI, 0),
          makeLine('up:ib', W - L - R, B, L + R, B),
          makeArc('up:fl', L + R, B + R, R, Math.PI, 1.5 * Math.PI),
          makeLine('up:il', L, B + R, L, H)
        );
      } else {
        rawEntities.push(
          makeLine('up:ir', W - L, H, W - L, B),
          makeLine('up:ib', W - L, B, L, B),
          makeLine('up:il', L, B, L, H)
        );
      }
      rawEntities.push(makeLine('up:tl', L, H, 0, H), makeLine('up:l', 0, H, 0, 0));

      perimeterMm = 2 * W + 4 * H - 2 * B - (R > 0 ? 2 * (2 - Math.PI / 2) * R : 0);
      areaMm2 = W * H - (W - 2 * L) * (H - B) + (R > 0 ? 2 * (1 - Math.PI / 4) * R * R : 0);

      if (params.includeHoles && params.holeDiameter > EPS) {
        const hr = params.holeDiameter / 2;
        const hy = B + (H - B) / 2;
        const pts: [number, number][] = [
          [L / 2, hy],
          [W - L / 2, hy],
        ];
        pts.forEach(([hx, py], idx) => {
          rawEntities.push(makeCircle(`up:h${idx + 1}`, hx, py, hr));
          perimeterMm += Math.PI * params.holeDiameter;
          areaMm2 -= Math.PI * hr * hr;
          holeCount += 1;
        });
      }
      break;
    }

    case 'trapezoid_plate': {
      const { bottomWidth: W1, topWidth: W2, height: H } = params;
      const maxW = Math.max(W1, W2);
      const b1 = (maxW - W1) / 2;
      const t1 = (maxW - W2) / 2;
      const poly = buildClosedPolygonLines(
        [
          [b1, 0],
          [b1 + W1, 0],
          [t1 + W2, H],
          [t1, H],
        ],
        'trap'
      );
      rawEntities.push(...poly.entities);
      perimeterMm = poly.perimeterMm;
      areaMm2 = poly.areaMm2;

      if (params.holeCount === 2 && params.holeDiameter > EPS) {
        const hr = params.holeDiameter / 2;
        const midW = (W1 + W2) / 2;
        const dx = midW * 0.25;
        const pts: [number, number][] = [
          [maxW / 2 - dx, H / 2],
          [maxW / 2 + dx, H / 2],
        ];
        pts.forEach(([hx, hy], idx) => {
          rawEntities.push(makeCircle(`trap:h${idx + 1}`, hx, hy, hr));
          perimeterMm += Math.PI * params.holeDiameter;
          areaMm2 -= Math.PI * hr * hr;
          holeCount += 1;
        });
      }
      break;
    }

    case 'flange': {
      const R = params.outerDiameter / 2;
      rawEntities.push(makeCircle('fl:od', R, R, R));
      perimeterMm += Math.PI * params.outerDiameter;
      areaMm2 += Math.PI * R * R;

      if (params.innerDiameter > EPS) {
        const ri = params.innerDiameter / 2;
        rawEntities.push(makeCircle('fl:id', R, R, ri));
        perimeterMm += Math.PI * params.innerDiameter;
        areaMm2 -= Math.PI * ri * ri;
        holeCount += 1;
      }
      if (params.boltCount > 0) {
        const pcdR = params.boltCircleDiameter / 2;
        const boltR = params.boltHoleDiameter / 2;
        rawGuides.push({ kind: 'circle', style: 'pcd', cx: R, cy: R, r: pcdR });
        for (let i = 0; i < params.boltCount; i++) {
          const rad = ((params.startAngleDeg + (i * 360) / params.boltCount) * Math.PI) / 180;
          rawEntities.push(makeCircle(`fl:b${i + 1}`, R + pcdR * Math.cos(rad), R + pcdR * Math.sin(rad), boltR));
          perimeterMm += Math.PI * params.boltHoleDiameter;
          areaMm2 -= Math.PI * boltR * boltR;
          holeCount += 1;
        }
      }
      break;
    }

    case 'square_flange': {
      const S = params.size;
      const cx = S / 2;
      const cy = S / 2;
      const outer = buildRectContour(0, 0, S, S, params.cornerRadius, 0, 'sqf');
      rawEntities.push(...outer.entities);
      perimeterMm = outer.perimeterMm;
      areaMm2 = outer.areaMm2;

      if (params.innerDiameter > EPS) {
        const ri = params.innerDiameter / 2;
        rawEntities.push(makeCircle('sqf:id', cx, cy, ri));
        perimeterMm += Math.PI * params.innerDiameter;
        areaMm2 -= Math.PI * ri * ri;
        holeCount += 1;
      }
      const br = params.boltHoleDiameter / 2;
      if (params.boltPattern === '4_corner') {
        const hs = params.boltSpan / 2;
        const pts: [number, number][] = [
          [cx - hs, cy - hs],
          [cx + hs, cy - hs],
          [cx + hs, cy + hs],
          [cx - hs, cy + hs],
        ];
        pts.forEach(([hx, hy], idx) => {
          rawEntities.push(makeCircle(`sqf:b${idx + 1}`, hx, hy, br));
          perimeterMm += Math.PI * params.boltHoleDiameter;
          areaMm2 -= Math.PI * br * br;
          holeCount += 1;
        });
      } else if (params.boltCount > 0) {
        const pcdR = params.boltSpan / 2;
        rawGuides.push({ kind: 'circle', style: 'pcd', cx, cy, r: pcdR });
        const startDeg = params.boltCount === 4 ? 45 : 0;
        for (let i = 0; i < params.boltCount; i++) {
          const rad = ((startDeg + (i * 360) / params.boltCount) * Math.PI) / 180;
          rawEntities.push(makeCircle(`sqf:b${i + 1}`, cx + pcdR * Math.cos(rad), cy + pcdR * Math.sin(rad), br));
          perimeterMm += Math.PI * params.boltHoleDiameter;
          areaMm2 -= Math.PI * br * br;
          holeCount += 1;
        }
      }
      break;
    }

    case 'washer': {
      const R = params.outerDiameter / 2;
      rawEntities.push(makeCircle('ws:od', R, R, R));
      perimeterMm += Math.PI * params.outerDiameter;
      areaMm2 += Math.PI * R * R;
      if (params.innerDiameter > EPS) {
        const ri = params.innerDiameter / 2;
        rawEntities.push(makeCircle('ws:id', R, R, ri));
        perimeterMm += Math.PI * params.innerDiameter;
        areaMm2 -= Math.PI * ri * ri;
        holeCount += 1;
      }
      break;
    }

    case 'sector_ring': {
      const R1 = params.outerRadius;
      const R2 = params.innerRadius;
      const sweepRad = (params.sweepAngleDeg * Math.PI) / 180;
      // Center symmetrically around +Y (90°) so arches look natural
      const startA = normAngle(Math.PI / 2 - sweepRad / 2);
      const endA = normAngle(Math.PI / 2 + sweepRad / 2);

      const [oStartX, oStartY] = arcPoint(0, 0, R1, startA);
      const [oEndX, oEndY] = arcPoint(0, 0, R1, endA);

      if (R2 > EPS) {
        const [iStartX, iStartY] = arcPoint(0, 0, R2, startA);
        const [iEndX, iEndY] = arcPoint(0, 0, R2, endA);
        rawEntities.push(
          makeArc('sec:out', 0, 0, R1, startA, endA),
          makeLine('sec:l1', oEndX, oEndY, iEndX, iEndY),
          // Inner arc CCW from startA to endA connects iStart to iEnd cleanly
          makeArc('sec:in', 0, 0, R2, startA, endA),
          makeLine('sec:l2', iStartX, iStartY, oStartX, oStartY)
        );
        perimeterMm = (R1 + R2) * sweepRad + 2 * (R1 - R2);
        areaMm2 = 0.5 * (R1 * R1 - R2 * R2) * sweepRad;
      } else {
        rawEntities.push(
          makeArc('sec:out', 0, 0, R1, startA, endA),
          makeLine('sec:l1', oEndX, oEndY, 0, 0),
          makeLine('sec:l2', 0, 0, oStartX, oStartY)
        );
        perimeterMm = R1 * sweepRad + 2 * R1;
        areaMm2 = 0.5 * R1 * R1 * sweepRad;
      }

      if (params.boltCount > 0 && params.boltHoleDiameter > EPS) {
        const midR = (R1 + R2) / 2;
        const br = params.boltHoleDiameter / 2;
        for (let i = 1; i <= params.boltCount; i++) {
          const phi = Math.PI / 2 - sweepRad / 2 + (i * sweepRad) / (params.boltCount + 1);
          rawEntities.push(makeCircle(`sec:b${i}`, midR * Math.cos(phi), midR * Math.sin(phi), br));
          perimeterMm += Math.PI * params.boltHoleDiameter;
          areaMm2 -= Math.PI * br * br;
          holeCount += 1;
        }
      }
      break;
    }

    case 'lifting_lug': {
      const { baseWidth: W, totalHeight: H, headRadius: R } = params;
      const cx = W / 2;
      const cy = H - R;

      // Exact external tangents from (W,0) and (0,0) to head circle (cx, cy, R)
      const d = Math.hypot(W / 2, cy);
      const alpha = Math.acos(Math.min(1, R / d));
      const thetaR = Math.atan2(-cy, W / 2);
      const thetaL = Math.atan2(-cy, -W / 2);
      const phiR = normAngle(thetaR + alpha);
      const phiL = normAngle(thetaL - alpha);

      const [trx, try_] = arcPoint(cx, cy, R, phiR);
      const [tlx, tly] = arcPoint(cx, cy, R, phiL);

      rawEntities.push(
        makeLine('lug:bot', 0, 0, W, 0),
        makeLine('lug:r', W, 0, trx, try_),
        makeArc('lug:top', cx, cy, R, phiR, phiL),
        makeLine('lug:l', tlx, tly, 0, 0)
      );

      const flankLen = Math.hypot(trx - W, try_);
      const topSweep = normAngle(phiL - phiR);
      perimeterMm = W + 2 * flankLen + R * topSweep;
      // Exact area: bottom triangle (0,0)-(W,0)-C + 2 tangent right triangles + top circular sector
      areaMm2 = 0.5 * W * cy + R * flankLen + 0.5 * R * R * topSweep;

      if (params.holeDiameter > EPS) {
        const hr = params.holeDiameter / 2;
        rawEntities.push(makeCircle('lug:hole', cx, cy, hr));
        perimeterMm += Math.PI * params.holeDiameter;
        areaMm2 -= Math.PI * hr * hr;
        holeCount += 1;
      }
      break;
    }

    case 'link_strap': {
      const { centerDistance: L, end1Radius: R1, end2Radius: R2 } = params;
      // Circle 1 at (0, 0), Circle 2 at (L, 0)
      const beta = Math.acos(Math.max(-1, Math.min(1, (R1 - R2) / L)));
      const a1Start = normAngle(beta);
      const a1End = normAngle(TAU - beta);
      const a2Start = a1End;
      const a2End = a1Start;

      const [p1TopX, p1TopY] = arcPoint(0, 0, R1, a1Start);
      const [p1BotX, p1BotY] = arcPoint(0, 0, R1, a1End);
      const [p2BotX, p2BotY] = arcPoint(L, 0, R2, a2Start);
      const [p2TopX, p2TopY] = arcPoint(L, 0, R2, a2End);

      rawEntities.push(
        makeArc('lnk:a1', 0, 0, R1, a1Start, a1End),
        makeLine('lnk:bot', p1BotX, p1BotY, p2BotX, p2BotY),
        makeArc('lnk:a2', L, 0, R2, a2Start, a2End),
        makeLine('lnk:top', p2TopX, p2TopY, p1TopX, p1TopY)
      );

      const tanLen = Math.hypot(p2TopX - p1TopX, p2TopY - p1TopY);
      const sweep1 = TAU - 2 * beta;
      const sweep2 = 2 * beta;
      perimeterMm = 2 * tanLen + R1 * sweep1 + R2 * sweep2;
      areaMm2 = 0.5 * R1 * R1 * sweep1 + 0.5 * R2 * R2 * sweep2 + (R1 + R2) * tanLen;

      if (params.hole1Diameter > EPS) {
        const hr = params.hole1Diameter / 2;
        rawEntities.push(makeCircle('lnk:h1', 0, 0, hr));
        perimeterMm += Math.PI * params.hole1Diameter;
        areaMm2 -= Math.PI * hr * hr;
        holeCount += 1;
      }
      if (params.hole2Diameter > EPS) {
        const hr = params.hole2Diameter / 2;
        rawEntities.push(makeCircle('lnk:h2', L, 0, hr));
        perimeterMm += Math.PI * params.hole2Diameter;
        areaMm2 -= Math.PI * hr * hr;
        holeCount += 1;
      }
      break;
    }

    case 'slotted_plate': {
      const outer = buildRectContour(0, 0, params.width, params.height, params.cornerRadius, 0, 'slp');
      rawEntities.push(...outer.entities);
      perimeterMm = outer.perimeterMm;
      areaMm2 = outer.areaMm2;

      const slotCenters: [number, number][] =
        params.slotCount === 1
          ? [[params.width / 2, params.height / 2]]
          : [
              [params.width / 2 - params.slotSpacing / 2, params.height / 2],
              [params.width / 2 + params.slotSpacing / 2, params.height / 2],
            ];
      slotCenters.forEach(([sx, sy], idx) => {
        const slot = buildStadiumContour(sx, sy, params.slotLength, params.slotWidth, `slp:s${idx + 1}`, 0);
        rawEntities.push(...slot.entities);
        perimeterMm += slot.perimeterMm;
        areaMm2 -= slot.areaMm2;
        holeCount += 1;
      });
      break;
    }

    case 'gusset_triangle': {
      const { width: W, height: H, cornerChamfer: c } = params;
      const pts: [number, number][] =
        c > EPS
          ? [
              [c, 0],
              [W, 0],
              [0, H],
              [0, c],
            ]
          : [
              [0, 0],
              [W, 0],
              [0, H],
            ];
      const poly = buildClosedPolygonLines(pts, 'gt');
      rawEntities.push(...poly.entities);
      perimeterMm = poly.perimeterMm;
      areaMm2 = poly.areaMm2;
      break;
    }

    case 'gusset_chamfered': {
      const { width: W, height: H, cornerChamfer: c, tipFlatX: tx, tipFlatY: ty } = params;
      const pts: [number, number][] = [];
      if (c > EPS) pts.push([c, 0]);
      else pts.push([0, 0]);
      pts.push([W, 0]);
      if (tx > EPS) pts.push([W, tx]);
      if (ty > EPS) pts.push([ty, H]);
      pts.push([0, H]);
      if (c > EPS) pts.push([0, c]);

      const poly = buildClosedPolygonLines(pts, 'gc');
      rawEntities.push(...poly.entities);
      perimeterMm = poly.perimeterMm;
      areaMm2 = poly.areaMm2;

      if (params.lightenHoleDiameter > EPS) {
        const hr = params.lightenHoleDiameter / 2;
        rawEntities.push(makeCircle('gc:lh', W / 3, H / 3, hr));
        perimeterMm += Math.PI * params.lightenHoleDiameter;
        areaMm2 -= Math.PI * hr * hr;
        holeCount += 1;
      }
      break;
    }

    case 'regular_polygon': {
      const R = params.outerDiameter / 2;
      const pts: [number, number][] = [];
      const startRad = params.sides % 2 === 0 ? Math.PI / params.sides : Math.PI / 2;
      for (let i = 0; i < params.sides; i++) {
        const a = startRad + (i * TAU) / params.sides;
        pts.push([roundCoord(R * Math.cos(a)), roundCoord(R * Math.sin(a))]);
      }
      const poly = buildClosedPolygonLines(pts, 'pg');
      rawEntities.push(...poly.entities);
      perimeterMm = poly.perimeterMm;
      areaMm2 = poly.areaMm2;

      if (params.innerDiameter > EPS) {
        const ri = params.innerDiameter / 2;
        rawEntities.push(makeCircle('pg:id', 0, 0, ri));
        perimeterMm += Math.PI * params.innerDiameter;
        areaMm2 -= Math.PI * ri * ri;
        holeCount += 1;
      }
      if (params.boltCount > 0 && params.boltHoleDiameter > EPS) {
        const pcdR = params.boltCircleDiameter / 2;
        const br = params.boltHoleDiameter / 2;
        rawGuides.push({ kind: 'circle', style: 'pcd', cx: 0, cy: 0, r: pcdR });
        for (let i = 0; i < params.boltCount; i++) {
          const a = (i * TAU) / params.boltCount;
          rawEntities.push(makeCircle(`pg:b${i + 1}`, pcdR * Math.cos(a), pcdR * Math.sin(a), br));
          perimeterMm += Math.PI * params.boltHoleDiameter;
          areaMm2 -= Math.PI * br * br;
          holeCount += 1;
        }
      }
      break;
    }

    case 'motor_mount': {
      const S = params.plateSize;
      const cx = S / 2;
      const cy = S / 2;
      const outer = buildRectContour(0, 0, S, S, params.cornerRadius, 0, 'mm');
      rawEntities.push(...outer.entities);
      perimeterMm = outer.perimeterMm;
      areaMm2 = outer.areaMm2;

      const ri = params.centerBoreDiameter / 2;
      rawEntities.push(makeCircle('mm:bore', cx, cy, ri));
      perimeterMm += Math.PI * params.centerBoreDiameter;
      areaMm2 -= Math.PI * ri * ri;
      holeCount += 1;

      const hp = params.mountPitch / 2;
      const corners: [number, number][] = [
        [cx - hp, cy - hp],
        [cx + hp, cy - hp],
        [cx + hp, cy + hp],
        [cx - hp, cy + hp],
      ];
      corners.forEach(([hx, hy], idx) => {
        if ((params.slotTravel || 0) > EPS) {
          const slot = buildStadiumContour(
            hx,
            hy,
            params.mountHoleDiameter + params.slotTravel,
            params.mountHoleDiameter,
            `mm:s${idx + 1}`,
            0
          );
          rawEntities.push(...slot.entities);
          perimeterMm += slot.perimeterMm;
          areaMm2 -= slot.areaMm2;
        } else {
          const hr = params.mountHoleDiameter / 2;
          rawEntities.push(makeCircle(`mm:h${idx + 1}`, hx, hy, hr));
          perimeterMm += Math.PI * params.mountHoleDiameter;
          areaMm2 -= Math.PI * hr * hr;
        }
        holeCount += 1;
      });
      break;
    }

    case 'box_pan_flat': {
      const { outerLength: L, outerWidth: W, flangeHeight: H, thickness: T, kFactor: K, reliefGap: rel } = params;
      const { bendDeduction: BD } = computeBendDeduction90(T, K);
      const flatL = L + 2 * H - 2 * BD;
      const flatW = W + 2 * H - 2 * BD;
      const bendOff = H - BD / 2;
      const notch = bendOff + rel;

      // Cross-shaped flat blank with 4 crisp rectangular bend-relief cutouts
      const pts: [number, number][] = [
        [notch, 0],
        [flatL - notch, 0],
        [flatL - notch, notch],
        [flatL, notch],
        [flatL, flatW - notch],
        [flatL - notch, flatW - notch],
        [flatL - notch, flatW],
        [notch, flatW],
        [notch, flatW - notch],
        [0, flatW - notch],
        [0, notch],
        [notch, notch],
      ];
      const poly = buildClosedPolygonLines(pts, 'box');
      rawEntities.push(...poly.entities);
      perimeterMm = poly.perimeterMm;
      areaMm2 = poly.areaMm2;

      // Dashed orange bend guides (preview only — NOT in DXF cut contours)
      rawGuides.push(
        { kind: 'line', style: 'bend', x1: bendOff, y1: notch, x2: bendOff, y2: flatW - notch },
        { kind: 'line', style: 'bend', x1: flatL - bendOff, y1: notch, x2: flatL - bendOff, y2: flatW - notch },
        { kind: 'line', style: 'bend', x1: notch, y1: bendOff, x2: flatL - notch, y2: bendOff },
        { kind: 'line', style: 'bend', x1: notch, y1: flatW - bendOff, x2: flatL - notch, y2: flatW - bendOff }
      );
      flatInfo = `Phôi trải phẳng: ${flatL.toFixed(1)} × ${flatW.toFixed(1)} mm (BD = ${BD.toFixed(2)} mm/nếp)`;
      break;
    }

    case 'u_channel_flat': {
      const { length: L, webWidth: W, flangeHeight: H, thickness: T, kFactor: K } = params;
      const { bendDeduction: BD } = computeBendDeduction90(T, K);
      const flatW = W + 2 * H - 2 * BD;
      const bendOff = H - BD / 2;

      const rect = buildRectContour(0, 0, L, flatW, 0, 0, 'uch');
      rawEntities.push(...rect.entities);
      perimeterMm = rect.perimeterMm;
      areaMm2 = rect.areaMm2;

      rawGuides.push(
        { kind: 'line', style: 'bend', x1: 0, y1: bendOff, x2: L, y2: bendOff },
        { kind: 'line', style: 'bend', x1: 0, y1: flatW - bendOff, x2: L, y2: flatW - bendOff }
      );

      if (params.holeCount > 0 && params.holeDiameter > EPS) {
        const hr = params.holeDiameter / 2;
        for (let i = 1; i <= params.holeCount; i++) {
          const hx = (i * L) / (params.holeCount + 1);
          rawEntities.push(makeCircle(`uch:h${i}`, hx, flatW / 2, hr));
          perimeterMm += Math.PI * params.holeDiameter;
          areaMm2 -= Math.PI * hr * hr;
          holeCount += 1;
        }
      }
      flatInfo = `Phôi trải phẳng: ${L.toFixed(1)} × ${flatW.toFixed(1)} mm (BD = ${BD.toFixed(2)} mm/nếp)`;
      break;
    }

    case 'cone_flat': {
      const Rb = params.bottomDiameter / 2;
      const Rt = params.topDiameter / 2;
      const slant = Math.hypot(params.verticalHeight, Rb - Rt);
      const rOut = (Rb * slant) / (Rb - Rt);
      const rIn = (Rt * slant) / (Rb - Rt);
      const sweepRad = (TAU * Rb) / rOut;
      const sweepDeg = (sweepRad * 180) / Math.PI;

      const startA = normAngle(Math.PI / 2 - sweepRad / 2);
      const endA = normAngle(Math.PI / 2 + sweepRad / 2);
      const [oStartX, oStartY] = arcPoint(0, 0, rOut, startA);
      const [oEndX, oEndY] = arcPoint(0, 0, rOut, endA);
      const [iStartX, iStartY] = arcPoint(0, 0, rIn, startA);
      const [iEndX, iEndY] = arcPoint(0, 0, rIn, endA);

      rawEntities.push(
        makeArc('cone:out', 0, 0, rOut, startA, endA),
        makeLine('cone:l1', oEndX, oEndY, iEndX, iEndY),
        makeArc('cone:in', 0, 0, rIn, startA, endA),
        makeLine('cone:l2', iStartX, iStartY, oStartX, oStartY)
      );
      perimeterMm = (rOut + rIn) * sweepRad + 2 * slant;
      areaMm2 = 0.5 * (rOut * rOut - rIn * rIn) * sweepRad;
      flatInfo = `R ngoài = ${rOut.toFixed(1)} mm • R trong = ${rIn.toFixed(1)} mm • Góc = ${sweepDeg.toFixed(1)}°`;
      break;
    }

    case 'spur_gear': {
      const gear = buildInvoluteGearOuter(params.teeth, params.moduleMm, params.pressureAngleDeg, 'gear');
      rawEntities.push(...gear.entities);
      perimeterMm = gear.perimeterMm;
      areaMm2 = gear.areaMm2;
      rawGuides.push({ kind: 'circle', style: 'pitch', cx: 0, cy: 0, r: gear.pitchRadius });

      if (params.boreDiameter > EPS) {
        const bore = buildBoreWithKeyway(0, 0, params.boreDiameter, params.keywayWidth, params.keywayDepth, 'gear');
        rawEntities.push(...bore.entities);
        perimeterMm += bore.perimeterMm;
        areaMm2 -= bore.areaMm2;
        holeCount += 1;
      }
      flatInfo = `Ø đỉnh: ${(gear.outerRadius * 2).toFixed(1)} mm • Ø vòng chia: ${(gear.pitchRadius * 2).toFixed(1)} mm`;
      break;
    }

    case 'sprocket': {
      const spr = buildSprocketOuter(params.teeth, params.pitchMm, params.rollerDiameter, 'spr');
      rawEntities.push(...spr.entities);
      perimeterMm = spr.perimeterMm;
      areaMm2 = spr.areaMm2;
      rawGuides.push({ kind: 'circle', style: 'pitch', cx: 0, cy: 0, r: spr.pitchRadius });

      if (params.boreDiameter > EPS) {
        const bore = buildBoreWithKeyway(0, 0, params.boreDiameter, params.keywayWidth, params.keywayDepth, 'spr');
        rawEntities.push(...bore.entities);
        perimeterMm += bore.perimeterMm;
        areaMm2 -= bore.areaMm2;
        holeCount += 1;
      }
      flatInfo = `Ø ngoài: ${(spr.outerRadius * 2).toFixed(1)} mm • Ø vòng chia: ${(spr.pitchRadius * 2).toFixed(1)} mm`;
      break;
    }

    case 'nameplate': {
      const rect = buildRectContour(0, 0, params.width, params.height, params.cornerRadius, 0, 'np');
      rawEntities.push(...rect.entities);
      perimeterMm = rect.perimeterMm;
      areaMm2 = rect.areaMm2;

      const hr = params.holeDiameter / 2;
      const m = params.holeMargin;
      let holes: [number, number][] = [];
      if (params.holeLayout === '4_corners') {
        holes = [
          [m, m],
          [params.width - m, m],
          [params.width - m, params.height - m],
          [m, params.height - m],
        ];
      } else if (params.holeLayout === '2_sides') {
        holes = [
          [m, params.height / 2],
          [params.width - m, params.height / 2],
        ];
      } else {
        holes = [[params.width / 2, params.height - m]];
      }
      holes.forEach(([hx, hy], idx) => {
        rawEntities.push(makeCircle(`np:h${idx + 1}`, hx, hy, hr));
        perimeterMm += Math.PI * params.holeDiameter;
        areaMm2 -= Math.PI * hr * hr;
        holeCount += 1;
      });
      break;
    }
  }

  // Normalize all coordinates so tight bounding box starts at (0, 0)
  const normalized = normalizeToOrigin(rawEntities, rawGuides);

  // Write strict AC1021 mm DXF and verify round-trip cleanly
  const dxfContent = writeDxfCopy(null, normalized.entities);
  const inspected = inspectDxf(dxfContent);
  if (!inspected.document || inspected.issues.length > 0) {
    throw new Error(`DXF kiểm tra không đạt: ${inspected.issues.join('; ')}`);
  }

  return {
    entities: normalized.entities,
    dxfContent,
    suggestedName: buildSuggestedPartName(params),
    bounds: normalized.bounds,
    perimeterMm: Math.round(perimeterMm * 10) / 10,
    areaMm2: Math.round(Math.max(0, areaMm2) * 10) / 10,
    holeCount,
    guides: normalized.guides,
    flatInfo,
  };
}
