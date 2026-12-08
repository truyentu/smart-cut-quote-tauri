/**
 * Split Preview Panel Component
 *
 * Main container for the split preview feature.
 * Shows:
 * - Left panel: Selected extracted part (PartViewer)
 * - Right panel: Original DXF with highlighted part + text annotations
 * - Bottom: Material selector + Quantity input + Apply button
 *
 * Uses react-resizable-panels for resizable split view.
 */

import { useState, useCallback, useEffect } from 'react';
import { Panel, PanelGroup, PanelResizeHandle } from 'react-resizable-panels';
import { Box, Typography, Paper } from '@mui/material';
import PartViewer from '../Viewer/PartViewer';
import OriginalDxfViewer from './OriginalDxfViewer';
import PartConfigurationPanel from './PartConfigurationPanel';
import type {
  DetectedPart,
  OriginalDxfData,
  PartConfiguration,
  SplitPreviewMaterial,
} from '../../lib/dxf-converter/types';
import { useI18n } from '../../i18n';
import type { MaterialSelectionPrefs } from '../../utils/materialSelectionMode';

interface SplitPreviewPanelProps {
  /** Part being previewed */
  selectedPart: DetectedPart;

  /** Original DXF data (all parts + text) */
  originalDxfData: OriginalDxfData;

  /** List of materials from database */
  materials: SplitPreviewMaterial[];

  /** Callback when user clicks Next/Apply configuration */
  onApplyConfiguration: (config: PartConfiguration) => void;

  /** Optional live auto-save callback when material or quantity changes */
  onLiveConfigChange?: (patch: {
    material?: { group: string; grade: string; thickness: number };
    quantity: number;
  }) => void;

  /** Current configuration (if already exists) */
  existingConfig?: PartConfiguration;

  /** Initial quantity even if material is not yet assigned */
  existingQuantity?: number;

  /** Total parts count (for display) */
  totalParts?: number;

  /** Current part index (for display) */
  currentPartIndex?: number;

  /** Workshop quick material selection preferences */
  selectionPrefs?: MaterialSelectionPrefs;
}

export default function SplitPreviewPanel({
  selectedPart,
  originalDxfData,
  materials,
  onApplyConfiguration,
  onLiveConfigChange,
  existingConfig,
  existingQuantity,
  totalParts,
  currentPartIndex,
  selectionPrefs,
}: SplitPreviewPanelProps) {
  const { t } = useI18n();
  // State for configuration
  const [selectedMaterial, setSelectedMaterial] = useState<{
    group: string;
    grade: string;
    thickness: number;
  } | undefined>(existingConfig?.material);

  const [quantity, setQuantity] = useState<number>(existingConfig?.quantity || existingQuantity || 1);
  const [isApplying, setIsApplying] = useState(false);

  // Sync state when existingConfig or selectedPart changes (for navigation back or part switching)
  useEffect(() => {
    setSelectedMaterial(existingConfig?.material);
    setQuantity(existingConfig?.quantity || existingQuantity || 1);
  }, [existingConfig, existingQuantity, selectedPart.id]);

  const handleMaterialChangeLive = useCallback(
    (nextMat: { group: string; grade: string; thickness: number } | undefined) => {
      setSelectedMaterial(nextMat);
      if (onLiveConfigChange && nextMat?.group && nextMat?.grade && nextMat?.thickness > 0) {
        onLiveConfigChange({ material: nextMat, quantity });
      }
    },
    [onLiveConfigChange, quantity],
  );

  const handleQuantityChangeLive = useCallback(
    (nextQty: number) => {
      setQuantity(nextQty);
      if (onLiveConfigChange && nextQty > 0) {
        onLiveConfigChange({
          material:
            selectedMaterial?.group && selectedMaterial?.grade && selectedMaterial?.thickness > 0
              ? selectedMaterial
              : undefined,
          quantity: nextQty,
        });
      }
    },
    [onLiveConfigChange, selectedMaterial],
  );

  // Handle apply
  const handleApply = useCallback(() => {
    if (!selectedMaterial?.group || !selectedMaterial?.grade || !selectedMaterial?.thickness) {
      return;
    }

    setIsApplying(true);

    const config: PartConfiguration = {
      partId: selectedPart.id,
      partName: `Part_${selectedPart.id + 1}`,
      material: selectedMaterial,
      quantity,
      configuredAt: new Date(),
    };

    // Call the callback
    onApplyConfiguration(config);

    // Reset applying state (in real app, might want to wait for confirmation)
    setTimeout(() => setIsApplying(false), 300);
  }, [selectedPart, selectedMaterial, quantity, onApplyConfiguration]);

  // Calculate part dimensions
  const partWidth = selectedPart.boundingBox.maxX - selectedPart.boundingBox.minX;
  const partHeight = selectedPart.boundingBox.maxY - selectedPart.boundingBox.minY;

  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        border: '1px solid #e0e0e0',
        borderRadius: 1,
        overflow: 'hidden',
        backgroundColor: '#fff',
      }}
    >
      {/* Header */}
      <Box
        sx={{
          px: 2,
          py: 1,
          backgroundColor: '#f5f5f5',
          borderBottom: '1px solid #e0e0e0',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Typography variant="subtitle1" fontWeight={600}>
            {t.upload.preview}
          </Typography>
          {totalParts !== undefined && currentPartIndex !== undefined && (
            <Typography variant="body2" color="text.secondary">
              ({t.splitPreview.partOf.replace('{current}', String(currentPartIndex + 1)).replace('{total}', String(totalParts))})
            </Typography>
          )}
        </Box>
        <Typography variant="caption" color="text.secondary">
          Drag the divider to resize panels
        </Typography>
      </Box>

      {/* Split Panels */}
      <Box sx={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
        <PanelGroup direction="horizontal">
          {/* Left Panel: Selected Part */}
          <Panel defaultSize={50} minSize={25}>
            <Box
              sx={{
                height: '100%',
                display: 'flex',
                flexDirection: 'column',
                backgroundColor: '#fff',
              }}
            >
              {/* Panel Header */}
              <Box
                sx={{
                  px: 1.5,
                  py: 0.75,
                  backgroundColor: '#fafafa',
                  borderBottom: '1px solid #e0e0e0',
                }}
              >
                <Typography variant="caption" fontWeight={500} color="text.secondary">
                  Selected Part (Extracted)
                </Typography>
              </Box>

              {/* Part Viewer */}
              <Box
                sx={{
                  flex: 1,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  p: { xs: 1, xl: 2 },
                  overflow: 'auto',
                }}
              >
                <PartViewer
                  key={`part-${selectedPart.id}-${selectedPart.exterior.length}`}
                  exterior={selectedPart.exterior}
                  holes={selectedPart.holes}
                  internalLines={selectedPart.internalLines}
                  boundingBox={selectedPart.boundingBox}
                  width={240}
                  height={240}
                  showDimensions={false}
                  showHideInternalToggle={true}
                />

                {/* Part Info */}
                <Paper
                  variant="outlined"
                  sx={{
                    mt: 1,
                    px: 2,
                    py: 1,
                    backgroundColor: '#f5f5f5',
                    textAlign: 'center',
                  }}
                >
                  <Typography variant="body2" fontWeight={500}>
                    {partWidth.toFixed(1)} x {partHeight.toFixed(1)} mm
                  </Typography>
                  {selectedPart.holes.length > 0 && (
                    <Typography variant="caption" color="text.secondary">
                      {selectedPart.holes.length} hole(s)
                    </Typography>
                  )}
                  {selectedPart.internalLines.length > 0 && (
                    <Typography variant="caption" color="text.secondary" sx={{ ml: 1 }}>
                      {selectedPart.internalLines.length} internal line(s)
                    </Typography>
                  )}
                </Paper>
              </Box>
            </Box>
          </Panel>

          {/* Resize Handle */}
          <PanelResizeHandle
            style={{
              width: 8,
              backgroundColor: '#e0e0e0',
              cursor: 'col-resize',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'background-color 0.2s',
            }}
            className="resize-handle"
          >
            <Box
              sx={{
                width: 2,
                height: 40,
                backgroundColor: '#999',
                borderRadius: '1px',
              }}
            />
          </PanelResizeHandle>

          {/* Right Panel: Original DXF */}
          <Panel defaultSize={50} minSize={25}>
            <Box
              sx={{
                height: '100%',
                display: 'flex',
                flexDirection: 'column',
                backgroundColor: '#fff',
              }}
            >
              {/* Panel Header */}
              <Box
                sx={{
                  px: 1.5,
                  py: 0.75,
                  backgroundColor: '#fafafa',
                  borderBottom: '1px solid #e0e0e0',
                }}
              >
                <Typography variant="caption" fontWeight={500} color="text.secondary">
                  Original DXF (All Parts + Annotations)
                </Typography>
              </Box>

              {/* Original DXF Viewer */}
              <Box sx={{ flex: 1, minHeight: 0, position: 'relative', overflow: 'hidden' }}>
                <OriginalDxfViewer
                  originalData={originalDxfData}
                  highlightedPartId={selectedPart.id}
                  highlightColor="#2196F3"
                  showTextEntities={true}
                  textColor="#E91E63"
                />
              </Box>
            </Box>
          </Panel>
        </PanelGroup>
      </Box>

      {/* Configuration Panel */}
      <PartConfigurationPanel
        materials={materials}
        selectedMaterial={selectedMaterial}
        onMaterialChange={handleMaterialChangeLive}
        quantity={quantity}
        onQuantityChange={handleQuantityChangeLive}
        onApply={handleApply}
        isLoading={isApplying}
        selectionPrefs={selectionPrefs}
        autoSave={Boolean(onLiveConfigChange)}
        hasNextPart={
          totalParts !== undefined &&
          currentPartIndex !== undefined &&
          currentPartIndex < totalParts - 1
        }
      />
    </Box>
  );
}
