import {
  sanitizeDisplayName,
  sanitizeListingText,
  sanitizeListingTitle,
  sanitizePlainText,
} from '../../lib/core/textNormalize';

describe('Unicode text cleanup and standardization', () => {
  describe('sanitizePlainText', () => {
    it('converts Mathematical Bold, Script, and Fraktur Unicode into plain Latin text', () => {
      expect(sanitizePlainText('𝐈𝐩𝐡𝐨𝐧𝐞 𝟏𝟓')).toBe('Iphone 15');
      expect(sanitizePlainText('ℋℯℓℓℴ')).toBe('Hello');
      expect(sanitizePlainText('ℭ𝔞𝔯')).toBe('Car');
    });

    it('maps Small Caps letters into clean uppercase ASCII', () => {
      expect(sanitizePlainText('ɴɪᴀ ꜱʜᴏᴘ')).toBe('NIA SHOP');
    });

    it('strips zero-width characters and combining glitch marks', () => {
      expect(sanitizePlainText('S\u200Ba\u200Cle\uFEFF')).toBe('Sale');
      expect(sanitizePlainText('B\u0301u\u0308y\u0303')).toBe('Buy');
    });

    it('collapses extra spaces and handles null or empty input', () => {
      expect(sanitizePlainText('  Fast   Delivery  ')).toBe('Fast Delivery');
      expect(sanitizePlainText(null)).toBe('');
      expect(sanitizePlainText(undefined)).toBe('');
    });
  });

  describe('sanitizeDisplayName and sanitizeListingTitle', () => {
    it('returns the fallback text when input is empty or whitespace only', () => {
      expect(sanitizeDisplayName('   ', 'Seller')).toBe('Seller');
      expect(sanitizeDisplayName(null, 'Seller')).toBe('Seller');
      expect(sanitizeListingTitle('   ')).toBe('Product Item');
      expect(sanitizeListingTitle(undefined, 'Listing')).toBe('Listing');
    });

    it('cleans stylized names and titles into uniform plain text', () => {
      expect(sanitizeDisplayName('  𝐊𝐚𝐫𝐢𝐚𝐤𝐨𝐨  𝐒𝐡𝐨𝐩 ')).toBe('Kariakoo Shop');
      expect(sanitizeListingTitle('  𝐓𝐨𝐲𝐨𝐭𝐚  𝐕𝐢𝐭𝐳  ', 'Car')).toBe('Toyota Vitz');
    });
  });

  describe('sanitizeListingText', () => {
    it('normalizes each line, keeps paragraph breaks, and collapses 3+ blank lines to 2', () => {
      const dirty = '𝐅𝐫𝐞𝐬𝐡   𝐬𝐭𝐨𝐜𝐤\r\n\r\n\r\n\r\nCall   now\u200B';
      expect(sanitizeListingText(dirty)).toBe('Fresh stock\n\nCall now');
    });

    it('returns an empty string for null or empty descriptions', () => {
      expect(sanitizeListingText('')).toBe('');
      expect(sanitizeListingText(null)).toBe('');
    });
  });
});
