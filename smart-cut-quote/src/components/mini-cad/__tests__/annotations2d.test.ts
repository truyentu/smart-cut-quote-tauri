import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { Point2D } from '../../../lib/dxf-editor/types';
import {
  ANNOTATION_EPS,
  DEFAULT_ISO25_TEXT_HEIGHT,
  MTEXT_MIN_WIDTH,
  TEXT_MAX_HEIGHT,
  TEXT_MIN_HEIGHT,
  computeDimensionGeometry,
  computeMLeaderGeometry,
  computeTextBoundingBox,
  createDimension2D,
  createMLeaderEntity,
  createMTextEntity,
  createTextEntity,
  drawCadTextOnContext,
  pointToTextDistance,
  renderTextEntityOnContext,
  resolveTextCncIntent,
  resolveTextJustification,
  updateTextEntityContent,
  wrapMTextLines,
  type Canvas2DTextLikeContext,
} from '../annotationEngine';
import {
  AnnotationPanel,
  createDefaultDimensionPanelState,
  createDefaultHatchPanelState,
  createDefaultMLeaderPanelState,
  createDefaultTextPanelState,
} from '../AnnotationPanel';

const dist = (a: Point2D, b: Point2D) => Math.hypot(b.x - a.x, b.y - a.y);

describe('#21 F-TEXT-MTEXT-UNICODE (annotationEngine)', () => {
  it('resolves CNC intent as etch for ETCH layers and non-cut for NOTE/DIM/other layers', () => {
    expect(resolveTextCncIntent('ETCH')).toBe('etch');
    expect(resolveTextCncIntent('LASER_ETCH')).toBe('etch');
    expect(resolveTextCncIntent('  etch-mark  ')).toBe('etch');
    expect(resolveTextCncIntent('NOTE')).toBe('non-cut');
    expect(resolveTextCncIntent('DIM')).toBe('non-cut');
    expect(resolveTextCncIntent('0')).toBe('non-cut');
    expect(resolveTextCncIntent('CUT')).toBe('non-cut');
  });

  it('creates Unicode Vietnamese TEXT preserving full diacritics, rotation, justification, and CNC intent', () => {
    const vn = 'Tấm đế thép 6mm — Cắt lỗ Ø24, khắc dấu: ă â đ ê ô ơ ư Ă Â Đ Ê Ô Ơ Ư';
    const textEntity = createTextEntity({
      id: 'txt-vn-1',
      position: { x: 10, y: 20 },
      text: vn,
      height: 5,
      rotationDeg: 30,
      justification: 'middle',
      layer: 'LASER_ETCH',
      color: '#ffcf65',
    });

    expect(textEntity.id).toBe('txt-vn-1');
    expect(textEntity.type).toBe('TEXT');
    expect(textEntity.text).toBe(vn);
    expect(textEntity.height).toBe(5);
    expect(textEntity.rotation).toBeCloseTo(Math.PI / 6, 12);
    expect(textEntity.hAlign).toBe('center');
    expect(textEntity.vAlign).toBe('middle');
    expect(resolveTextJustification(textEntity)).toBe('middle');
    expect(textEntity.cncIntent).toBe('etch');

    const noteEntity = createTextEntity({
      position: { x: 0, y: 0 },
      text: 'Ghi chú xưởng: mài ba via tất cả cạnh cắt',
      height: 3.5,
      justification: 'right',
      layer: 'NOTE',
    });
    expect(noteEntity.cncIntent).toBe('non-cut');
    expect(noteEntity.hAlign).toBe('right');
    expect(resolveTextJustification(noteEntity)).toBe('right');
  });

  it('creates Unicode Vietnamese MTEXT with width > 1 mm, line wrapping, and attachment mapping', () => {
    const mtext = createMTextEntity({
      id: 'mtxt-1',
      position: { x: 100, y: 50 },
      text: 'Ghi chú gia công:\nCắt laser sợi quang, dung sai ±0.1mm, giữ nguyên bề mặt xước.',
      height: 4,
      width: 48,
      rotationDeg: 0,
      justification: 'center',
      layer: 'NOTE',
      color: '#cbd5e1',
    });

    expect(mtext.type).toBe('MTEXT');
    expect(mtext.width).toBe(48);
    expect(mtext.attachment).toBe(2);
    expect(resolveTextJustification(mtext)).toBe('center');
    expect(mtext.cncIntent).toBe('non-cut');

    const lines = wrapMTextLines(mtext.text, mtext.width, mtext.height);
    expect(lines.length).toBeGreaterThanOrEqual(3);
    expect(lines.join(' ')).toContain('±0.1mm');
    expect(lines.join(' ')).toContain('xước.');
  });

  it('validates empty/whitespace text, height bounds [0.1, 1e5], MTEXT width > 1, and finite rotation', () => {
    expect(() =>
      createTextEntity({ position: { x: 0, y: 0 }, text: '', height: 5 })
    ).toThrow(/trống|khoảng trắng/i);
    expect(() =>
      createTextEntity({ position: { x: 0, y: 0 }, text: '   \t\n  ', height: 5 })
    ).toThrow(/trống|khoảng trắng/i);
    expect(() =>
      createTextEntity({ position: { x: 0, y: 0 }, text: 'OK', height: TEXT_MIN_HEIGHT - 0.01 })
    ).toThrow(/chiều cao/i);
    expect(() =>
      createTextEntity({ position: { x: 0, y: 0 }, text: 'OK', height: TEXT_MAX_HEIGHT + 1 })
    ).toThrow(/chiều cao/i);
    expect(() =>
      createTextEntity({ position: { x: 0, y: 0 }, text: 'OK', height: 5, rotationDeg: Number.NaN })
    ).toThrow(/góc xoay/i);
    expect(() =>
      createMTextEntity({
        position: { x: 0, y: 0 },
        text: 'MTEXT hợp lệ',
        height: 3,
        width: MTEXT_MIN_WIDTH,
      })
    ).toThrow(/chiều rộng/i);

    // Boundary values that must succeed:
    expect(createTextEntity({ position: { x: 0, y: 0 }, text: 'A', height: TEXT_MIN_HEIGHT }).height).toBe(
      TEXT_MIN_HEIGHT
    );
    expect(createTextEntity({ position: { x: 0, y: 0 }, text: 'B', height: TEXT_MAX_HEIGHT }).height).toBe(
      TEXT_MAX_HEIGHT
    );
    expect(
      createMTextEntity({ position: { x: 0, y: 0 }, text: 'C', height: 2, width: 1.01 }).width
    ).toBeCloseTo(1.01, 10);
  });

  it('immutably updates TEXT & MTEXT content, recomputes cncIntent on layer switch, and rejects invalid patches', () => {
    const orig = createTextEntity({
      id: 'txt-edit',
      position: { x: 5, y: 10 },
      text: 'Bản vẽ 01',
      height: 4,
      layer: 'NOTE',
    });
    expect(orig.cncIntent).toBe('non-cut');

    const edited = updateTextEntityContent(orig, {
      text: 'Khắc mã hiệu ĐH-2026',
      height: 6,
      rotationDeg: 90,
      layer: 'ETCH',
      justification: 'center',
    });

    // Original remains immutable
    expect(orig.text).toBe('Bản vẽ 01');
    expect(orig.cncIntent).toBe('non-cut');

    expect(edited.text).toBe('Khắc mã hiệu ĐH-2026');
    expect(edited.height).toBe(6);
    expect(edited.rotation).toBeCloseTo(Math.PI / 2, 12);
    expect(edited.layer).toBe('ETCH');
    expect(edited.cncIntent).toBe('etch');
    expect(edited.hAlign).toBe('center');

    expect(() => updateTextEntityContent(orig, { text: '   ' })).toThrow(/trống/i);
  });

  it('computes accurate rotated bounding boxes and point distance for TEXT and MTEXT', () => {
    const t0 = createTextEntity({
      position: { x: 10, y: 20 },
      text: 'SMARTCUT',
      height: 10,
      rotationDeg: 0,
      justification: 'left',
    });
    const bb0 = computeTextBoundingBox(t0);
    const width0 = bb0.maxX - bb0.minX;
    const height0 = bb0.maxY - bb0.minY;
    expect(bb0.minX).toBeCloseTo(10, 6);
    expect(width0).toBeGreaterThan(30);
    expect(height0).toBeCloseTo(12, 6); // height + 0.2*height descender

    // Rotating 90° swaps width and height
    const t90 = updateTextEntityContent(t0, { rotationDeg: 90 });
    const bb90 = computeTextBoundingBox(t90);
    expect(bb90.maxX - bb90.minX).toBeCloseTo(height0, 6);
    expect(bb90.maxY - bb90.minY).toBeCloseTo(width0, 6);

    // Point inside bounding box has distance 0; outside is strictly positive
    const midPt = { x: (bb0.minX + bb0.maxX) / 2, y: (bb0.minY + bb0.maxY) / 2 };
    expect(pointToTextDistance(midPt, t0)).toBe(0);
    expect(pointToTextDistance({ x: bb0.maxX + 15, y: midPt.y }, t0)).toBeCloseTo(15, 6);

    const mtext = createMTextEntity({
      position: { x: 0, y: 0 },
      text: 'Dòng 1\nDòng 2\nDòng 3',
      height: 5,
      width: 40,
      justification: 'left',
    });
    const mbb = computeTextBoundingBox(mtext);
    expect(mbb.maxX - mbb.minX).toBeCloseTo(40, 6);
    expect(mbb.maxY - mbb.minY).toBeGreaterThan(15);
  });
});

describe('#22 F-DIMENSIONS-2D (ISO-25 Metric Dimensions)', () => {
  it('computes DIMLINEAR (DLI) horizontal and vertical dimensions with ISO-25 geometry', () => {
    const dimH = createDimension2D({
      kind: 'linear',
      defPoint1: { x: 0, y: 0 },
      defPoint2: { x: 120, y: 0 },
      textPosition: { x: 60, y: -15 },
    });
    expect(dimH.cncIntent).toBe('non-cut');
    expect(dimH.layer).toBe('DIM');
    expect(dimH.measurement).toBeCloseTo(120, 8);

    const gH = computeDimensionGeometry(dimH, 2);
    expect(gH.labelText).toBe('120.00');
    expect(gH.segments.length).toBe(3); // 2 extension lines + 1 dim line
    expect(gH.arrows.length).toBe(2);
    expect(gH.textHeight).toBe(DEFAULT_ISO25_TEXT_HEIGHT);
    expect(gH.labelAngleRad).toBeCloseTo(0, 10);
    expect(gH.bounds.minX).toBeLessThanOrEqual(0);
    expect(gH.bounds.maxX).toBeGreaterThanOrEqual(120);

    // Vertical inferred from offset point to the right of diagonal points
    const dimV = createDimension2D({
      kind: 'linear',
      defPoint1: { x: 0, y: 0 },
      defPoint2: { x: 120, y: 70 },
      textPosition: { x: 145, y: 35 },
    });
    expect(dimV.measurement).toBeCloseTo(70, 8);
    const gV = computeDimensionGeometry(dimV, 2);
    expect(gV.labelText).toBe('70.00');
    expect(gV.arrows.length).toBe(2);
    expect(Math.abs(gV.labelAngleRad)).toBeCloseTo(Math.PI / 2, 10);

    // Explicit linearAxis override
    const dimExplicitH = createDimension2D({
      kind: 'linear',
      defPoint1: { x: 0, y: 0 },
      defPoint2: { x: 120, y: 70 },
      textPosition: { x: 145, y: 35 },
      linearAxis: 'horizontal',
    });
    expect(computeDimensionGeometry(dimExplicitH, 1).labelText).toBe('120.0');
  });

  it('computes DIMALIGNED (DAL) true Euclidean distance parallel to P1-P2', () => {
    const dim = createDimension2D({
      kind: 'aligned',
      defPoint1: { x: 0, y: 0 },
      defPoint2: { x: 20, y: 20 },
      textPosition: { x: 2, y: 18 },
    });
    const expected = Math.hypot(20, 20); // 28.28427...
    expect(dim.measurement).toBeCloseTo(expected, 8);
    expect(dim.cncIntent).toBe('non-cut');

    const geom = computeDimensionGeometry(dim, 2);
    expect(geom.labelText).toBe('28.28');
    expect(geom.segments.length).toBe(3);
    expect(geom.arrows.length).toBe(2);
    expect(geom.labelAngleRad).toBeCloseTo(Math.PI / 4, 10);
  });

  it('computes DIMRADIUS (DRA) and DIMDIAMETER (DDI) with R<r> and Ø<2r> labels', () => {
    const radDim = createDimension2D({
      kind: 'radius',
      center: { x: 40, y: 30 },
      radius: 14,
      textPosition: { x: 65, y: 45 },
    });
    const gRad = computeDimensionGeometry(radDim, 2);
    expect(gRad.labelText).toBe('R14.00');
    expect(gRad.measurement).toBeCloseTo(14, 8);
    expect(gRad.arrows.length).toBe(1);
    expect(gRad.segments.length).toBeGreaterThanOrEqual(4); // center cross + radial + leader + shelf

    const diaDim = createDimension2D({
      kind: 'diameter',
      center: { x: 60, y: 35 },
      radius: 12,
      textPosition: { x: 85, y: 55 },
    });
    const gDia = computeDimensionGeometry(diaDim, 2);
    expect(gDia.labelText).toBe('Ø24.00');
    expect(gDia.measurement).toBeCloseTo(24, 8);
    expect(gDia.arrows.length).toBe(2);
    // Arrow tips lie on circle circumference at distance 12 from center
    expect(dist(gDia.arrows[0][0], { x: 60, y: 35 })).toBeCloseTo(12, 6);
    expect(dist(gDia.arrows[1][0], { x: 60, y: 35 })).toBeCloseTo(12, 6);
  });

  it('computes DIMANGULAR (DAN) between two lines or from an arc and rejects parallel lines', () => {
    // 45° between horizontal line and 45° diagonal
    const angLines = createDimension2D({
      kind: 'angular',
      line1: [
        { x: 0, y: 0 },
        { x: 50, y: 0 },
      ],
      line2: [
        { x: 0, y: 0 },
        { x: 40, y: 40 },
      ],
      textPosition: { x: 30, y: 12 },
    });
    const gLines = computeDimensionGeometry(angLines); // default angular precision = 1
    expect(gLines.labelText).toBe('45.0°');
    expect(gLines.measurement).toBeCloseTo(45, 6);
    expect(gLines.arrows.length).toBe(2);
    expect(gLines.segments.length).toBeGreaterThan(8); // arc chords + 2 extension lines

    // Explicit precision override applies to angular too
    expect(computeDimensionGeometry(angLines, 2).labelText).toBe('45.00°');

    // Arc sweep 120°
    const angArc = createDimension2D({
      kind: 'angular',
      arc: {
        center: { x: 10, y: 10 },
        radius: 25,
        startAngle: 0,
        endAngle: (2 * Math.PI) / 3,
      },
      textPosition: { x: 10, y: 45 },
    });
    expect(computeDimensionGeometry(angArc).labelText).toBe('120.0°');

    // Parallel lines rejected
    expect(() =>
      createDimension2D({
        kind: 'angular',
        line1: [
          { x: 0, y: 0 },
          { x: 50, y: 0 },
        ],
        line2: [
          { x: 0, y: 10 },
          { x: 50, y: 10 },
        ],
        textPosition: { x: 25, y: 5 },
      })
    ).toThrow(/song song/i);
  });

  it('computes DIMORDINATE (DOR) X= and Y= datum dimensions from WCS (0,0)', () => {
    // Vertical leader -> X datum
    const ordX = createDimension2D({
      kind: 'ordinate',
      defPoint1: { x: 45.5, y: 20 },
      textPosition: { x: 48, y: -15 },
    });
    const gX = computeDimensionGeometry(ordX, 2);
    expect(gX.labelText).toBe('X=45.50');
    expect(gX.measurement).toBeCloseTo(45.5, 8);
    expect(gX.arrows.length).toBe(0);
    expect(gX.segments.length).toBe(3); // dogleg leader because textPosition.x != feat.x

    // Horizontal leader -> Y datum
    const ordY = createDimension2D({
      kind: 'ordinate',
      defPoint1: { x: 45.5, y: 30.25 },
      textPosition: { x: -12, y: 30.25 },
    });
    const gY = computeDimensionGeometry(ordY, 2);
    expect(gY.labelText).toBe('Y=30.25');
    expect(gY.segments.length).toBe(1); // straight horizontal leader

    // Zero coordinate never formats as "-0.00"
    const ordZero = createDimension2D({
      kind: 'ordinate',
      defPoint1: { x: -1e-15, y: 0 },
      textPosition: { x: 0, y: -10 },
      ordinateAxis: 'x',
    });
    expect(computeDimensionGeometry(ordZero, 2).labelText).toBe('X=0.00');
  });

  it('rejects degenerate zero-length linear and aligned dimensions', () => {
    expect(() =>
      createDimension2D({
        kind: 'linear',
        defPoint1: { x: 10, y: 10 },
        defPoint2: { x: 10, y: 10 },
        textPosition: { x: 10, y: 20 },
      })
    ).toThrow(/trùng nhau/i);
    expect(() =>
      createDimension2D({
        kind: 'aligned',
        defPoint1: { x: 5, y: 5 },
        defPoint2: { x: 5 + ANNOTATION_EPS * 0.5, y: 5 },
        textPosition: { x: 5, y: 15 },
      })
    ).toThrow(/trùng nhau/i);
  });
});

describe('#23 F-MLEADER-CALLOUT & Safe Canvas2D Text Helper', () => {
  it('creates MLEADER with right-facing and left-facing landing shelves and Vietnamese callout note', () => {
    const rightMl = createMLeaderEntity({
      id: 'mld-r',
      arrowTip: { x: 24, y: 35 },
      landingPoint: { x: 55, y: 60 },
      text: 'Taro M8 × 4 lỗ (xuyên suốt)',
      height: 3.5,
      arrowSize: 3.5,
    });
    expect(rightMl.type).toBe('MLEADER');
    expect(rightMl.cncIntent).toBe('non-cut');
    expect(rightMl.layer).toBe('DIM');

    const gR = computeMLeaderGeometry(rightMl);
    expect(gR.direction).toBe(1);
    expect(gR.textAlign).toBe('left');
    expect(gR.arrow[0]).toEqual({ x: 24, y: 35 });
    expect(gR.segments.length).toBe(2);
    expect(gR.shelfEnd.x).toBeGreaterThan(gR.landingPoint.x);
    expect(gR.shelfEnd.y).toBeCloseTo(gR.landingPoint.y, 10);
    expect(gR.textAnchor.x).toBeGreaterThan(gR.shelfEnd.x);
    expect(gR.bounds.minX).toBeLessThanOrEqual(24);
    expect(gR.bounds.maxX).toBeGreaterThan(gR.textAnchor.x);

    const leftMl = createMLeaderEntity({
      arrowTip: { x: 80, y: 35 },
      landingPoint: { x: 40, y: 60 },
      text: 'Vát mép 2×45°',
      height: 3,
    });
    const gL = computeMLeaderGeometry(leftMl);
    expect(gL.direction).toBe(-1);
    expect(gL.textAlign).toBe('right');
    expect(gL.shelfEnd.x).toBeLessThan(gL.landingPoint.x);
    expect(gL.textAnchor.x).toBeLessThan(gL.shelfEnd.x);
  });

  it('rejects degenerate MLEADER (||P2 - P1|| <= 1e-7) and empty/whitespace notes', () => {
    expect(() =>
      createMLeaderEntity({
        arrowTip: { x: 10, y: 10 },
        landingPoint: { x: 10 + 1e-8, y: 10 },
        text: 'Ghi chú',
      })
    ).toThrow(/1e-7/i);

    expect(() =>
      createMLeaderEntity({
        arrowTip: { x: 10, y: 10 },
        landingPoint: { x: 30, y: 30 },
        text: '   ',
      })
    ).toThrow(/trống/i);
  });

  it('drawCadTextOnContext & renderTextEntityOnContext safely handle both full Canvas2D and minimal Konva mocks', () => {
    // Minimal Konva test mock that only stubs path drawing — MUST NOT THROW!
    const minimalMock: Canvas2DTextLikeContext = {
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
    };
    const txt = createTextEntity({
      position: { x: 10, y: 20 },
      text: 'Cắt laser Ø24',
      height: 4,
    });
    expect(() => renderTextEntityOnContext(minimalMock, txt, '#ffffff')).not.toThrow();
    expect(renderTextEntityOnContext(minimalMock, txt, '#ffffff')).toBe(false);
    expect(drawCadTextOnContext(null, { text: 'Hi', position: { x: 0, y: 0 }, height: 3 })).toBe(
      false
    );

    // Full Canvas2D mock verifies Y-up flip scale(1, -1) and fillText calls
    const fillText = vi.fn();
    const scale = vi.fn();
    const save = vi.fn();
    const restore = vi.fn();
    const translate = vi.fn();
    const rotate = vi.fn();
    const fullMock: Canvas2DTextLikeContext = {
      save,
      restore,
      translate,
      rotate,
      scale,
      fillText,
    };

    const mtext = createMTextEntity({
      position: { x: 50, y: 60 },
      text: 'Dòng 1\nDòng 2',
      height: 5,
      width: 80,
      rotationDeg: 45,
    });
    expect(renderTextEntityOnContext(fullMock, mtext, '#a4e7c2')).toBe(true);
    expect(save).toHaveBeenCalledTimes(1);
    expect(translate).toHaveBeenCalledWith(50, 60);
    expect(rotate).toHaveBeenCalledWith(Math.PI / 4);
    expect(scale).toHaveBeenCalledWith(1, -1);
    expect(fillText).toHaveBeenCalledTimes(2);
    expect(fillText).toHaveBeenNthCalledWith(1, 'Dòng 1', 0, 0);
    expect(restore).toHaveBeenCalledTimes(1);
  });

  it('renders AnnotationPanel across text, mtext, dimension, mleader, and hatch modes', () => {
    const noop = () => {};

    const textHtml = renderToStaticMarkup(
      React.createElement(AnnotationPanel, {
        tool: 'text',
        textState: { ...createDefaultTextPanelState('text'), layerPreset: 'ETCH' },
        onCancel: noop,
      })
    );
    expect(textHtml).toContain('[ETCH-MARK]');
    expect(textHtml).toContain('Đặt chữ / Apply');

    const mtextHtml = renderToStaticMarkup(
      React.createElement(AnnotationPanel, {
        tool: 'mtext',
        textState: createDefaultTextPanelState('mtext'),
        onCancel: noop,
      })
    );
    expect(mtextHtml).toContain('Width (mm)');
    expect(mtextHtml).toContain('[NON-CUT]');

    const dimHtml = renderToStaticMarkup(
      React.createElement(AnnotationPanel, {
        tool: 'dimension',
        dimensionState: createDefaultDimensionPanelState('diameter'),
        onCancel: noop,
      })
    );
    expect(dimHtml).toContain('Linear (DLI)');
    expect(dimHtml).toContain('Ordinate (DOR)');
    expect(dimHtml).toContain('DDI:');

    const mlHtml = renderToStaticMarkup(
      React.createElement(AnnotationPanel, {
        tool: 'mleader',
        mleaderState: createDefaultMLeaderPanelState(),
        errorMessage: 'Lỗi kiểm thử',
        onCancel: noop,
      })
    );
    expect(mlHtml).toContain('Callout note');
    expect(mlHtml).toContain('Arrow size (mm)');
    expect(mlHtml).toContain('Lỗi kiểm thử');

    const hatchHtml = renderToStaticMarkup(
      React.createElement(AnnotationPanel, {
        tool: 'hatch',
        hatchState: createDefaultHatchPanelState(),
        onCancel: noop,
      })
    );
    expect(hatchHtml).toContain('ANSI31');
    expect(hatchHtml).toContain('ANSI32');
    expect(hatchHtml).toContain('SOLID');
    expect(hatchHtml).toContain('Island detection');
    expect(hatchHtml).toContain('OSNAP IGNORED');
  });
});
