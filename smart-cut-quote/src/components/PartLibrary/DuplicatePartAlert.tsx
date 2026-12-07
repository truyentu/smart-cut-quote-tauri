/**
 * DuplicatePartAlert - shows when a part was previously quoted
 */
import { Alert, AlertTitle, Box, Typography, Button } from '@mui/material';
import HistoryIcon from '@mui/icons-material/History';
import { formatCurrency } from '../../lib/formatCurrency';
import { useWebGuestMode } from '../../services/webGuestMode';

export interface DuplicateMatch {
  quoteNumber: string;
  quoteDate: string;
  unitPrice: number;
  quantity: number;
  clientName: string;
}

interface Props {
  matches: DuplicateMatch[];
  onReusePrice?: (unitPrice: number) => void;
}

export default function DuplicatePartAlert({ matches, onReusePrice }: Props) {
  const guestRestricted = useWebGuestMode() !== 'none';
  if (!matches.length || guestRestricted) return null;

  const latest = matches[0];
  const dateStr = new Date(latest.quoteDate).toLocaleDateString('vi-VN');

  return (
    <Alert
      severity="info"
      icon={<HistoryIcon />}
      sx={{ py: 0.5, '& .MuiAlert-message': { width: '100%' } }}
    >
      <AlertTitle sx={{ fontSize: '0.8rem', mb: 0.5 }}>Đã báo giá trước đó</AlertTitle>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <Typography variant="caption">
          {latest.quoteNumber} • {dateStr} • {formatCurrency(latest.unitPrice)}/pc
          {latest.clientName ? ` • ${latest.clientName}` : ''}
        </Typography>
        {onReusePrice && (
          <Button
            size="small"
            variant="text"
            sx={{ fontSize: '0.7rem', minWidth: 'auto', ml: 1 }}
            onClick={() => onReusePrice(latest.unitPrice)}
          >
            Dùng giá cũ
          </Button>
        )}
      </Box>
    </Alert>
  );
}
