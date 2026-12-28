import { Poppins_400Regular } from '@expo-google-fonts/poppins/400Regular';
import { Poppins_400Regular_Italic } from '@expo-google-fonts/poppins/400Regular_Italic';
import { Poppins_500Medium } from '@expo-google-fonts/poppins/500Medium';
import { Poppins_600SemiBold } from '@expo-google-fonts/poppins/600SemiBold';
import { Poppins_700Bold } from '@expo-google-fonts/poppins/700Bold';
import { Platform, type TextStyle } from 'react-native';

/** Poppins has matching Latin and Devanagari letters. For other scripts the phone's own font steps in. */
export const FONTS = { Poppins_400Regular, Poppins_400Regular_Italic, Poppins_500Medium, Poppins_600SemiBold, Poppins_700Bold };

/** Phones can't pick a weight of a loaded font by number: every weight is a family of its own. */
export function fontFamily(weight: TextStyle['fontWeight'], italic = false) {
  const n = weight === 'bold' ? 700 : Number(weight) || 400;
  const name: keyof typeof FONTS =
    n >= 700 ? 'Poppins_700Bold' : n >= 600 ? 'Poppins_600SemiBold' : n >= 500 ? 'Poppins_500Medium' : italic ? 'Poppins_400Regular_Italic' : 'Poppins_400Regular';
  return Platform.OS === 'web' ? `${name}, system-ui, sans-serif` : name;
}
