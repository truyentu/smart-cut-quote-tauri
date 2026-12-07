/**
 * SVG Viewer Component
 * Displays SVG output from nesting optimization with zoom and pan controls
 */

import React, { useEffect, useState, useRef, useCallback } from 'react';
import { Box, CircularProgress, Alert, Typography, IconButton, Tooltip, Slider } from '@mui/material';
import { getAppPlatform } from '../../platform';
import ZoomInIcon from '@mui/icons-material/ZoomIn';
import ZoomOutIcon from '@mui/icons-material/ZoomOut';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import FitScreenIcon from '@mui/icons-material/FitScreen';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import { useI18n } from '../../i18n';
import { stripSparrowDebugText } from '../../lib/svgHoleInjector';
import { sanitizeNestingSvg } from '../../lib/svgSanitizer';
import { useResponsiveLayout } from '../../hooks/useResponsiveLayout';

interface SvgViewerProps {
  svgPath: string;
  showGrainIndicator?: boolean;
}

export default function SvgViewer({ svgPath, showGrainIndicator = false }: SvgViewerProps) {
  const { t } = useI18n();
  const { isMobile } = useResponsiveLayout();
  const [svgContent, setSvgContent] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Zoom and pan state
  const [scale, setScale] = useState(1);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });

  const containerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (svgPath) {
      loadSvg(svgPath);
      // Reset zoom and position when new SVG is loaded
      setScale(1);
      setPosition({ x: 0, y: 0 });
    }
  }, [svgPath]);

  const loadSvg = async (path: string) => {
    try {
      setLoading(true);
      setError(null);

      let content: string;

      // Only permit local in-memory blob: URLs or local filesystem paths (block remote http/https fetches)
      if (path.startsWith('blob:')) {
        const response = await fetch(path);
        if (!response.ok) {
          throw new Error(`Failed to fetch SVG: ${response.statusText}`);
        }
        content = await response.text();
      } else if (/^https?:/i.test(path)) {
        throw new Error('Remote SVG URLs are not permitted');
      } else {
        // Read SVG file content using active platform adapter
        content = await getAppPlatform().files.readTextFile(path);
      }

      if (!content) {
        throw new Error('SVG file is empty');
      }

      const cleaned = stripSparrowDebugText(content);
      const sanitized = sanitizeNestingSvg(cleaned);
      setSvgContent(sanitized);
      setLoading(false);
    } catch (err: any) {
      console.error('Failed to load SVG:', err);
      setError(err.message || 'Failed to load SVG file');
      setLoading(false);
    }
  };

  // Zoom handlers
  const handleZoomIn = useCallback(() => {
    setScale(prev => Math.min(prev * 1.2, 10));
  }, []);

  const handleZoomOut = useCallback(() => {
    setScale(prev => Math.max(prev / 1.2, 0.1));
  }, []);

  const handleReset = useCallback(() => {
    setScale(1);
    setPosition({ x: 0, y: 0 });
  }, []);

  const handleFitToScreen = useCallback(() => {
    if (containerRef.current && contentRef.current) {
      const container = containerRef.current.getBoundingClientRect();
      const content = contentRef.current.getBoundingClientRect();

      const scaleX = (container.width - 40) / (content.width / scale);
      const scaleY = (container.height - 40) / (content.height / scale);
      const newScale = Math.min(scaleX, scaleY, 1);

      setScale(newScale);
      setPosition({ x: 0, y: 0 });
    }
  }, [scale]);

  // Mouse wheel zoom
  const handleWheel = useCallback((e: React.WheelEvent) => {
    e.preventDefault();
    const delta = e.deltaY > 0 ? 0.9 : 1.1;
    setScale(prev => Math.min(Math.max(prev * delta, 0.1), 10));
  }, []);

  // Pan handlers
  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    if (e.button === 0) { // Left mouse button
      setIsDragging(true);
      setDragStart({
        x: e.clientX - position.x,
        y: e.clientY - position.y
      });
    }
  }, [position]);

  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    if (isDragging) {
      setPosition({
        x: e.clientX - dragStart.x,
        y: e.clientY - dragStart.y
      });
    }
  }, [isDragging, dragStart]);

  const handleMouseUp = useCallback(() => {
    setIsDragging(false);
  }, []);

  const handleMouseLeave = useCallback(() => {
    setIsDragging(false);
  }, []);

  const handleTouchStart = useCallback(
    (e: React.TouchEvent) => {
      if (e.touches.length === 1 && scale > 1) {
        const touch = e.touches[0];
        setIsDragging(true);
        setDragStart({
          x: touch.clientX - position.x,
          y: touch.clientY - position.y,
        });
      }
    },
    [position, scale],
  );

  const handleTouchMove = useCallback(
    (e: React.TouchEvent) => {
      if (isDragging && e.touches.length === 1) {
        const touch = e.touches[0];
        setPosition({
          x: touch.clientX - dragStart.x,
          y: touch.clientY - dragStart.y,
        });
      }
    },
    [isDragging, dragStart],
  );

  const handleTouchEnd = useCallback(() => {
    setIsDragging(false);
  }, []);

  // Slider change handler
  const handleSliderChange = useCallback((_: Event, value: number | number[]) => {
    setScale(value as number);
  }, []);

  if (loading) {
    return (
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          height: '100%',
          minHeight: 400,
        }}
      >
        <CircularProgress />
      </Box>
    );
  }

  if (error) {
    return (
      <Box sx={{ p: 2 }}>
        <Alert severity="error">
          <Typography variant="body2">{error}</Typography>
        </Alert>
      </Box>
    );
  }

  if (!svgPath) {
    return (
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          height: '100%',
          minHeight: 200,
          border: '2px dashed #ccc',
          borderRadius: 1,
        }}
      >
        <Typography variant="body1" color="text.secondary">
          {t.nesting.nestingResultPlaceholder}
        </Typography>
      </Box>
    );
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      {/* Toolbar */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: isMobile ? 0.5 : 1,
          p: 0.75,
          borderBottom: '1px solid #e0e0e0',
          backgroundColor: '#f5f5f5',
          flexShrink: 0,
          flexWrap: 'nowrap',
          overflow: 'hidden',
        }}
      >
        <Tooltip title="Zoom Out">
          <IconButton
            size="small"
            onClick={handleZoomOut}
            aria-label="Zoom Out"
            sx={isMobile ? { minWidth: 36, minHeight: 36 } : undefined}
          >
            <ZoomOutIcon fontSize="small" />
          </IconButton>
        </Tooltip>

        {!isMobile && (
          <Slider
            value={scale}
            min={0.1}
            max={5}
            step={0.1}
            onChange={handleSliderChange}
            sx={{ width: 100 }}
            size="small"
          />
        )}

        <Typography
          variant="body2"
          sx={{
            minWidth: isMobile ? 42 : 50,
            textAlign: 'center',
            fontWeight: isMobile ? 700 : 400,
            fontSize: isMobile ? '0.8rem' : undefined,
          }}
        >
          {Math.round(scale * 100)}%
        </Typography>

        <Tooltip title="Zoom In">
          <IconButton
            size="small"
            onClick={handleZoomIn}
            aria-label="Zoom In"
            sx={isMobile ? { minWidth: 36, minHeight: 36 } : undefined}
          >
            <ZoomInIcon fontSize="small" />
          </IconButton>
        </Tooltip>

        <Tooltip title="Fit to Screen">
          <IconButton
            size="small"
            onClick={handleFitToScreen}
            aria-label="Fit to Screen"
            sx={isMobile ? { minWidth: 36, minHeight: 36, ml: 'auto' } : undefined}
          >
            <FitScreenIcon fontSize="small" />
          </IconButton>
        </Tooltip>

        <Tooltip title="Reset View">
          <IconButton
            size="small"
            onClick={handleReset}
            aria-label="Reset View"
            sx={isMobile ? { minWidth: 36, minHeight: 36 } : undefined}
          >
            <RestartAltIcon fontSize="small" />
          </IconButton>
        </Tooltip>

        {!isMobile && (
          <Typography variant="caption" color="text.secondary" sx={{ ml: 'auto' }}>
            Scroll to zoom, drag to pan
          </Typography>
        )}
      </Box>

      {/* SVG Container */}
      <Box
        ref={containerRef}
        sx={{
          flex: 1,
          minHeight: isMobile ? 220 : 160,
          position: 'relative',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
          border: '1px solid #e0e0e0',
          borderRadius: 1,
          backgroundColor: '#ffffff',
          cursor: isDragging ? 'grabbing' : 'grab',
          userSelect: 'none',
          touchAction: scale > 1 ? 'none' : 'pan-y',
          '& svg': {
            maxWidth: '100%',
            maxHeight: '100%',
            width: 'auto',
            height: 'auto',
            display: 'block',
          },
        }}
        onWheel={handleWheel}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseLeave}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        {showGrainIndicator && (
          <Box
            sx={{
              position: 'absolute',
              top: 8,
              left: '50%',
              transform: 'translateX(-50%)',
              zIndex: 2,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 0.5,
              px: 1.25,
              py: 0.35,
              borderRadius: 10,
              bgcolor: 'rgba(237, 108, 2, 0.1)',
              border: '1px solid rgba(237, 108, 2, 0.45)',
              color: '#b45309',
              pointerEvents: 'none',
            }}
          >
            <SwapHorizIcon sx={{ fontSize: 16 }} />
            <Typography variant="caption" fontWeight={600} sx={{ lineHeight: 1.2 }}>
              Hướng thớ tôn (0° / 180°)
            </Typography>
          </Box>
        )}
        {svgContent && (
          <div
            ref={contentRef}
            dangerouslySetInnerHTML={{ __html: svgContent }}
            style={{
              transform: `translate(${position.x}px, ${position.y}px) scale(${scale})`,
              transformOrigin: 'center center',
              width: '100%',
              height: '100%',
              display: 'flex',
              justifyContent: 'center',
              alignItems: 'center',
              padding: '20px',
            }}
          />
        )}
      </Box>
    </Box>
  );
}
