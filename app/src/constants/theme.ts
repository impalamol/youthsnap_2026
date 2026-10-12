import '@/global.css';

import { Platform } from 'react-native';

import { useColorScheme } from '@/hooks/use-color-scheme';

/**
 * YouthSnap palette — built from the "Vibrant" option in the spec
 * (orange #ff5722, pink #e91e63, green #4caf50), with a matching dark mode.
 */
export const Colors = {
  light: {
    text: '#16121A',
    textSecondary: '#6B6470',
    background: '#FFFFFF',
    surface: '#F6F3F1',
    surfaceStrong: '#ECE6E2',
    border: '#E6E0DC',
    primary: '#FF5722',
    primaryText: '#FFFFFF',
    accent: '#E91E63',
    success: '#2E9E4F',
    danger: '#D93636',
    debateWith: '#E5F6E9', // spec: "With the topic" replies on light green
    debateAgainst: '#FCE8E8', // spec: "Against the topic" replies on light red
  },
  dark: {
    text: '#F5F1EE',
    textSecondary: '#A8A0A6',
    background: '#121014',
    surface: '#1D1A1F',
    surfaceStrong: '#2A262C',
    border: '#2F2A31',
    primary: '#FF6E40',
    primaryText: '#FFFFFF',
    accent: '#F06292',
    success: '#5CC97B',
    danger: '#FF6B6B',
    debateWith: '#16301E',
    debateAgainst: '#3A1A1C',
  },
} as const;

export type Palette = { [K in keyof typeof Colors.light]: string };

export function useTheme(): Palette {
  const scheme = useColorScheme();
  return Colors[scheme === 'dark' ? 'dark' : 'light'];
}

export const Fonts = Platform.select({
  web: { sans: 'var(--font-display)', mono: 'var(--font-mono)' },
  default: { sans: undefined, mono: 'monospace' },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const Radius = { sm: 8, md: 12, lg: 18, pill: 999 } as const;

export const MaxContentWidth = 640;
