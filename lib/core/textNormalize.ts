/**
 * Normalizes stylized Unicode "fancy keyboard" characters (Mathematical Bold/Script/Fraktur,
 * Small Caps, Fullwidth ASCII, circled letters, zero-width joiners, and combining glitch marks)
 * into clean plain Latin/ASCII characters so every seller name and bio renders in NIA's uniform font.
 */

const FANCY_CHAR_MAP: Record<string, string> = {
  '\u0131': 'i', // ı
  '\u0237': 'j', // ȷ
  '\u2113': 'l', // ℓ
  '\u210E': 'h', // ℎ
  '\u212F': 'e', // ℯ
  '\u210A': 'g', // ℊ
  '\u2134': 'o', // ℴ
  '\u212C': 'B', // ℬ
  '\u2130': 'E', // ℰ
  '\u2131': 'F', // ℱ
  '\u210B': 'H', // ℋ
  '\u2110': 'I', // ℐ
  '\u2112': 'L', // ℒ
  '\u2133': 'M', // ℳ
  '\u211B': 'R', // ℛ
  '\u212D': 'C', // ℭ
  '\u210C': 'H', // ℌ
  '\u2111': 'I', // ℑ
  '\u211C': 'R', // ℜ
  '\u2128': 'Z', // ℨ
  '\u017F': 's', // ſ
  // Small Caps (Unicode Phonetic Extensions / Latin Extended-D)
  '\u1D00': 'A',
  '\u0299': 'B',
  '\u1D04': 'C',
  '\u1D05': 'D',
  '\u1D07': 'E',
  '\uA730': 'F',
  '\u0262': 'G',
  '\u029C': 'H',
  '\u026A': 'I',
  '\u1D0A': 'J',
  '\u1D0B': 'K',
  '\u029F': 'L',
  '\u1D0D': 'M',
  '\u0274': 'N',
  '\u1D0F': 'O',
  '\u1D18': 'P',
  '\uA7AF': 'Q',
  '\u0280': 'R',
  '\uA731': 'S',
  '\u1D1B': 'T',
  '\u1D1C': 'U',
  '\u1D20': 'V',
  '\u1D21': 'W',
  '\u028F': 'Y',
  '\u1D22': 'Z',
  '\u1D01': 'ae',
};

const ZERO_WIDTH_REGEX = /[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g;
const COMBINING_MARKS_REGEX = /[\u0300-\u036F]/g;

export function sanitizePlainText(input?: string | null): string {
  if (!input) return '';
  let normalized = String(input)
    .replace(ZERO_WIDTH_REGEX, '')
    .replace(COMBINING_MARKS_REGEX, '')
    .normalize('NFKC');

  let mapped = '';
  for (const ch of normalized) {
    mapped += FANCY_CHAR_MAP[ch] ?? ch;
  }

  return mapped
    .replace(COMBINING_MARKS_REGEX, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sanitizeDisplayName(input?: string | null, fallback = ''): string {
  const cleaned = sanitizePlainText(input);
  return cleaned || fallback;
}

/**
 * Normalizes listing titles into single-line plain Latin text (strips fancy Unicode fonts & line breaks).
 */
export function sanitizeListingTitle(
  input?: string | null,
  fallback = 'Product Item'
): string {
  const cleaned = sanitizePlainText(input);
  return cleaned || fallback;
}

/**
 * Normalizes multi-line listing descriptions while preserving clean paragraph breaks.
 */
export function sanitizeListingText(input?: string | null): string {
  if (!input) return '';
  return String(input)
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => sanitizePlainText(line))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
