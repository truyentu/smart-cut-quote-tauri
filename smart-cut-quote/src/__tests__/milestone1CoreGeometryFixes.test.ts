import { describe, expect, it, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import React from 'react';
import { buildContours } from '@smart-cut/core/lib/dxf-converter/contourBuilder';
import {
  AdvancedLineClassifier,
  LineClassifier,
  classifyDxfEntities,
} from '@smart-cut/core/lib/dxf-converter/lineClassifier';
import { processAndSplitDxfFiles } from '@smart-cut/core/services/dxfPartSplitterService';
import * as corePlatform from '@smart-cut/core/platform';
import * as appPlatform from '../platform';
import { useQuoteStore } from '../stores/quoteStore';
import DxfViewer from '../components/Viewer/DxfViewer';
import type {
  DxfArcEntity,
  DxfEntity,
  DxfLineEntity,
} from '@smart-cut/core/lib/dxf-converter/types';

describe('Milestone 1 — Core DXF Geometry & Classification Fixes', () => {
  it('computes exact ARC bounding box without including distant arc center', () => {
    // Shallow arc: radius = 500mm centered at (0, -400), sweeping 80° to 100° near top y ≈ +100
    const deg80 = (80 * Math.PI) / 180;
    const deg100 = (100 * Math.PI) / 180;
    const startX = 500 * Math.cos(deg80);
    const startY = -400 + 500 * Math.sin(deg80); // ~92.40
    const endX = 500 * Math.cos(deg100);
    const endY = -400 + 500 * Math.sin(deg100); // ~92.40

    const shallowArc: DxfArcEntity = {
      type: 'ARC',
      center: { x: 0, y: -400 },
      radius: 500,
      startAngle: deg80,
      endAngle: deg100,
    };
    const bottomClosingLine: DxfLineEntity = {
      type: 'LINE',
      vertices: [
        { x: endX, y: endY },
        { x: startX, y: startY },
      ],
    };

    const contours = buildContours([shallowArc, bottomClosingLine], {
      tolerance: 0.5,
      autoClose: true,
    });

    expect(contours.length).toBe(1);
    const bb = contours[0].boundingBox;
    // Peak at 90° is y = -400 + 500 = +100; minY is ~92.40 (NOT -400!)
    expect(bb.maxY).toBeCloseTo(100, 2);
    expect(bb.minY).toBeCloseTo(startY, 2);
    expect(bb.height).toBeCloseTo(100 - startY, 2);
    expect(bb.width).toBeCloseTo(startX - endX, 2);
  });

  it('preserves exact ARC bounding box even when contour chaining reverses the ARC entity', () => {
    const deg80 = (80 * Math.PI) / 180;
    const deg100 = (100 * Math.PI) / 180;
    const startX = 500 * Math.cos(deg80);
    const startY = -400 + 500 * Math.sin(deg80);
    const endX = 500 * Math.cos(deg100);
    const endY = -400 + 500 * Math.sin(deg100);

    // Line goes start -> end (CW), forcing shallowArc (start -> end CCW) to be reversed during chaining!
    const cwLine: DxfLineEntity = {
      type: 'LINE',
      vertices: [
        { x: startX, y: startY },
        { x: endX, y: endY },
      ],
    };
    const shallowArc: DxfArcEntity = {
      type: 'ARC',
      center: { x: 0, y: -400 },
      radius: 500,
      startAngle: deg80,
      endAngle: deg100,
    };

    const contours = buildContours([cwLine, shallowArc], {
      tolerance: 0.5,
      autoClose: true,
    });

    expect(contours.length).toBe(1);
    const bb = contours[0].boundingBox;
    // Even with reversed: true, sweep must remain the short 80°..100° arc (NOT 340° around -900!)
    expect(bb.maxY).toBeCloseTo(100, 2);
    expect(bb.minY).toBeCloseTo(startY, 2);
  });

  it('handles ARC angle wrap-around across 0° / 360° and radian angles > 2π accurately', () => {
    const deg350 = (350 * Math.PI) / 180;
    const deg10 = (10 * Math.PI) / 180;
    const arc: DxfArcEntity = {
      type: 'ARC',
      center: { x: 100, y: 50 },
      radius: 40,
      startAngle: deg350,
      endAngle: deg10,
    };
    const closeLine: DxfLineEntity = {
      type: 'LINE',
      vertices: [
        { x: 100 + 40 * Math.cos(deg10), y: 50 + 40 * Math.sin(deg10) },
        { x: 100 + 40 * Math.cos(deg350), y: 50 + 40 * Math.sin(deg350) },
      ],
    };

    const contours = buildContours([arc, closeLine], { tolerance: 0.5, autoClose: true });
    expect(contours.length).toBe(1);
    expect(contours[0].boundingBox.maxX).toBeCloseTo(140, 2);
    expect(contours[0].boundingBox.minX).toBeCloseTo(100 + 40 * Math.cos(deg10), 2);

    // Also test radian angle > 2π (e.g. 350° to 370° expressed in radians)
    const arcOverTwoPi: DxfArcEntity = {
      type: 'ARC',
      center: { x: 100, y: 50 },
      radius: 40,
      startAngle: deg350,
      endAngle: deg350 + (20 * Math.PI) / 180,
    };
    const contours2 = buildContours([arcOverTwoPi, closeLine], { tolerance: 0.5, autoClose: true });
    expect(contours2.length).toBe(1);
    expect(contours2[0].boundingBox.maxX).toBeCloseTo(140, 2);
    expect(contours2[0].boundingBox.minX).toBeCloseTo(100 + 40 * Math.cos(deg10), 2);

    // Signed/un-normalized short 5° arc (-15° to +350°, where |end - start| > 2π):
    // MUST NOT falsely expand to full 2R x 2R circle bounds!
    const degNeg15 = (-15 * Math.PI) / 180;
    const shortSignedArc: DxfArcEntity = {
      type: 'ARC',
      center: { x: 0, y: 0 },
      radius: 500,
      startAngle: degNeg15,
      endAngle: deg350,
    };
    const shortCloseLine: DxfLineEntity = {
      type: 'LINE',
      vertices: [
        { x: 500 * Math.cos(deg350), y: 500 * Math.sin(deg350) },
        { x: 500 * Math.cos(degNeg15), y: 500 * Math.sin(degNeg15) },
      ],
    };
    const contours3 = buildContours([shortSignedArc, shortCloseLine], {
      tolerance: 0.5,
      autoClose: true,
    });
    expect(contours3.length).toBe(1);
    expect(contours3[0].boundingBox.width).toBeLessThan(15); // ~9.4mm, NOT 1000mm!
    expect(contours3[0].boundingBox.height).toBeLessThan(50); // ~42.7mm, NOT 1000mm!

    // Full 0..2π circle-arc includes all 4 cardinal points
    const fullCircleArc: DxfArcEntity = {
      type: 'ARC',
      center: { x: 10, y: 20 },
      radius: 30,
      startAngle: 0,
      endAngle: Math.PI * 2,
    };
    const contours4 = buildContours([fullCircleArc], { tolerance: 0.5, autoClose: true });
    expect(contours4[0].boundingBox.width).toBeCloseTo(60, 2);
    expect(contours4[0].boundingBox.height).toBeCloseTo(60, 2);
  });

  it('classifies DASHDOT and DASHED entities on BEND_UP / IV_BEND_DOWN layers as bend (not centerline) and mark layers as centerline', () => {
    const outerBox: DxfEntity = {
      type: 'LWPOLYLINE',
      closed: true,
      layer: '0',
      vertices: [
        { x: 0, y: 0 },
        { x: 200, y: 0 },
        { x: 200, y: 100 },
        { x: 0, y: 100 },
      ],
    } as DxfEntity;

    const bendUp: DxfLineEntity = {
      type: 'LINE',
      layer: 'BEND_UP',
      lineType: 'DASHDOT',
      vertices: [
        { x: 50, y: 0 },
        { x: 50, y: 100 },
      ],
    };

    const bendDown: DxfLineEntity = {
      type: 'LINE',
      layer: 'IV_BEND_DOWN',
      lineType: 'DASHED',
      vertices: [
        { x: 150, y: 0 },
        { x: 150, y: 100 },
      ],
    };

    const csinkMark: DxfEntity = {
      type: 'CIRCLE',
      layer: 'COUNTERSINK_MARK',
      lineType: 'DASHED',
      center: { x: 100, y: 50 },
      radius: 6,
    } as DxfEntity;

    const formingMark: DxfLineEntity = {
      type: 'LINE',
      layer: 'FORMING_MARK',
      lineType: 'CONTINUOUS',
      vertices: [
        { x: 80, y: 30 },
        { x: 120, y: 30 },
      ],
    };

    const bendNote: DxfLineEntity = {
      type: 'LINE',
      layer: 'BEND_NOTE',
      lineType: 'CONTINUOUS',
      vertices: [
        { x: 52, y: 40 },
        { x: 52, y: 60 },
      ],
    };

    const result = classifyDxfEntities([outerBox, bendUp, bendDown, csinkMark, formingMark, bendNote]);
    const classifiedBendUp = result.entities.find((e) => e.entity === bendUp);
    const classifiedBendDown = result.entities.find((e) => e.entity === bendDown);
    const classifiedCsink = result.entities.find((e) => e.entity === csinkMark);
    const classifiedForming = result.entities.find((e) => e.entity === formingMark);
    const classifiedNote = result.entities.find((e) => e.entity === bendNote);

    expect(classifiedBendUp?.lineType).toBe('bend');
    expect(classifiedBendUp?.source).toBe('layer');
    expect(classifiedBendDown?.lineType).toBe('bend');
    expect(classifiedBendDown?.source).toBe('layer');
    expect(classifiedCsink?.lineType).toBe('centerline');
    expect(classifiedCsink?.source).toBe('layer');
    expect(classifiedForming?.lineType).toBe('centerline');
    expect(classifiedForming?.source).toBe('layer');
    expect(classifiedNote?.lineType).toBe('centerline');
    expect(classifiedNote?.source).toBe('layer');

    // Also verify LineClassifier.classifySimple and AdvancedLineClassifier.classifyAdvanced directly
    const contours = buildContours([outerBox], { tolerance: 0.5, autoClose: true });
    const simpleRes = new LineClassifier().classifySimple([outerBox, bendUp, bendDown], contours);
    expect(simpleRes.entities.find((e) => e.entity === bendUp)?.lineType).toBe('bend');
    expect(simpleRes.entities.find((e) => e.entity === bendDown)?.lineType).toBe('bend');

    const advRes = new AdvancedLineClassifier().classifyAdvanced(
      [outerBox, bendUp, bendDown],
      contours,
      [[[0, 0], [200, 0], [200, 100], [0, 100]]]
    );
    expect(advRes.entities.find((e) => e.entity === bendUp)?.lineType).toBe('bend');
    expect(advRes.entities.find((e) => e.entity === bendDown)?.lineType).toBe('bend');
  });

  it('does not overwrite exact shallow-ARC dimensions in quoteStore when DxfViewer mounts on a single-part DXF', async () => {
    const deg80 = (80 * Math.PI) / 180;
    const deg100 = (100 * Math.PI) / 180;
    const startX = (500 * Math.cos(deg80)).toFixed(6);
    const startY = (-400 + 500 * Math.sin(deg80)).toFixed(6);
    const endX = (500 * Math.cos(deg100)).toFixed(6);
    const endY = (-400 + 500 * Math.sin(deg100)).toFixed(6);

    const shallowArcDxf = [
      '0', 'SECTION', '2', 'ENTITIES',
      '0', 'ARC', '8', '0',
      '10', '0', '20', '-400', '40', '500', '50', '80', '51', '100',
      '0', 'LINE', '8', '0',
      '10', endX, '20', endY, '11', startX, '21', startY,
      '0', 'ENDSEC', '0', 'EOF',
    ].join('\n');

    const coreFsSpy = vi.spyOn(corePlatform, 'getFileService').mockReturnValue({
      readTextFile: async () => shallowArcDxf,
    } as any);
    const appPlatformSpy = vi.spyOn(appPlatform, 'getAppPlatform').mockReturnValue({
      files: { readTextFile: async () => shallowArcDxf },
    } as any);

    try {
      const { files } = await processAndSplitDxfFiles(['vfs://test/shallow_arc.dxf']);
      expect(files.length).toBe(1);
      expect(files[0].metadata?.dimensions.width).toBeCloseTo(173.65, 1);
      expect(files[0].metadata?.dimensions.height).toBeCloseTo(7.6, 1);

      useQuoteStore.setState({ files });
      const { unmount } = render(
        React.createElement(DxfViewer, {
          filePath: files[0].path,
          fileId: files[0].id,
        })
      );

      await waitFor(() => {
        const stored = useQuoteStore.getState().files[0];
        // MUST remain ~173.65 x ~7.60 mm (NOT clobbered to 1000 x 507.60 mm!)
        expect(stored.metadata?.dimensions.width).toBeCloseTo(173.65, 1);
        expect(stored.metadata?.dimensions.height).toBeCloseTo(7.6, 1);
      });
      unmount();
    } finally {
      coreFsSpy.mockRestore();
      appPlatformSpy.mockRestore();
      useQuoteStore.getState().resetQuote();
    }
  });
});
