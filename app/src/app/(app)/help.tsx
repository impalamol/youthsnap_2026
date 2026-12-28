import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { KeyboardScreen } from '@/components/keyboard-screen';
import { AppText, Button, Column, ErrorBanner, Field } from '@/components/ui';
import { Radius, Spacing, useTheme } from '@/constants/theme';
import { post } from '@/lib/api';
import { FAQ, INFO_PAGES, type InfoPageName } from '@/lib/info-pages';

export default function HelpScreen() {
  const t = useTheme();
  const [open, setOpen] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async () => {
    setSending(true);
    setError(null);
    try {
      await post('/feedback', { message, device: `${Platform.OS} ${Platform.Version ?? ''} · app ${Constants.expoConfig?.version ?? '?'}` });
      setMessage('');
      setSent(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send it. Please try again.');
    } finally {
      setSending(false);
    }
  };

  return (
    <KeyboardScreen>
      <ScrollView keyboardShouldPersistTaps="handled">
        <Column style={{ padding: Spacing.three, gap: Spacing.three }}>
          <AppText variant="heading">Questions people ask</AppText>
          <View style={[styles.group, { backgroundColor: t.surface }]}>
            {FAQ.map(({ q, a }, i) => (
              <Pressable
                key={q}
                onPress={() => setOpen(open === q ? null : q)}
                accessibilityRole="button"
                accessibilityState={{ expanded: open === q }}
                style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.border }]}>
                <View style={styles.line}>
                  <AppText variant="label" style={{ flex: 1 }}>
                    {q}
                  </AppText>
                  <Icon name={open === q ? 'caret-up' : 'caret-down'} size={16} color={t.textSecondary} />
                </View>
                {open === q && <AppText color="textSecondary">{a}</AppText>}
              </Pressable>
            ))}
          </View>

          <AppText variant="heading">Something not working?</AppText>
          <Field
            label="Tell us what happened, or share an idea"
            value={message}
            onChangeText={(text) => {
              setMessage(text);
              setSent(false);
            }}
            multiline
            maxLength={2000}
            placeholder="I tapped … and then …"
            hint="We also get your app version and phone system. To report a person or a post, use Report in its menu."
          />
          {sent && (
            <AppText color="primary" accessibilityLiveRegion="polite">
              Thank you! We got your message.
            </AppText>
          )}
          <ErrorBanner message={error} />
          <Button title="Send" onPress={send} loading={sending} disabled={message.trim().length < 10} />

          <View style={[styles.group, { backgroundColor: t.surface }]}>
            {(Object.keys(INFO_PAGES) as InfoPageName[]).map((page, i) => (
              <Pressable
                key={page}
                onPress={() => router.push({ pathname: '/info/[page]', params: { page } })}
                accessibilityRole="link"
                style={[styles.row, styles.line, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.border }]}>
                <AppText variant="label" style={{ flex: 1 }}>
                  {INFO_PAGES[page].title}
                </AppText>
                <Icon name="caret-right" size={16} color={t.textSecondary} />
              </Pressable>
            ))}
          </View>
          <AppText variant="caption" style={{ textAlign: 'center' }}>
            YouthSnap {Constants.expoConfig?.version}
          </AppText>
        </Column>
      </ScrollView>
    </KeyboardScreen>
  );
}

const styles = StyleSheet.create({
  group: { borderRadius: Radius.lg, paddingHorizontal: Spacing.three },
  row: { paddingVertical: Spacing.three, gap: Spacing.two },
  line: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
});
