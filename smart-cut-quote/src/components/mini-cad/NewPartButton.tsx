import Button from '@mui/material/Button';
import { useNavigate } from 'react-router-dom';
import { useI18n } from '../../i18n';
import { openCadFromQuote } from './workspaceSession';
import type { CadOrigin } from './quoteBridge';

export default function NewPartButton({ origin }: { origin: CadOrigin['route'] }) {
  const navigate = useNavigate();
  const language = useI18n((s) => s.language);
  return (
    <Button
      variant="outlined"
      onClick={() => {
        openCadFromQuote(origin);
        navigate('/cad');
      }}
    >
      {language === 'vi' ? 'Vẽ part mới' : 'Draw New Part'}
    </Button>
  );
}
