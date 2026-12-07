/**
 * Offline VietQR (NAPAS 247 / EMVCo Merchant-Presented QR) Service
 *
 * Generates standard VietQR payloads & PNG Data URLs 100% locally without
 * calling external APIs — safe for offline workshop PCs and keeps quote totals private.
 */

import QRCode from 'qrcode';

export interface VietnamBankInfo {
  bin: string;
  shortName: string;
  name: string;
}

export const VIETNAM_BANKS: VietnamBankInfo[] = [
  { bin: '970436', shortName: 'Vietcombank', name: 'Ngân hàng TMCP Ngoại thương Việt Nam (VCB)' },
  { bin: '970407', shortName: 'Techcombank', name: 'Ngân hàng TMCP Kỹ thương Việt Nam (TCB)' },
  { bin: '970422', shortName: 'MB Bank', name: 'Ngân hàng TMCP Quân đội (MB)' },
  { bin: '970418', shortName: 'BIDV', name: 'Ngân hàng TMCP Đầu tư và Phát triển Việt Nam' },
  { bin: '970415', shortName: 'VietinBank', name: 'Ngân hàng TMCP Công thương Việt Nam' },
  { bin: '970416', shortName: 'ACB', name: 'Ngân hàng TMCP Á Châu' },
  { bin: '970432', shortName: 'VPBank', name: 'Ngân hàng TMCP Việt Nam Thịnh Vượng' },
  { bin: '970405', shortName: 'Agribank', name: 'Ngân hàng NN&PTNT Việt Nam' },
  { bin: '970403', shortName: 'Sacombank', name: 'Ngân hàng TMCP Sài Gòn Thương Tín' },
  { bin: '970423', shortName: 'TPBank', name: 'Ngân hàng TMCP Tiên Phong' },
  { bin: '970441', shortName: 'VIB', name: 'Ngân hàng TMCP Quốc tế Việt Nam' },
  { bin: '970437', shortName: 'HDBank', name: 'Ngân hàng TMCP Phát triển TP.HCM' },
  { bin: '970443', shortName: 'SHB', name: 'Ngân hàng TMCP Sài Gòn - Hà Nội' },
  { bin: '970426', shortName: 'MSB', name: 'Ngân hàng TMCP Hàng Hải Việt Nam' },
  { bin: '970448', shortName: 'OCB', name: 'Ngân hàng TMCP Phương Đông' },
  { bin: '970440', shortName: 'SeABank', name: 'Ngân hàng TMCP Đông Nam Á' },
  { bin: '970431', shortName: 'Eximbank', name: 'Ngân hàng TMCP Xuất Nhập khẩu Việt Nam' },
  { bin: '970449', shortName: 'LPBank', name: 'Ngân hàng TMCP Lộc Phát Việt Nam' },
  { bin: '970428', shortName: 'Nam A Bank', name: 'Ngân hàng TMCP Nam Á' },
  { bin: '970454', shortName: 'BVBank', name: 'Ngân hàng TMCP Bản Việt' },
];

export interface VietQrParams {
  bankBin: string;
  accountNumber: string;
  amount?: number;
  purpose?: string;
}

/**
 * Remove Vietnamese diacritics & unsupported characters for EMVCo ASCII transfer memo.
 */
export function sanitizeVietQrText(input: string, maxLength: number = 50): string {
  const stripped = input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^A-Za-z0-9 \-_./]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return stripped.slice(0, maxLength);
}

/**
 * Format an EMVCo TLV (Tag-Length-Value) field.
 */
function tlv(tag: string, value: string): string {
  const len = value.length.toString().padStart(2, '0');
  return `${tag}${len}${value}`;
}

/**
 * Compute standard EMVCo CRC-16/CCITT-FALSE (polynomial 0x1021, initial value 0xFFFF).
 */
export function computeEmvCrc16(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= (payload.charCodeAt(i) & 0xff) << 8;
    for (let bit = 0; bit < 8; bit++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/**
 * Validate whether bank config is sufficient to generate a VietQR code.
 */
export function isVietQrConfigured(bankBin?: string, accountNumber?: string): boolean {
  const bin = (bankBin || '').replace(/\s+/g, '');
  const acc = (accountNumber || '').replace(/\s+/g, '');
  return /^\d{6}$/.test(bin) && acc.length >= 4;
}

/**
 * Look up short display name from a 6-digit NAPAS BIN.
 */
export function resolveBankShortName(bankBin?: string, fallbackName?: string): string {
  if (fallbackName && fallbackName.trim()) return fallbackName.trim();
  const found = VIETNAM_BANKS.find((b) => b.bin === (bankBin || '').trim());
  return found ? found.shortName : bankBin || '';
}

/**
 * Build a complete EMVCo / NAPAS 247 VietQR string.
 */
export function buildVietQrPayload(params: VietQrParams): string {
  const bin = params.bankBin.replace(/\s+/g, '');
  const accountNo = params.accountNumber.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(bin)) {
    throw new Error('Mã BIN ngân hàng phải gồm đúng 6 chữ số');
  }
  if (!accountNo || accountNo.length < 4) {
    throw new Error('Số tài khoản ngân hàng không hợp lệ');
  }

  const roundedAmount =
    typeof params.amount === 'number' && Number.isFinite(params.amount) && params.amount > 0
      ? Math.round(params.amount)
      : 0;

  // Tag 00: Payload Format Indicator
  const pfi = tlv('00', '01');
  // Tag 01: Point of Initiation Method ('12' = dynamic with amount, '11' = static)
  const poi = tlv('01', roundedAmount > 0 ? '12' : '11');

  // Tag 38: Merchant Account Information (NAPAS 247)
  //   00 = GUID A000000727
  //   01 = Beneficiary org (00 = Acquirer BIN, 01 = Consumer Account)
  //   02 = Service Code QRIBFTTA (Fast Transfer 24/7 to Account)
  const beneficiary = tlv('00', bin) + tlv('01', accountNo);
  const merchantAccount = tlv(
    '38',
    tlv('00', 'A000000727') + tlv('01', beneficiary) + tlv('02', 'QRIBFTTA')
  );

  // Tag 53: Transaction Currency (704 = VND)
  const currency = tlv('53', '704');
  // Tag 54: Transaction Amount (optional)
  const amountField = roundedAmount > 0 ? tlv('54', String(roundedAmount)) : '';
  // Tag 58: Country Code
  const country = tlv('58', 'VN');

  // Tag 62: Additional Data Field Template (Subtag 08 = Purpose of Transaction)
  const cleanPurpose = params.purpose ? sanitizeVietQrText(params.purpose, 40) : '';
  const additionalData = cleanPurpose ? tlv('62', tlv('08', cleanPurpose)) : '';

  const withoutCrc = `${pfi}${poi}${merchantAccount}${currency}${amountField}${country}${additionalData}6304`;
  const crc = computeEmvCrc16(withoutCrc);
  return `${withoutCrc}${crc}`;
}

/**
 * Render a VietQR code to a PNG Data URL (completely offline).
 */
export async function generateVietQrDataUrl(
  params: VietQrParams,
  width: number = 220
): Promise<string> {
  const payload = buildVietQrPayload(params);
  return QRCode.toDataURL(payload, {
    errorCorrectionLevel: 'M',
    margin: 1,
    width,
    color: {
      dark: '#000000',
      light: '#FFFFFF',
    },
  });
}
