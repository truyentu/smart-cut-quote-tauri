import React, { useEffect, useState } from 'react';
import Button from '@mui/material/Button';
import PhotoCameraIcon from '@mui/icons-material/PhotoCamera';
import { useI18n } from '../../../i18n';
import { PhotoToCadModal } from './PhotoToCadModal';

export interface PhotoToCadButtonProps {
  origin: '/upload' | '/library';
  /** Dropped filesystem image paths forwarded from Tauri file-drop */
  externalQueuePaths?: string[];
  onClearExternalPaths?: () => void;
  onAddedToQuote?: (addedIds: string[], meta?: { hasRemainingPending: boolean }) => void;
}

export const PhotoToCadButton: React.FC<PhotoToCadButtonProps> = ({
  origin,
  externalQueuePaths,
  onClearExternalPaths,
  onAddedToQuote,
}) => {
  const [open, setOpen] = useState(false);
  const language = useI18n((s) => s.language);

  // Auto-open modal whenever external image paths are dropped onto /upload
  useEffect(() => {
    if (externalQueuePaths && externalQueuePaths.length > 0) {
      setOpen(true);
    }
  }, [externalQueuePaths]);

  return (
    <>
      <Button
        variant="outlined"
        color="primary"
        startIcon={<PhotoCameraIcon />}
        data-testid={`photo-to-cad-trigger-${origin === '/upload' ? 'upload' : 'library'}`}
        onClick={() => setOpen(true)}
      >
        {language === 'vi' ? 'Từ ảnh chụp' : 'From Photo'}
      </Button>

      <PhotoToCadModal
        open={open}
        onClose={() => setOpen(false)}
        origin={origin}
        initialPaths={externalQueuePaths}
        onClearInitialInputs={onClearExternalPaths}
        onAddedToQuote={(ids, meta) => {
          onAddedToQuote?.(ids, meta);
          if (!meta?.hasRemainingPending) {
            setOpen(false);
          }
        }}
      />
    </>
  );
};

export default PhotoToCadButton;
