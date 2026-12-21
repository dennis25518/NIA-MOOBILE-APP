import { resolveThemeMode } from '../../lib/core/themeContext';

describe('resolveThemeMode', () => {
  it('follows the system color scheme when mode is system', () => {
    expect(resolveThemeMode('system', 'dark')).toBe('dark');
    expect(resolveThemeMode('system', 'light')).toBe('light');
  });

  it('defaults to light when system color scheme is unavailable', () => {
    expect(resolveThemeMode('system', null)).toBe('light');
    expect(resolveThemeMode('system', undefined)).toBe('light');
  });

  it('respects explicit light and dark overrides', () => {
    expect(resolveThemeMode('dark', 'light')).toBe('dark');
    expect(resolveThemeMode('dark', null)).toBe('dark');
    expect(resolveThemeMode('light', 'dark')).toBe('light');
    expect(resolveThemeMode('light', null)).toBe('light');
  });
});
