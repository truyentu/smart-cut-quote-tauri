import React from 'react';
import { Card, CardContent, Typography, Box, Chip } from '@mui/material';

interface BatchThumbnailCardProps {
  batchKey: string;
  materialGroup: string;
  materialGrade: string;
  materialThickness: number;
  filesCount: number;
  utilization: number | null;
  itemsPlaced: number | null;
  svgUrl: string | null;
  isSelected: boolean;
  isSuccess: boolean;
  onClick: () => void;
}

const BatchThumbnailCard: React.FC<BatchThumbnailCardProps> = ({
  materialGroup,
  materialGrade,
  materialThickness,
  filesCount,
  utilization,
  itemsPlaced,
  svgUrl,
  isSelected,
  isSuccess,
  onClick,
}) => {
  const getUtilizationColor = (util: number): 'success' | 'warning' | 'error' => {
    if (util >= 75) return 'success';
    if (util >= 50) return 'warning';
    return 'error';
  };

  return (
    <Card
      onClick={onClick}
      sx={{
        width: 200,
        minWidth: 200,
        cursor: 'pointer',
        border: isSelected ? '2px solid #1976d2' : '1px solid #e0e0e0',
        opacity: isSuccess ? 1 : 0.5,
        transition: 'all 0.2s ease',
        '&:hover': {
          boxShadow: 3,
          borderColor: isSelected ? '#1976d2' : '#90caf9',
        },
      }}
    >
      {/* SVG Thumbnail */}
      <Box
        sx={{
          height: 120,
          overflow: 'hidden',
          bgcolor: '#fafafa',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          borderBottom: '1px solid #eee',
        }}
      >
        {svgUrl && isSuccess ? (
          <img
            src={svgUrl}
            alt={`Nesting ${materialGroup}`}
            style={{ width: '100%', height: '100%', objectFit: 'contain' }}
          />
        ) : (
          <Typography color="error" variant="caption">
            {isSuccess ? 'No preview' : 'Failed'}
          </Typography>
        )}
      </Box>

      {/* Card Content */}
      <CardContent sx={{ p: 1, '&:last-child': { pb: 1 } }}>
        <Typography variant="subtitle2" noWrap title={`${materialGroup} ${materialGrade}`}>
          {materialGroup} {materialGrade}
        </Typography>
        <Typography variant="caption" color="text.secondary" display="block">
          {materialThickness}mm — {filesCount} parts
        </Typography>
        <Box sx={{ display: 'flex', gap: 0.5, mt: 0.5, flexWrap: 'wrap' }}>
          {utilization !== null && (
            <Chip
              label={`${(utilization * 100).toFixed(1)}%`}
              size="small"
              color={getUtilizationColor(utilization * 100)}
              sx={{ height: 20, fontSize: '0.7rem' }}
            />
          )}
          {itemsPlaced !== null && (
            <Chip
              label={`${itemsPlaced} pcs`}
              size="small"
              variant="outlined"
              sx={{ height: 20, fontSize: '0.7rem' }}
            />
          )}
        </Box>
      </CardContent>
    </Card>
  );
};

export default BatchThumbnailCard;
