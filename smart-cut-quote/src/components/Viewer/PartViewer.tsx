/**
 * Part Viewer Component
 *
 * Renders a single part from a multi-part DXF file.
 * Uses the part's polygon data (exterior + holes) to draw on canvas.
 */

import { useEffect, useRef, useState } from 'react';
import { Box, Typography, FormControlLabel, Checkbox, Tooltip } from '@mui/material';
import type { PointTuple, BoundingBox, InternalLine } from '../../lib/dxf-converter/types';

interface PartViewerProps {
  /** Exterior polygon points */
  exterior: PointTuple[];
  /** Hole polygons */
  holes?: PointTuple[][];
  /** Internal lines (bend lines, centerlines, etc.) */
  internalLines?: InternalLine[];
  /** Part bounding box */
  boundingBox?: BoundingBox;
  /** Part label/name */
  label?: string;
  /** Canvas width */
  width?: number;
  /** Canvas height */
  height?: number;
  /** Show dimensions */
  showDimensions?: boolean;
  /** Show hide internal lines toggle */
  showHideInternalToggle?: boolean;
}

export default function PartViewer({
  exterior,
  holes = [],
  internalLines = [],
  boundingBox,
  label,
  width = 300,
  height = 300,
  showDimensions = true,
  showHideInternalToggle = true,
}: PartViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [hideInternal, setHideInternal] = useState(false);

  // Effective holes and internal lines based on toggle
  const effectiveHoles = hideInternal ? [] : holes;
  const effectiveInternalLines = hideInternal ? [] : internalLines;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || exterior.length === 0) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Calculate bounds if not provided
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;

    if (boundingBox) {
      minX = boundingBox.minX;
      maxX = boundingBox.maxX;
      minY = boundingBox.minY;
      maxY = boundingBox.maxY;
    } else {
      for (const [x, y] of exterior) {
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
      for (const hole of effectiveHoles) {
        for (const [x, y] of hole) {
          minX = Math.min(minX, x);
          maxX = Math.max(maxX, x);
          minY = Math.min(minY, y);
          maxY = Math.max(maxY, y);
        }
      }
    }

    const partWidth = maxX - minX;
    const partHeight = maxY - minY;

    if (partWidth === 0 || partHeight === 0) return;

    // Clear canvas
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Calculate scale to fit
    const padding = 20;
    const availableWidth = canvas.width - padding * 2;
    const availableHeight = canvas.height - padding * 2;
    const scale = Math.min(availableWidth / partWidth, availableHeight / partHeight) * 0.9;

    // Center the part
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;

    // Transform context
    ctx.save();
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.scale(scale, -scale); // Flip Y axis
    ctx.translate(-centerX, -centerY);

    // Draw fill for exterior (with holes cut out)
    ctx.beginPath();

    // Draw exterior (CCW for fill)
    if (exterior.length > 0) {
      ctx.moveTo(exterior[0][0], exterior[0][1]);
      for (let i = 1; i < exterior.length; i++) {
        ctx.lineTo(exterior[i][0], exterior[i][1]);
      }
      ctx.closePath();
    }

    // Draw holes (CW to cut out)
    for (const hole of effectiveHoles) {
      if (hole.length > 0) {
        ctx.moveTo(hole[0][0], hole[0][1]);
        for (let i = 1; i < hole.length; i++) {
          ctx.lineTo(hole[i][0], hole[i][1]);
        }
        ctx.closePath();
      }
    }

    // Fill and stroke
    ctx.fillStyle = '#e3f2fd';
    ctx.fill('evenodd');

    // Draw exterior outline
    ctx.beginPath();
    if (exterior.length > 0) {
      ctx.moveTo(exterior[0][0], exterior[0][1]);
      for (let i = 1; i < exterior.length; i++) {
        ctx.lineTo(exterior[i][0], exterior[i][1]);
      }
      ctx.closePath();
    }
    ctx.strokeStyle = '#1976d2';
    ctx.lineWidth = 2 / scale;
    ctx.stroke();

    // Draw hole outlines
    for (const hole of effectiveHoles) {
      ctx.beginPath();
      if (hole.length > 0) {
        ctx.moveTo(hole[0][0], hole[0][1]);
        for (let i = 1; i < hole.length; i++) {
          ctx.lineTo(hole[i][0], hole[i][1]);
        }
        ctx.closePath();
      }
      ctx.strokeStyle = '#d32f2f';
      ctx.lineWidth = 1.5 / scale;
      ctx.stroke();
    }

    // Draw internal lines (bend lines, centerlines, etc.)
    for (const line of effectiveInternalLines) {
      ctx.beginPath();
      ctx.moveTo(line.start[0], line.start[1]);
      ctx.lineTo(line.end[0], line.end[1]);
      ctx.strokeStyle = '#FF9800'; // Orange for internal lines
      ctx.lineWidth = 1.5 / scale;
      ctx.setLineDash([4 / scale, 4 / scale]); // Dashed line
      ctx.stroke();
      ctx.setLineDash([]); // Reset dash
    }

    ctx.restore();

    // Draw dimensions if requested
    if (showDimensions) {
      ctx.fillStyle = '#666666';
      ctx.font = '11px Arial';
      ctx.textAlign = 'center';

      const dimText = `${partWidth.toFixed(1)} x ${partHeight.toFixed(1)} mm`;
      ctx.fillText(dimText, canvas.width / 2, canvas.height - 5);
    }
  }, [exterior, effectiveHoles, effectiveInternalLines, boundingBox, showDimensions]);

  if (exterior.length === 0) {
    return (
      <Box
        sx={{
          width,
          height,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#f5f5f5',
          borderRadius: 1,
        }}
      >
        <Typography color="text.secondary">No part data</Typography>
      </Box>
    );
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      {label && (
        <Typography variant="caption" color="text.secondary" sx={{ mb: 0.5 }}>
          {label}
        </Typography>
      )}
      <canvas
        ref={canvasRef}
        width={width}
        height={height}
        style={{
          border: '1px solid #e0e0e0',
          borderRadius: 4,
          backgroundColor: '#ffffff',
        }}
      />
      {/* Hide internal toggle - show if there are holes or internal lines */}
      {showHideInternalToggle && (holes.length > 0 || internalLines.length > 0) && (
        <Tooltip title="Hide internal lines and holes">
          <FormControlLabel
            control={
              <Checkbox
                checked={hideInternal}
                onChange={(e) => setHideInternal(e.target.checked)}
                size="small"
                sx={{ padding: '2px' }}
              />
            }
            label={
              <Typography variant="caption" sx={{ fontSize: '0.7rem' }}>
                Hide internal ({holes.length + internalLines.length})
              </Typography>
            }
            sx={{ mt: 0.5, mr: 0 }}
          />
        </Tooltip>
      )}
    </Box>
  );
}
