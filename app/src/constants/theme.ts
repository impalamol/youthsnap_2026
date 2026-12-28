import '@/global.css';

import { Platform } from 'react-native';

import { useColorScheme } from '@/hooks/use-color-scheme';

/**
 * YouthSnap palette: blue, black, white and light gray (chosen by the owner), with a matching dark mode.
 */
export const Colors = {
  light: {
    text: '#101214',
    textSecondary: '#5C636A',
    background: '#ECEFF3', // the page; headers, cards and bars are `surface`
    surface: '#FFFFFF',
    surfaceSoft: '#F3F5F8', // strips and buttons on a card
    surfaceStrong: '#DFE4EA',
    raised: '#ECEFF3', // sheets that slide over a page
    border: '#D9DEE4',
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
    textSecondary: '#B4BDC7',
    // Shadows don't show in the dark, so every layer is clearly lighter than the one below it.
    background: '#0A0C0F',
    surface: '#1A1E24',
    surfaceSoft: '#272D35',
    surfaceStrong: '#39414C',
    raised: '#1F252C',
    border: '#434C58',
    primary: '#2D8AF1',
    primaryText: '#FFFFFF',
    accent: '#4A5461',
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

/** The soft colours inside the letters of the logo. Black (#101214) reads well on all of them. */
export const LogoColors = ['#BAF4D7', '#F4ECB1', '#F3CDAD', '#DAE0F7', '#EAE0F3', '#C9F5E1', '#DDE9F5', '#F4C0BD'] as const;
/** Bright blue for liked hearts and links on top of photos and videos. */
export const LikedOnMedia = '#4DB5FF';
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

/** Cards in the feed: `edge` is the border around the strip and the photos, `corner` the rounding inside it. */
export const FeedCard = { margin: 8, edge: 5, corner: 21, inset: 11 } as const;

export const MaxContentWidth = 640;
