import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';

/** A light tick under the finger, for likes. Phones without it stay quiet. */
export const tick = () => {
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
};

/** Android says "Copied" by itself, so the vibration is enough. */
export const copy = (text: string) => {
  Clipboard.setStringAsync(text).then(tick).catch(() => {});
};
