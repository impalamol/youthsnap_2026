import { createContext, use } from 'react';
import { Platform, StyleSheet, Text as NativeText, TextInput as NativeTextInput, type TextInputProps, type TextProps, type TextStyle } from 'react-native';

import { fontFamily } from '@/lib/fonts';

const InsideText = createContext(false);

function withFont(style: TextStyle, inside: boolean): TextStyle {
  // Text inside other text keeps the font around it, unless it asks for something else.
  if (inside && !style.fontWeight && !style.fontStyle) return style;
  return { ...style, fontFamily: fontFamily(style.fontWeight, style.fontStyle === 'italic'), fontWeight: 'normal', fontStyle: 'normal' };
}

/** Use these instead of React Native's own: they show the app's font in the weight you ask for with `fontWeight`. */
export function Text({ style, ...props }: TextProps) {
  const inside = use(InsideText);
  return (
    <InsideText value={true}>
      <NativeText {...props} style={[{ includeFontPadding: false }, withFont(StyleSheet.flatten(style) ?? {}, inside)]} />
    </InsideText>
  );
}

export function TextInput({ style, ...props }: TextInputProps) {
  return <NativeTextInput {...props} style={[{ includeFontPadding: false }, withFont(StyleSheet.flatten(style) ?? {}, false)]} />;
}

/** One line that grows with the text, for chats and comments. A browser would make it two lines high from the start. */
export function ComposerInput({ style, ...props }: TextInputProps) {
  return <TextInput multiline {...(Platform.OS === 'web' && { rows: 1 })} {...props} style={[styles.composer, style]} />;
}

const styles = StyleSheet.create({
  composer: { flex: 1, minHeight: 44, maxHeight: 120, paddingVertical: 12, fontSize: 15, lineHeight: 20, textAlignVertical: 'center' },
});
