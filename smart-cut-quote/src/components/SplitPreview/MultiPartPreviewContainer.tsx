/**
 * Multi-Part Preview Container
 *
 * Container component that integrates SplitPreviewPanel with:
 * - Material loading from database
 * - Part selection state management
 * - Configuration storage
 */

import { useState, useEffect, useCallback, useMemo } from 'react';
import { Box, Typography, Chip, IconButton, Tooltip, Alert } from '@mui/material';
import NavigateBeforeIcon from '@mui/icons-material/NavigateBefore';
import NavigateNextIcon from '@mui/icons-material/NavigateNext';
import SplitPreviewPanel from './SplitPreviewPanel';
import { getAllMaterials } from '../../services/database/materialRepository';
import { getSettings } from '../../services/pricingServiceV2';
import { useQuoteStore } from '../../stores/quoteStore';
import type { MaterialStock } from '../../services/database/types';
import {
  buildDxfMaterialFieldsFromStock,
  DEFAULT_MATERIAL_SELECTION_PREFS,
  extractMaterialSelectionPrefs,
  type MaterialSelectionPrefs,
} from '../../utils/materialSelectionMode';
import type {
  DetectedPart,
  OriginalDxfData,
  PartConfiguration,
  SplitPreviewMaterial,
  PointTuple,
  BoundingBox,
  InternalLine,
} from '../../lib/dxf-converter/types';

/**
 * Part data from DxfFile
 */
interface PartData {
  id: number;
  /** Detection ID from multiPartDetector - used for partEntityMapping lookup */
  detectionId?: number;
  exterior: PointTuple[];
  holes: PointTuple[][];
  internalLines: InternalLine[];
  boundingBox: BoundingBox;
  /** File ID in quoteStore for syncing configuration */
  fileId?: string;
}

interface MultiPartPreviewContainerProps {
  /** Array of parts to preview */
  parts: PartData[];

  /** Original DXF data for the split view */
  originalDxfData: OriginalDxfData;

  /** Original file name */
  fileName: string;

  /** Callback when configuration is applied */
  onConfigurationApplied?: (config: PartConfiguration) => void;

  /** Selected part index from parent (for sync with file list) */
  selectedPartIndex?: number;

  /** Callback when part selection changes in SplitPreview */
  onPartIndexChange?: (index: number) => void;
}

export default function MultiPartPreviewContainer({
  parts,
  originalDxfData,
  fileName: _fileName,
  onConfigurationApplied,
  selectedPartIndex: externalSelectedPartIndex,
  onPartIndexChange,
}: MultiPartPreviewContainerProps) {
  // State - use external index if provided, otherwise internal state
  const [internalSelectedPartIndex, setInternalSelectedPartIndex] = useState(0);

  // Use external index if provided
  const selectedPartIndex = externalSelectedPartIndex ?? internalSelectedPartIndex;

  // Update handler that notifies parent
  const setSelectedPartIndex = (index: number) => {
    setInternalSelectedPartIndex(index);
    if (onPartIndexChange) {
      onPartIndexChange(index);
    }
  };
  const [materials, setMaterials] = useState<SplitPreviewMaterial[]>([]);
  const [dbMaterials, setDbMaterials] = useState<MaterialStock[]>([]);
  const [selectionPrefs, setSelectionPrefs] = useState<MaterialSelectionPrefs>(
    DEFAULT_MATERIAL_SELECTION_PREFS
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Get files and updateFile from quoteStore to sync configuration
  const files = useQuoteStore((state) => state.files);
  const updateFile = useQuoteStore((state) => state.updateFile);

  // Get existing configuration for a part from store (sync with Part Library)
  const getExistingConfigFromStore = useCallback((partIndex: number): PartConfiguration | undefined => {
    const part = parts[partIndex];
    if (!part?.fileId) return undefined;

    const file = files.find(f => f.id === part.fileId);
    if (!file || !file.materialGroup || !file.materialGrade || !file.materialThickness) {
      return undefined;
    }

    return {
      partId: partIndex,
      partName: `Part_${partIndex + 1}`,
      material: {
        group: file.materialGroup,
        grade: file.materialGrade,
        thickness: file.materialThickness,
      },
      quantity: file.quantity || 1,
      configuredAt: new Date(),
    };
  }, [parts, files]);

  // Check if part is configured (has material data in store)
  const isPartConfigured = useCallback((index: number): boolean => {
    const part = parts[index];
    if (!part?.fileId) return false;

    const file = files.find(f => f.id === part.fileId);
    return !!(file?.materialGroup && file?.materialGrade && file?.materialThickness);
  }, [parts, files]);

  // Count configured parts
  const configuredCount = parts.filter((_, idx) => isPartConfigured(idx)).length;

  // Load materials on mount
  useEffect(() => {
    loadMaterials();
  }, []);

  const loadMaterials = async () => {
    try {
      setLoading(true);
      const [loadedDbMaterials, appSettings] = await Promise.all([
        getAllMaterials(),
        getSettings().catch(() => null),
      ]);
      setDbMaterials(loadedDbMaterials);
      setSelectionPrefs(extractMaterialSelectionPrefs(appSettings));

      // Convert to SplitPreviewMaterial format
      const splitMaterials: SplitPreviewMaterial[] = loadedDbMaterials.map((mat: MaterialStock) => ({
        id: mat.id,
        group: mat.name, // 'name' is used as group (Steel, Aluminum, etc.)
        grade: mat.grade,
        thickness: mat.thickness,
        thicknessDisplay: `${mat.thickness}mm`,
        pricePerKg: mat.price_per_kg,
        density: mat.density,
      }));

      setMaterials(splitMaterials);
      setError(null);
    } catch (err) {
      console.error('Error loading materials:', err);
      setError('Failed to load materials from database');
    } finally {
      setLoading(false);
    }
  };

  const existingConfigForSelectedPart = useMemo(
    () => getExistingConfigFromStore(selectedPartIndex),
    [getExistingConfigFromStore, selectedPartIndex]
  );

  const existingQuantityForSelectedPart = useMemo(() => {
    const part = parts[selectedPartIndex];
    if (!part?.fileId) return 1;
    const file = files.find((f) => f.id === part.fileId);
    return file?.quantity || 1;
  }, [parts, selectedPartIndex, files]);

  // Convert part data to DetectedPart format
  // IMPORTANT: Use parts[selectedPartIndex].detectionId for partEntityMapping lookup,
  // NOT parts[selectedPartIndex].id (array index) which won't match the map keys
  const selectedPart: DetectedPart | null = parts[selectedPartIndex]
    ? {
        // Use detectionId for partEntityMapping lookup, fallback to id if not available
        id: parts[selectedPartIndex].detectionId ?? parts[selectedPartIndex].id,
        exterior: parts[selectedPartIndex].exterior,
        holes: parts[selectedPartIndex].holes,
        internalLines: parts[selectedPartIndex].internalLines,
        boundingBox: parts[selectedPartIndex].boundingBox,
        sourceContourIndices: [],
      }
    : null;

  // Debug logging for mismatch issue
  console.log('🔍 MultiPartPreviewContainer debug:', {
    selectedPartIndex,
    partId: parts[selectedPartIndex]?.id,
    detectionId: parts[selectedPartIndex]?.detectionId,
    selectedPartId: selectedPart?.id,
    selectedPartBbox: selectedPart?.boundingBox,
    allPartsInfo: parts.map((p, idx) => ({
      idx,
      id: p.id,
      detectionId: p.detectionId,
      exteriorLength: p.exterior.length,
      bbox: p.boundingBox,
    })),
    partEntityMappingKeys: originalDxfData.partEntityMapping ? Array.from(originalDxfData.partEntityMapping.keys()) : [],
  });

  // Live auto-save when material or quantity changes in SplitPreviewPanel
  const handleLiveConfigChange = useCallback(
    (patch: {
      material?: { group: string; grade: string; thickness: number };
      quantity: number;
    }) => {
      const currentPart = parts[selectedPartIndex];
      if (!currentPart?.fileId) return;

      if (patch.material?.group && patch.material?.grade && patch.material?.thickness > 0) {
        const spec = dbMaterials.find(
          (m) =>
            m.name === patch.material!.group &&
            m.grade === patch.material!.grade &&
            Math.abs(Number(m.thickness) - Number(patch.material!.thickness)) <= 0.05,
        );
        updateFile(currentPart.fileId, {
          ...(spec
            ? buildDxfMaterialFieldsFromStock(spec)
            : {
                materialGroup: patch.material.group,
                materialGrade: patch.material.grade,
                materialThickness: patch.material.thickness,
              }),
          quantity: patch.quantity,
        });
      } else {
        updateFile(currentPart.fileId, { quantity: patch.quantity });
      }
    },
    [selectedPartIndex, parts, dbMaterials, updateFile],
  );

  // Handle configuration apply - sync directly to quoteStore (no local state needed)
  const handleApplyConfiguration = useCallback(
    (config: PartConfiguration) => {
      // Sync configuration to quoteStore if fileId is available
      const currentPart = parts[selectedPartIndex];
      if (currentPart?.fileId && config.material) {
        const mat = config.material;
        const spec = dbMaterials.find(
          (m) =>
            m.name === mat.group &&
            m.grade === mat.grade &&
            Math.abs(Number(m.thickness) - Number(mat.thickness)) <= 0.05,
        );
        updateFile(currentPart.fileId, {
          ...(spec
            ? buildDxfMaterialFieldsFromStock(spec)
            : {
                materialGroup: mat.group,
                materialGrade: mat.grade,
                materialThickness: mat.thickness,
              }),
          quantity: config.quantity,
        });
      }

      // Notify parent
      if (onConfigurationApplied) {
        onConfigurationApplied(config);
      }

      // Auto-advance to next part if available
      if (selectedPartIndex < parts.length - 1) {
        setSelectedPartIndex(selectedPartIndex + 1);
      }
    },
    [selectedPartIndex, parts, dbMaterials, onConfigurationApplied, updateFile]
  );

  // Navigation handlers
  const handlePrevPart = () => {
    if (selectedPartIndex > 0) {
      setSelectedPartIndex(selectedPartIndex - 1);
    }
  };

  const handleNextPart = () => {
    if (selectedPartIndex < parts.length - 1) {
      setSelectedPartIndex(selectedPartIndex + 1);
    }
  };

  if (loading) {
    return (
      <Box sx={{ p: 3, textAlign: 'center' }}>
        <Typography color="text.secondary">Loading materials...</Typography>
      </Box>
    );
  }

  if (error) {
    return (
      <Alert severity="warning" sx={{ m: 2 }}>
        {error}. Using empty material list.
      </Alert>
    );
  }

  if (!selectedPart) {
    return (
      <Box sx={{ p: 3, textAlign: 'center' }}>
        <Typography color="text.secondary">No parts to preview</Typography>
      </Box>
    );
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* Part Navigation Bar */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 1,
          py: 1,
          px: 2,
          backgroundColor: '#f0f7ff',
          borderBottom: '1px solid #e0e0e0',
        }}
      >
        <Tooltip title="Previous Part">
          <span>
            <IconButton
              size="small"
              onClick={handlePrevPart}
              disabled={selectedPartIndex === 0}
            >
              <NavigateBeforeIcon />
            </IconButton>
          </span>
        </Tooltip>

        {/* Part Chips */}
        <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap', justifyContent: 'center' }}>
          {parts.map((_, index) => (
            <Chip
              key={index}
              label={`Part ${index + 1}`}
              size="small"
              onClick={() => setSelectedPartIndex(index)}
              color={index === selectedPartIndex ? 'primary' : 'default'}
              variant={index === selectedPartIndex ? 'filled' : 'outlined'}
              sx={{
                minWidth: 70,
                '& .MuiChip-label': {
                  position: 'relative',
                },
                ...(isPartConfigured(index) && {
                  '&::after': {
                    content: '"✓"',
                    position: 'absolute',
                    right: -2,
                    top: -2,
                    fontSize: '10px',
                    color: 'success.main',
                  },
                }),
              }}
            />
          ))}
        </Box>

        <Tooltip title="Next Part">
          <span>
            <IconButton
              size="small"
              onClick={handleNextPart}
              disabled={selectedPartIndex === parts.length - 1}
            >
              <NavigateNextIcon />
            </IconButton>
          </span>
        </Tooltip>

        {/* Progress indicator */}
        <Typography variant="caption" color="text.secondary" sx={{ ml: 2 }}>
          {configuredCount}/{parts.length} configured
        </Typography>
      </Box>

      {/* Split Preview Panel */}
      <Box sx={{ flex: 1, minHeight: 0 }}>
        <SplitPreviewPanel
          key={`panel-${selectedPartIndex}-${selectedPart.exterior.length}-${selectedPart.boundingBox.width}`}
          selectedPart={selectedPart}
          originalDxfData={originalDxfData}
          materials={materials}
          onApplyConfiguration={handleApplyConfiguration}
          onLiveConfigChange={handleLiveConfigChange}
          existingConfig={existingConfigForSelectedPart}
          existingQuantity={existingQuantityForSelectedPart}
          totalParts={parts.length}
          currentPartIndex={selectedPartIndex}
          selectionPrefs={selectionPrefs}
        />
      </Box>
    </Box>
  );
}
