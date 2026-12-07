/**
 * Vietnamese CAD Font Decoder (100% Offline, Deterministic)
 *
 * Strips AutoCAD MTEXT formatting codes and converts legacy Vietnamese CAD
 * encodings (TCVN3 / ABC `.Vn*` and VNI-Windows `VNI-*`) into normalized
 * Unicode NFC without corrupting already-valid UTF-8 Vietnamese strings.
 */

export type DetectedCadEncoding = 'unicode' | 'tcvn3' | 'vni';

export interface DecodedCadTextResult {
  text: string;
  encoding: DetectedCadEncoding;
  detectedFont?: string;
}

/**
 * Full TCVN3 (ABC / TCVN 5712:1993) single-byte mapping used by `.VnArial`,
 * `.VnTime`, `.VnHelvetica`, `.VnAvant`, etc.
 */
const TCVN3_CHAR_MAP: Readonly<Record<number, string>> = {
  // Uppercase base characters (non-accented forms in TCVN3)
  0xa1: 'Ă',
  0xa2: 'Â',
  0xa3: 'Ê',
  0xa4: 'Ô',
  0xa5: 'Ơ',
  0xa6: 'Ư',
  0xa7: 'Đ',

  // Lowercase base characters
  0xa8: 'ă',
  0xa9: 'â',
  0xaa: 'ê',
  0xab: 'ô',
  0xac: 'ơ',
  0xad: 'ư',
  0xae: 'đ',

  // a + tone
  0xb5: 'à',
  0xb6: 'ả',
  0xb7: 'ã',
  0xb8: 'á',
  0xb9: 'ạ',

  // ă + tone
  0xbb: 'ằ',
  0xbc: 'ẳ',
  0xbd: 'ẵ',
  0xbe: 'ắ',
  0xc6: 'ặ',

  // â + tone
  0xc7: 'ầ',
  0xc8: 'ẩ',
  0xc9: 'ẫ',
  0xca: 'ấ',
  0xcb: 'ậ',

  // e + tone
  0xcc: 'è',
  0xce: 'ẻ',
  0xcf: 'ẽ',
  0xd0: 'é',
  0xd1: 'ẹ',

  // ê + tone
  0xd2: 'ề',
  0xd3: 'ể',
  0xd4: 'ễ',
  0xd5: 'ế',
  0xd6: 'ệ',

  // i + tone
  0xd7: 'ì',
  0xd8: 'ỉ',
  0xdc: 'ĩ',
  0xdd: 'í',
  0xde: 'ị',

  // o + tone
  0xdf: 'ò',
  0xe1: 'ỏ',
  0xe2: 'õ',
  0xe3: 'ó',
  0xe4: 'ọ',

  // ô + tone
  0xe5: 'ồ',
  0xe6: 'ổ',
  0xe7: 'ỗ',
  0xe8: 'ố',
  0xe9: 'ộ',

  // ơ + tone
  0xea: 'ờ',
  0xeb: 'ở',
  0xec: 'ỡ',
  0xed: 'ớ',
  0xee: 'ợ',

  // u + tone
  0xef: 'ù',
  0xf1: 'ủ',
  0xf2: 'ũ',
  0xf3: 'ú',
  0xf4: 'ụ',

  // ư + tone
  0xf5: 'ừ',
  0xf6: 'ử',
  0xf7: 'ữ',
  0xf8: 'ứ',
  0xf9: 'ự',

  // y + tone
  0xfa: 'ỳ',
  0xfb: 'ỷ',
  0xfc: 'ỹ',
  0xfd: 'ý',
  0xfe: 'ỵ',
};

/**
 * VNI-Windows 2-character sequences (base vowel + VNI diacritic code).
 * Covers both lowercase and uppercase pairs (including mixed-case diacritic
 * bytes produced by older AutoCAD VNI input tools).
 */
const VNI_PAIR_MAP: Readonly<Record<string, string>> = {
  // a
  'a\u00f9': 'á', 'a\u00f8': 'à', 'a\u00fb': 'ả', 'a\u00f5': 'ã', 'a\u00ef': 'ạ',
  'A\u00d9': 'Á', 'A\u00d8': 'À', 'A\u00db': 'Ả', 'A\u00d5': 'Ã', 'A\u00cf': 'Ạ',
  'A\u00f9': 'Á', 'A\u00f8': 'À', 'A\u00fb': 'Ả', 'A\u00f5': 'Ã', 'A\u00ef': 'Ạ',

  // â
  'a\u00e2': 'â', 'a\u00e1': 'ấ', 'a\u00e0': 'ầ', 'a\u00e5': 'ẩ', 'a\u00e3': 'ẫ', 'a\u00e4': 'ậ',
  'A\u00c2': 'Â', 'A\u00c1': 'Ấ', 'A\u00c0': 'Ầ', 'A\u00c5': 'Ẩ', 'A\u00c3': 'Ẫ', 'A\u00c4': 'Ậ',
  'A\u00e2': 'Â', 'A\u00e1': 'Ấ', 'A\u00e0': 'Ầ', 'A\u00e5': 'Ẩ', 'A\u00e3': 'Ẫ', 'A\u00e4': 'Ậ',

  // ă
  'a\u00ea': 'ă', 'a\u00e9': 'ắ', 'a\u00e8': 'ằ', 'a\u00fa': 'ẳ', 'a\u00fc': 'ẵ', 'a\u00eb': 'ặ',
  'A\u00ca': 'Ă', 'A\u00c9': 'Ắ', 'A\u00c8': 'Ằ', 'A\u00da': 'Ẳ', 'A\u00dc': 'Ẵ', 'A\u00cb': 'Ặ',
  'A\u00ea': 'Ă', 'A\u00e9': 'Ắ', 'A\u00e8': 'Ằ', 'A\u00fa': 'Ẳ', 'A\u00fc': 'Ẵ', 'A\u00eb': 'Ặ',

  // e
  'e\u00f9': 'é', 'e\u00f8': 'è', 'e\u00fb': 'ẻ', 'e\u00f5': 'ẽ', 'e\u00ef': 'ẹ',
  'E\u00d9': 'É', 'E\u00d8': 'È', 'E\u00db': 'Ẻ', 'E\u00d5': 'Ẽ', 'E\u00cf': 'Ẹ',
  'E\u00f9': 'É', 'E\u00f8': 'È', 'E\u00fb': 'Ẻ', 'E\u00f5': 'Ẽ', 'E\u00ef': 'Ẹ',

  // ê
  'e\u00e2': 'ê', 'e\u00e1': 'ế', 'e\u00e0': 'ề', 'e\u00e5': 'ể', 'e\u00e3': 'ễ', 'e\u00e4': 'ệ',
  'E\u00c2': 'Ê', 'E\u00c1': 'Ế', 'E\u00c0': 'Ề', 'E\u00c5': 'Ể', 'E\u00c3': 'Ễ', 'E\u00c4': 'Ệ',
  'E\u00e2': 'Ê', 'E\u00e1': 'Ế', 'E\u00e0': 'Ề', 'E\u00e5': 'Ể', 'E\u00e3': 'Ễ', 'E\u00e4': 'Ệ',

  // o
  'o\u00f9': 'ó', 'o\u00f8': 'ò', 'o\u00fb': 'ỏ', 'o\u00f5': 'õ', 'o\u00ef': 'ọ',
  'O\u00d9': 'Ó', 'O\u00d8': 'Ò', 'O\u00db': 'Ỏ', 'O\u00d5': 'Õ', 'O\u00cf': 'Ọ',
  'O\u00f9': 'Ó', 'O\u00f8': 'Ò', 'O\u00fb': 'Ỏ', 'O\u00f5': 'Õ', 'O\u00ef': 'Ọ',

  // ô
  'o\u00e2': 'ô', 'o\u00e1': 'ố', 'o\u00e0': 'ồ', 'o\u00e5': 'ổ', 'o\u00e3': 'ỗ', 'o\u00e4': 'ộ',
  'O\u00c2': 'Ô', 'O\u00c1': 'Ố', 'O\u00c0': 'Ồ', 'O\u00c5': 'Ổ', 'O\u00c3': 'Ỗ', 'O\u00c4': 'Ộ',
  'O\u00e2': 'Ô', 'O\u00e1': 'Ố', 'O\u00e0': 'Ồ', 'O\u00e5': 'Ổ', 'O\u00e3': 'Ỗ', 'O\u00e4': 'Ộ',

  // ơ (VNI base byte 0xF6 / 0xD6) + tone
  '\u00f6\u00f9': 'ớ', '\u00f6\u00f8': 'ờ', '\u00f6\u00fb': 'ở', '\u00f6\u00f5': 'ỡ', '\u00f6\u00ef': 'ợ',
  '\u00d6\u00d9': 'Ớ', '\u00d6\u00d8': 'Ờ', '\u00d6\u00db': 'Ở', '\u00d6\u00d5': 'Ỡ', '\u00d6\u00cf': 'Ợ',
  '\u00d6\u00f9': 'Ớ', '\u00d6\u00f8': 'Ờ', '\u00d6\u00fb': 'Ở', '\u00d6\u00f5': 'Ỡ', '\u00d6\u00ef': 'Ợ',

  // u
  'u\u00f9': 'ú', 'u\u00f8': 'ù', 'u\u00fb': 'ủ', 'u\u00f5': 'ũ', 'u\u00ef': 'ụ',
  'U\u00d9': 'Ú', 'U\u00d8': 'Ù', 'U\u00db': 'Ủ', 'U\u00d5': 'Ũ', 'U\u00cf': 'Ụ',
  'U\u00f9': 'Ú', 'U\u00f8': 'Ù', 'U\u00fb': 'Ủ', 'U\u00f5': 'Ũ', 'U\u00ef': 'Ụ',

  // ư (VNI base byte 0xF4 / 0xD4) + tone
  '\u00f4\u00f9': 'ứ', '\u00f4\u00f8': 'ừ', '\u00f4\u00fb': 'ử', '\u00f4\u00f5': 'ữ', '\u00f4\u00ef': 'ự',
  '\u00d4\u00d9': 'Ứ', '\u00d4\u00d8': 'Ừ', '\u00d4\u00db': 'Ử', '\u00d4\u00d5': 'Ữ', '\u00d4\u00cf': 'Ự',
  '\u00d4\u00f9': 'Ứ', '\u00d4\u00f8': 'Ừ', '\u00d4\u00fb': 'Ử', '\u00d4\u00f5': 'Ữ', '\u00d4\u00ef': 'Ự',

  // y
  'y\u00f9': 'ý', 'y\u00f8': 'ỳ', 'y\u00fb': 'ỷ', 'y\u00f5': 'ỹ', 'y\u00ef': 'ỵ', 'y\u00ee': 'ỵ',
  'Y\u00d9': 'Ý', 'Y\u00d8': 'Ỳ', 'Y\u00db': 'Ỷ', 'Y\u00d5': 'Ỹ', 'Y\u00cf': 'Ỵ', 'Y\u00ce': 'Ỵ',
  'Y\u00f9': 'Ý', 'Y\u00f8': 'Ỳ', 'Y\u00fb': 'Ỷ', 'Y\u00f5': 'Ỹ', 'Y\u00ef': 'Ỵ', 'Y\u00ee': 'Ỵ',
};

/**
 * Single-character VNI-Windows mappings (checked after 2-character pairs).
 */
const VNI_SINGLE_MAP: Readonly<Record<number, string>> = {
  0xf1: 'đ',
  0xd1: 'Đ',
  0xf6: 'ơ',
  0xd6: 'Ơ',
  0xf4: 'ư',
  0xd4: 'Ư',
  0xed: 'í',
  0xcd: 'Í',
  0xec: 'ì',
  0xcc: 'Ì',
  0xe6: 'ỉ',
  0xc6: 'Ỉ',
  0xf3: 'ĩ',
  0xd3: 'Ĩ',
  0xf2: 'ị',
  0xd2: 'Ị',
};

const UNICODE_VI_EXTENDED_RE = /[\u0102\u0103\u0110\u0111\u0128\u0129\u0168\u0169\u01a0\u01a1\u01af\u01b0\u1ea0-\u1ef9]/;

export function classifyFontEncoding(fontName?: string): DetectedCadEncoding | undefined {
  if (!fontName) return undefined;
  const cleaned = fontName.trim().replace(/\.ttf$|\.shx$/i, '').toLowerCase();
  if (!cleaned) return undefined;
  if (cleaned.startsWith('.vn') || /^vn(?:arial|time|helve|avant|book|century|courier|gothic|lucida|optima|stamp|tech|uni|vogue)/i.test(cleaned)) {
    return 'tcvn3';
  }
  if (cleaned.startsWith('vni-') || cleaned.startsWith('vni_') || cleaned.startsWith('vni ')) {
    return 'vni';
  }
  return undefined;
}

function isTcvn3AllCapsFont(fontName?: string): boolean {
  if (!fontName) return false;
  const cleaned = fontName.trim().replace(/\.ttf$|\.shx$/i, '');
  return /^\.?vn[a-z0-9_-]*H$/i.test(cleaned) && cleaned.endsWith('H');
}

/**
 * Heuristic check for TCVN3 strings when font metadata is absent.
 * Never triggers if the string already contains Unicode Vietnamese extended chars.
 */
function looksLikeHeuristicTcvn3(input: string): boolean {
  if (UNICODE_VI_EXTENDED_RE.test(input)) return false;
  // Classic unmistakable TCVN3 marker bytes adjacent to ASCII letters:
  // µ (à), ¶ (ả), · (ã), ¸ (á), ¹ (ạ), ¨ (ă), © (â), ª (ê), « (ô), ¬ (ơ), ® (đ), Ï (ẽ), Ð (é)
  return /[A-Za-z][\u00a8-\u00ae\u00b5-\u00be\u00c6-\u00d6\u00dc-\u00de]/.test(input) ||
    /[\u00a1-\u00ae\u00b5-\u00be\u00c6-\u00d6][a-z]/.test(input);
}

/**
 * Heuristic check for VNI-Windows strings when font metadata is absent.
 * Looks for VNI vowel+diacritic pairs or VNI `ñ` (`đ`) inside words.
 */
function looksLikeHeuristicVni(input: string): boolean {
  if (UNICODE_VI_EXTENDED_RE.test(input)) return false;
  // e.g. "Theùp ñen daøy 3ly" -> eù, ñen, aø, aù, oâ, aï
  if (/(?:^|\s)\u00f1[aeoouiy]/i.test(input)) return true;
  let pairHits = 0;
  for (let i = 0; i < input.length - 1; i++) {
    const pair = input.slice(i, i + 2);
    if (VNI_PAIR_MAP[pair]) {
      pairHits++;
      if (pairHits >= 2) return true;
    }
  }
  return false;
}

export function convertTcvn3ToUnicode(input: string, heuristicMode = false, allCapsFont = false): string {
  let out = '';
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    // In heuristic mode, do NOT convert × (0xD7) or Ø (0xD8) when used as math/diameter symbols near digits
    if (heuristicMode && (code === 0xd7 || code === 0xd8)) {
      const prev = i > 0 ? input[i - 1] : '';
      const next = i + 1 < input.length ? input[i + 1] : '';
      const nearDigit = /\d/.test(prev) || /\d/.test(next);
      if (nearDigit || !/[A-Za-z]/.test(prev + next)) {
        out += input[i];
        continue;
      }
    }
    const mapped = TCVN3_CHAR_MAP[code];
    out += mapped !== undefined ? mapped : input[i];
  }
  const normalized = out.normalize('NFC');
  return allCapsFont ? normalized.toUpperCase() : normalized;
}

export function convertVniToUnicode(input: string): string {
  let out = '';
  let i = 0;
  while (i < input.length) {
    if (i + 1 < input.length) {
      const pair = input.slice(i, i + 2);
      const mappedPair = VNI_PAIR_MAP[pair];
      if (mappedPair !== undefined) {
        out += mappedPair;
        i += 2;
        continue;
      }
    }
    const code = input.charCodeAt(i);
    const mappedSingle = VNI_SINGLE_MAP[code];
    if (mappedSingle !== undefined) {
      out += mappedSingle;
    } else {
      out += input[i];
    }
    i++;
  }
  return out.normalize('NFC');
}

/**
 * Strip AutoCAD MTEXT formatting while preserving literal `%%C`/`%%D`/`%%P`
 * until AFTER font decoding (so TCVN3 doesn't misread `Ø` as `ỉ`), and
 * return the first inline `\f<FontName>;` font override if present.
 */
function stripMtextCodesPreserveSymbols(raw: string, isMText: boolean): {
  stripped: string;
  inlineFont?: string;
} {
  let inlineFont: string | undefined;
  let s = raw || '';

  if (isMText) {
    // Capture first inline font directive e.g. \f.VnArial|b0|i0|c0|p34; or \F.VnTime;
    const fontMatch = s.match(/\\[fF]([^|;]+)(?:\|[^;]*)?;/);
    if (fontMatch && fontMatch[1]) {
      inlineFont = fontMatch[1].trim();
    }

    s = s
      .replace(/\\P/g, '\n')
      .replace(/\\[fF][^;]*;/g, '')
      .replace(/\\[HCTWQA]\d*\.?\d*[x;]?/gi, '')
      .replace(/\\p[^;]*;/g, '')
      .replace(/\\[LOKlok]/g, '')
      .replace(/\\S([^;]*);/g, '$1')
      .replace(/[{}]/g, '')
      .replace(/\\~/g, ' ')
      .replace(/\\\\/g, '\\');
  }

  return { stripped: s, inlineFont };
}

function decodeAutoCadSpecialSymbols(text: string): string {
  return text
    .replace(/%%C/gi, 'Ø')
    .replace(/%%D/gi, '°')
    .replace(/%%P/gi, '±')
    .replace(/%%[OU]/gi, '')
    .replace(/\\U\+([0-9A-F]{4})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\r\n/g, '\n')
    .normalize('NFC')
    .trim();
}

/**
 * Decode any AutoCAD TEXT / MTEXT / ATTRIB / MLEADER string to clean Unicode NFC.
 */
export function decodeCadText(
  raw: string,
  options: {
    isMText?: boolean;
    styleName?: string;
    styleFontMap?: Record<string, string>;
    explicitFontName?: string;
  } = {},
): DecodedCadTextResult {
  const { stripped, inlineFont } = stripMtextCodesPreserveSymbols(
    raw,
    Boolean(options.isMText),
  );

  const styleFont =
    options.styleName && options.styleFontMap
      ? options.styleFontMap[options.styleName.toUpperCase()]
      : undefined;

  const detectedFont = options.explicitFontName || inlineFont || styleFont;
  const fontEncoding = classifyFontEncoding(detectedFont);

  // Never touch strings that already contain genuine Unicode Vietnamese extended characters
  // unless an explicit legacy font was forced AND no Unicode VI chars exist.
  let encoding: DetectedCadEncoding = 'unicode';
  let converted = stripped;

  if (!UNICODE_VI_EXTENDED_RE.test(stripped)) {
    if (fontEncoding === 'tcvn3') {
      encoding = 'tcvn3';
      converted = convertTcvn3ToUnicode(stripped, false, isTcvn3AllCapsFont(detectedFont));
    } else if (fontEncoding === 'vni') {
      encoding = 'vni';
      converted = convertVniToUnicode(stripped);
    } else if (looksLikeHeuristicTcvn3(stripped)) {
      encoding = 'tcvn3';
      converted = convertTcvn3ToUnicode(stripped, true, false);
    } else if (looksLikeHeuristicVni(stripped)) {
      encoding = 'vni';
      converted = convertVniToUnicode(stripped);
    }
  }

  return {
    text: decodeAutoCadSpecialSymbols(converted),
    encoding,
    detectedFont,
  };
}
