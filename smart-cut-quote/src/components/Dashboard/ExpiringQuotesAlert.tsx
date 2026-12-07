/**
 * ExpiringQuotesAlert - Dashboard banner for expiring and expired quotes
 */
import { useState, useEffect } from 'react';
import {
  Alert,
  AlertTitle,
  Box,
  Chip,
  Typography,
  IconButton,
  Collapse,
  List,
  ListItem,
  ListItemText,
  Button,
} from '@mui/material';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutline';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import { formatCurrency } from '../../lib/formatCurrency';
import { useI18n } from '../../i18n';
import { useWebGuestMode } from '../../services/webGuestMode';
import {
  getExpiringQuotes,
  getExpiredQuotes,
  type ExpiringQuote,
} from '../../services/database/quoteRepository';

export default function ExpiringQuotesAlert() {
  const { t } = useI18n();
  const guestRestricted = useWebGuestMode() !== 'none';
  const [expiring, setExpiring] = useState<ExpiringQuote[]>([]);
  const [expired, setExpired] = useState<ExpiringQuote[]>([]);
  const [expandExpiring, setExpandExpiring] = useState(false);
  const [expandExpired, setExpandExpired] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadData = async () => {
      try {
        const [exp, expd] = await Promise.all([
          getExpiringQuotes(3),
          getExpiredQuotes(),
        ]);
        setExpiring(exp);
        setExpired(expd);
      } catch (err) {
        console.error('Failed to load expiring quotes:', err);
      } finally {
        setLoading(false);
      }
    };
    loadData();
  }, []);

  if (loading || (expiring.length === 0 && expired.length === 0)) return null;

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, mb: 2 }}>
      {/* Expiring soon */}
      {expiring.length > 0 && (
        <Alert
          severity="warning"
          icon={<WarningAmberIcon />}
          action={
            <IconButton
              size="small"
              onClick={() => setExpandExpiring(!expandExpiring)}
            >
              {expandExpiring ? <ExpandLessIcon /> : <ExpandMoreIcon />}
            </IconButton>
          }
        >
          <AlertTitle>
            {t.supplementary?.expiringQuotes || 'Expiring Quotes'}
            <Chip
              label={expiring.length}
              size="small"
              color="warning"
              sx={{ ml: 1 }}
            />
          </AlertTitle>
          <Typography variant="body2">
            {expiring.length} {t.supplementary?.quotesExpiringSoon || 'quotes expiring within 3 days'}
          </Typography>
          <Collapse in={expandExpiring}>
            <List dense sx={{ mt: 1 }}>
              {expiring.map((q) => (
                <ListItem key={q.id} sx={{ py: 0 }}>
                  <ListItemText
                    primary={`${q.quote_number} — ${q.client_name || 'N/A'}`}
                    secondary={`${guestRestricted ? '•••' : formatCurrency(q.total)} • Hết hạn: ${new Date(q.expiry_date).toLocaleDateString('vi-VN')}`}
                    primaryTypographyProps={{ variant: 'body2' }}
                    secondaryTypographyProps={{ variant: 'caption' }}
                  />
                </ListItem>
              ))}
            </List>
          </Collapse>
        </Alert>
      )}

      {/* Already expired */}
      {expired.length > 0 && (
        <Alert
          severity="error"
          icon={<ErrorOutlineIcon />}
          action={
            <IconButton
              size="small"
              onClick={() => setExpandExpired(!expandExpired)}
            >
              {expandExpired ? <ExpandLessIcon /> : <ExpandMoreIcon />}
            </IconButton>
          }
        >
          <AlertTitle>
            {t.supplementary?.expiredQuotes || 'Expired Quotes'}
            <Chip
              label={expired.length}
              size="small"
              color="error"
              sx={{ ml: 1 }}
            />
          </AlertTitle>
          <Typography variant="body2">
            {expired.length} báo giá đã hết hạn
          </Typography>
          <Collapse in={expandExpired}>
            <List dense sx={{ mt: 1 }}>
              {expired.map((q) => (
                <ListItem key={q.id} sx={{ py: 0 }}>
                  <ListItemText
                    primary={`${q.quote_number} — ${q.client_name || 'N/A'}`}
                    secondary={`${guestRestricted ? '•••' : formatCurrency(q.total)} • Hết hạn: ${new Date(q.expiry_date).toLocaleDateString('vi-VN')}`}
                    primaryTypographyProps={{ variant: 'body2' }}
                    secondaryTypographyProps={{ variant: 'caption' }}
                  />
                  <Button
                    size="small"
                    color="error"
                    variant="text"
                    sx={{ fontSize: '0.7rem' }}
                  >
                    {t.supplementary?.markExpired || 'Mark Expired'}
                  </Button>
                </ListItem>
              ))}
            </List>
          </Collapse>
        </Alert>
      )}
    </Box>
  );
}
