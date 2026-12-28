import '@/global.css';

import { Platform } from 'react-native';

import { useColorScheme } from '@/hooks/use-color-scheme';

/**
 * YouthSnap palette: blue, black, white and light gray (chosen by the owner), with a matching dark mode.
 */
export const Colors = {
  light: {
    text: '#101214',
    textSecondary: '#666D74',
    background: '#F3F5F7',
    surface: '#FFFFFF',
    surfaceStrong: '#ECEFF2',
    border: '#E0E4E8',
    primary: '#0B76E0',
    primaryText: '#FFFFFF',
    accent: '#101214',
    success: '#2E9E4F',
    danger: '#D93636',
    debateWith: '#DCEDFF', // "With the topic" replies (the document says light green; the owner chose blue and gray)
    debateAgainst: '#D9DEE3', // "Against the topic" replies (the document says light red)
  },
  dark: {
    text: '#F3F5F7',
    textSecondary: '#9BA2A9',
    background: '#0B0C0E',
    surface: '#17191C',
    surfaceStrong: '#24272B',
    border: '#2C3035',
    primary: '#2388EE',
    primaryText: '#FFFFFF',
    accent: '#3A4148',
    success: '#5CC97B',
    danger: '#FF6B6B',
    debateWith: '#12304D',
    debateAgainst: '#3A4148',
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

/** Brand gradient, light to deep blue. */
export const Gradient = ['#4DB5FF', '#0B76E0'] as const;
/** Bright blue for liked hearts and links on top of photos and videos. */
export const LikedOnMedia = '#4DB5FF';
/** Soft sky behind the top of SnapLine, fading into the background. */
export const Sky = { light: ['#A6D6FF', '#D9EDFF', '#F3F5F7'], dark: ['#0C3154', '#0D1C2C', '#0B0C0E'] } as const;

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const Radius = { sm: 8, md: 12, lg: 18, xl: 26, pill: 999 } as const;

export const MaxContentWidth = 640;
