import { useState } from 'react';
import Button from '@mui/material/Button';
import { useNavigate, type NavigateFunction } from 'react-router-dom';
import { captureQuoteEdit } from './quoteEditBridge';
import { queueQuoteEdit } from './workspaceSession';
import type { CadOrigin } from './quoteBridge';

export function queueAndNavigateToMiniCad(
  navigate: NavigateFunction,
  fileId: string,
  origin: CadOrigin['route'],
  options?: { autoOpenContourRepair?: boolean },
) {
  const target = captureQuoteEdit(fileId, origin);
  queueQuoteEdit(target);
  navigate('/cad', {
    state: {
      cadEditId: target.handoffId,
      ...(options?.autoOpenContourRepair ? { autoOpenContourRepair: true } : {}),
    },
  });
}

export default function EditInCadButton({ fileId, origin }: { fileId: string; origin: CadOrigin['route'] }) {
  const navigate = useNavigate(), [error, setError] = useState('');
  return <span><Button size="small" aria-label="Edit in Mini CAD" onClick={event => {
    event.stopPropagation();
    try { queueAndNavigateToMiniCad(navigate, fileId, origin); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
  }}>Mini CAD</Button>{error && <span role="alert">{error}</span>}</span>;
}
