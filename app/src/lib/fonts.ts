import { Roboto_400Regular } from '@expo-google-fonts/roboto/400Regular';
import { Roboto_400Regular_Italic } from '@expo-google-fonts/roboto/400Regular_Italic';
import { Roboto_500Medium } from '@expo-google-fonts/roboto/500Medium';
import { Roboto_600SemiBold } from '@expo-google-fonts/roboto/600SemiBold';
import { Roboto_700Bold } from '@expo-google-fonts/roboto/700Bold';
import { Platform, type TextStyle } from 'react-native';

/** Roboto for Latin, Greek and Cyrillic. The phone's own Noto fonts step in for Marathi, Hindi, Tamil and every other script. */
export const FONTS = { Roboto_400Regular, Roboto_400Regular_Italic, Roboto_500Medium, Roboto_600SemiBold, Roboto_700Bold };

/** Phones can't pick a weight of a loaded font by number: every weight is a family of its own. */
export function fontFamily(weight: TextStyle['fontWeight'], italic = false) {
  const n = weight === 'bold' ? 700 : Number(weight) || 400;
  const name: keyof typeof FONTS =
    n >= 700 ? 'Roboto_700Bold' : n >= 600 ? 'Roboto_600SemiBold' : n >= 500 ? 'Roboto_500Medium' : italic ? 'Roboto_400Regular_Italic' : 'Roboto_400Regular';
  return Platform.OS === 'web' ? `${name}, "Noto Sans", "Noto Sans Devanagari", "Nirmala UI", system-ui, sans-serif` : name;
}
