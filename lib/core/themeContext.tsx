import React, { createContext, useContext, useState, useEffect, useMemo, useCallback } from 'react';
import { ColorSchemeName, useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

export type ThemeMode = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = '@nia_theme_mode_v1';

export function resolveThemeMode(
  mode: ThemeMode,
  systemScheme: ColorSchemeName | null | undefined
): ResolvedTheme {
  if (mode === 'system') {
    return systemScheme === 'dark' ? 'dark' : 'light';
  }
  return mode;
}

export interface ThemeColors {
  // Core Canvas & Surfaces (Instagram OLED Hierarchy)
  bg: string;
  surface: string;
  surfaceElevated: string;
  inputBg: string;
  cardBg: string;

  // Borders & Dividers
  border: string;
  borderSubtle: string;
  outlineStroke: string;

  // Typography
  textPrimary: string;
  textSecondary: string;
  textMuted: string;

  // Polar-Inverted Primary Actions (Black <-> White)
  primaryBg: string;
  primaryText: string;
  secondaryBg: string;
  secondaryText: string;

  // Navigation & Pills
  navBg: string;
  navBorder: string;
  navPillActive: string;
  navIconActive: string;
  navIconInactive: string;
  iconBg: string;

  // Hero / Obsidian Cards (Inverted or Elevated in Dark)
  heroCardBg: string;
  heroCardText: string;
  heroCardSubText: string;

  // Brand Asset Tint (flips black logo/badge to white in Dark Mode)
  logoTint: string | undefined;

  // Overlays & Status
  backdrop: string;
  statusBar: 'dark' | 'light';
  danger: string;
  dangerBg: string;
  dangerBorder: string;
  success: string;
  successBg: string;
}

export const LIGHT_COLORS: ThemeColors = {
  bg: '#FFFFFF',
  surface: '#F8FAFC',
  surfaceElevated: '#FFFFFF',
  inputBg: '#F8FAFC',
  cardBg: '#FFFFFF',

  border: '#E2E8F0',
  borderSubtle: '#F1F5F9',
  outlineStroke: '#000000',

  textPrimary: '#0F172A',
  textSecondary: '#64748B',
  textMuted: '#94A3B8',

  primaryBg: '#000000',
  primaryText: '#FFFFFF',
  secondaryBg: '#FFFFFF',
  secondaryText: '#000000',

  navBg: '#FFFFFF',
  navBorder: '#E2E8F0',
  navPillActive: '#F1F5F9',
  navIconActive: '#000000',
  navIconInactive: '#334155',
  iconBg: '#F8FAFC',

  heroCardBg: '#0F172A',
  heroCardText: '#FFFFFF',
  heroCardSubText: 'rgba(255,255,255,0.68)',

  logoTint: undefined,

  backdrop: 'rgba(0, 0, 0, 0.58)',
  statusBar: 'dark',
  danger: '#EF4444',
  dangerBg: '#FEF2F2',
  dangerBorder: '#FEE2E2',
  success: '#16A34A',
  successBg: '#ECFDF5',
};

export const DARK_COLORS: ThemeColors = {
  bg: '#0F1115',
  surface: '#16191F',
  surfaceElevated: '#222630',
  inputBg: '#1D2129',
  cardBg: '#181B21',

  border: '#2B303B',
  borderSubtle: '#20242D',
  outlineStroke: '#F2F4F7',

  textPrimary: '#F2F4F7',
  textSecondary: '#A6AEBC',
  textMuted: '#788192',

  primaryBg: '#F2F4F7',
  primaryText: '#0F1115',
  secondaryBg: '#181B21',
  secondaryText: '#F2F4F7',

  navBg: '#0F1115',
  navBorder: '#20242D',
  navPillActive: '#232833',
  navIconActive: '#F2F4F7',
  navIconInactive: '#9AA3B2',
  iconBg: '#20242C',

  heroCardBg: '#1C2028',
  heroCardText: '#F2F4F7',
  heroCardSubText: 'rgba(242,244,247,0.68)',

  logoTint: '#F2F4F7',

  backdrop: 'rgba(6, 8, 12, 0.72)',
  statusBar: 'light',
  danger: '#F87171',
  dangerBg: 'rgba(248, 113, 113, 0.14)',
  dangerBorder: 'rgba(248, 113, 113, 0.30)',
  success: '#34D399',
  successBg: 'rgba(52, 211, 153, 0.14)',
};

interface ThemeContextValue {
  theme: ThemeMode;
  resolvedTheme: ResolvedTheme;
  isDark: boolean;
  isHydrated: boolean;
  colors: ThemeColors;
  setTheme: (mode: ThemeMode) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'system',
  resolvedTheme: 'light',
  isDark: false,
  isHydrated: false,
  colors: LIGHT_COLORS,
  setTheme: () => {},
  toggleTheme: () => {},
});

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const systemColorScheme = useColorScheme();
  const [theme, setThemeState] = useState<ThemeMode>('system');
  const [isHydrated, setIsHydrated] = useState(false);

  useEffect(() => {
    let mounted = true;
    AsyncStorage.getItem(THEME_STORAGE_KEY)
      .then((saved) => {
        if (mounted && (saved === 'system' || saved === 'light' || saved === 'dark')) {
          setThemeState(saved);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (mounted) {
          setIsHydrated(true);
        }
      });
    return () => {
      mounted = false;
    };
  }, []);

  const resolvedTheme = resolveThemeMode(theme, systemColorScheme);
  const isDark = resolvedTheme === 'dark';

  const setTheme = useCallback((mode: ThemeMode) => {
    setThemeState(mode);
    AsyncStorage.setItem(THEME_STORAGE_KEY, mode).catch(() => {});
  }, []);

  const toggleTheme = useCallback(() => {
    const next: ThemeMode = isDark ? 'light' : 'dark';
    setThemeState(next);
    AsyncStorage.setItem(THEME_STORAGE_KEY, next).catch(() => {});
  }, [isDark]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      resolvedTheme,
      isDark,
      isHydrated,
      colors: isDark ? DARK_COLORS : LIGHT_COLORS,
      setTheme,
      toggleTheme,
    }),
    [theme, resolvedTheme, isDark, isHydrated, setTheme, toggleTheme]
  );

  if (!isHydrated) {
    return null;
  }

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export const useTheme = () => useContext(ThemeContext);
