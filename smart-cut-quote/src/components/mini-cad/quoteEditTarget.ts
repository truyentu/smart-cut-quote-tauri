import type { DxfFile } from '../../types/quote';
import type { CadOrigin } from './quoteBridge';

export interface QuoteEditTarget extends CadOrigin {
  handoffId: string; fileId: string; sourcePath: string; files: DxfFile[]; signature: string;
}
export const sourcePathOf = (f: DxfFile) => f.originalFilePath || f.path;
export const pathKey = (p: string) => p.replace(/^\\\\\?\\/, '').replace(/\\/g, '/').toLowerCase();
export function quoteEditGroup(files: DxfFile[], fileId: string): DxfFile[] {
  const selected = files.find(f => f.id === fileId);
  if (!selected) throw new Error('Part đích không còn trong báo giá.');
  if (!selected.isFromMultiPart) return [selected];
  if (!selected.parentFileId) throw new Error('Thiếu identity nhóm multipart.');
  const group = files.filter(f => f.parentFileId === selected.parentFileId);
  if (group.some(f => !f.isFromMultiPart || pathKey(sourcePathOf(f)) !== pathKey(sourcePathOf(selected)))) throw new Error('Nguồn nhóm part đã thay đổi.');
  return group;
}
export function assertQuoteTarget(target: QuoteEditTarget, draft: string, files: DxfFile[]) {
  if (draft !== target.draftId || JSON.stringify(quoteEditGroup(files, target.fileId)) !== target.signature) throw new Error('Báo giá/part hoặc settings đã đổi; quay về và mở lại đúng part trước khi Apply.');
}
