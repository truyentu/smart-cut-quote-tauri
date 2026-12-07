/**
 * QuoteRevisionHistory - Popover showing revision list for a quote
 */
import { useState } from 'react';
import {
  Box,
  Button,
  Popover,
  Typography,
  List,
  ListItem,
  ListItemIcon,
  ListItemText,
  Chip,
  Divider,
  CircularProgress,
} from '@mui/material';
import HistoryIcon from '@mui/icons-material/History';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import { formatCurrency } from '../../lib/formatCurrency';
import { useI18n } from '../../i18n';
import { useWebGuestMode } from '../../services/webGuestMode';
import { getQuoteRevisions, QuoteRevision } from '../../services/database/quoteRepository';

interface Props {
  quoteId: string;
  currentRevision: number;
}

export default function QuoteRevisionHistory({ quoteId, currentRevision }: Props) {
  const { t } = useI18n();
  const guestRestricted = useWebGuestMode() !== 'none';
  const [anchorEl, setAnchorEl] = useState<HTMLButtonElement | null>(null);
  const [revisions, setRevisions] = useState<QuoteRevision[]>([]);
  const [loading, setLoading] = useState(false);

  const handleOpen = async (event: React.MouseEvent<HTMLButtonElement>) => {
    setAnchorEl(event.currentTarget);
    setLoading(true);
    try {
      const data = await getQuoteRevisions(quoteId);
      setRevisions(data);
    } catch (err) {
      console.error('Failed to load revisions:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleClose = () => {
    setAnchorEl(null);
  };

  const open = Boolean(anchorEl);

  return (
    <>
      <Button
        size="small"
        variant="outlined"
        startIcon={<HistoryIcon />}
        onClick={handleOpen}
        sx={{ textTransform: 'none' }}
      >
        v{currentRevision}
      </Button>

      <Popover
        open={open}
        anchorEl={anchorEl}
        onClose={handleClose}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        transformOrigin={{ vertical: 'top', horizontal: 'left' }}
      >
        <Box sx={{ p: 2, minWidth: 320, maxWidth: 400 }}>
          <Typography variant="subtitle2" gutterBottom>
            {t.supplementary?.revisionHistory || 'Revision History'}
          </Typography>
          <Divider sx={{ mb: 1 }} />

          {loading ? (
            <Box sx={{ display: 'flex', justifyContent: 'center', py: 2 }}>
              <CircularProgress size={24} />
            </Box>
          ) : revisions.length === 0 ? (
            <Typography variant="body2" color="text.secondary" sx={{ py: 2, textAlign: 'center' }}>
              {t.supplementary?.noRevisions || 'No revisions yet'}
            </Typography>
          ) : (
            <List dense disablePadding>
              {revisions.map((rev, index) => (
                <ListItem key={rev.id} sx={{ py: 0.5 }}>
                  <ListItemIcon sx={{ minWidth: 32 }}>
                    {index === 0 ? (
                      <CheckCircleIcon color="success" fontSize="small" />
                    ) : (
                      <HistoryIcon color="disabled" fontSize="small" />
                    )}
                  </ListItemIcon>
                  <ListItemText
                    primary={
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <Typography variant="body2">
                          v{rev.revision_number}
                        </Typography>
                        {index === 0 && (
                          <Chip
                            label={t.supplementary?.currentVersion || 'Current'}
                            size="small"
                            color="primary"
                            sx={{ height: 20, fontSize: '0.65rem' }}
                          />
                        )}
                        <Typography variant="body2" color="primary">
                          {guestRestricted ? '•••' : formatCurrency(rev.total)}
                        </Typography>
                      </Box>
                    }
                    secondary={
                      <Box>
                        <Typography variant="caption" color="text.secondary">
                          {new Date(rev.created_at).toLocaleString('vi-VN')}
                        </Typography>
                        {rev.change_summary && (
                          <Typography variant="caption" display="block" color="text.secondary">
                            {rev.change_summary}
                          </Typography>
                        )}
                      </Box>
                    }
                  />
                </ListItem>
              ))}
            </List>
          )}
        </Box>
      </Popover>
    </>
  );
}
