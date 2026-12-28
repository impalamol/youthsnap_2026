import type { PropsWithChildren } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/icon';
import { AppText } from '@/components/ui';
import { MaxContentWidth, Radius, Spacing, useTheme } from '@/constants/theme';

export interface SheetAction {
  label: string;
  icon: IconName;
  onPress: () => void;
  destructive?: boolean;
}

/** Bottom sheet. Works on web too, where Alert.alert with buttons isn't available. */
export function Sheet({
  visible,
  onClose,
  title,
  actions,
  children,
}: PropsWithChildren<{ visible: boolean; onClose: () => void; title?: string; actions?: SheetAction[] }>) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      {/* Keeps text fields in a sheet above the keyboard. */}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close">
          <Pressable
            style={[styles.sheet, { backgroundColor: t.raised, borderColor: t.border, paddingBottom: insets.bottom + Spacing.three }]}
            onPress={(e) => e.stopPropagation()}>
            <View style={[styles.handle, { backgroundColor: t.border }]} />
            {title && (
              <AppText variant="heading" style={{ marginBottom: Spacing.two }}>
                {title}
              </AppText>
            )}
            {children}
            {actions && (
            <ScrollView style={{ flexShrink: 1 }} bounces={false}>
            {actions.map((a) => (
              <Pressable
                key={a.label}
                accessibilityRole="button"
                onPress={() => {
                  onClose();
                  a.onPress();
                }}
                style={({ pressed }) => [styles.action, pressed && { backgroundColor: t.surfaceStrong }]}>
                <Icon name={a.icon} size={20} color={a.destructive ? t.danger : t.text} />
                <AppText color={a.destructive ? 'danger' : 'text'}>{a.label}</AppText>
              </Pressable>
            ))}
            </ScrollView>
            )}
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  sheet: {
    width: '100%',
    maxWidth: MaxContentWidth,
    maxHeight: '90%', // a long menu scrolls
    alignSelf: 'center',
    borderTopLeftRadius: Radius.lg,
    borderTopRightRadius: Radius.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
    padding: Spacing.three,
    gap: Spacing.one,
  },
  handle: { width: 40, height: 4, borderRadius: 2, alignSelf: 'center', marginBottom: Spacing.two },
  action: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, padding: Spacing.three, borderRadius: Radius.md },
});
