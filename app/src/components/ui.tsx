import { Image } from 'expo-image';
import type { PropsWithChildren, ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Switch, View, type StyleProp, type TextInputProps, type TextProps, type ViewStyle } from 'react-native';

import { Text, TextInput } from '@/components/text';
import { Icon, type IconName } from '@/components/icon';
import { LogoColors, Fonts, MaxContentWidth, Radius, Spacing, useTheme, type Palette } from '@/constants/theme';
import { photoUri } from '@/lib/api';
import { activity } from '@/lib/format';
import type { Author } from '@/lib/types';

type TextVariant = 'body' | 'small' | 'caption' | 'title' | 'heading' | 'label';

export function AppText({
  variant = 'body',
  color,
  style,
  ...rest
}: TextProps & { variant?: TextVariant; color?: keyof Palette }) {
  const t = useTheme();
  return (
    <Text
      style={[
        { color: t[color ?? (variant === 'caption' ? 'textSecondary' : 'text')], fontFamily: Fonts?.sans },
        textStyles[variant],
        style,
      ]}
      {...rest}
    />
  );
}

/** Phone sizes, close to other social apps. */
const textStyles = StyleSheet.create({
  body: { fontSize: 14, lineHeight: 20 },
  small: { fontSize: 13, lineHeight: 18 },
  caption: { fontSize: 12, lineHeight: 16 },
  label: { fontSize: 14, lineHeight: 19, fontWeight: '600' },
  heading: { fontSize: 16, lineHeight: 22, fontWeight: '700' },
  title: { fontSize: 22, lineHeight: 29, fontWeight: '700' },
});

/** A thin line between the sections of a page. */
export function Divider() {
  const t = useTheme();
  return <View style={{ height: 1, backgroundColor: t.border }} />;
}

/** Centers content in a readable column on tablets / desktop web. */
export function Column({ children, style }: PropsWithChildren<{ style?: StyleProp<ViewStyle> }>) {
  return <View style={[{ width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center' }, style]}>{children}</View>;
}

export function Button({
  title,
  onPress,
  variant = 'primary',
  loading,
  disabled,
  icon,
  small,
  iconOnly,
  style,
}: {
  title: string;
  onPress?: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  loading?: boolean;
  disabled?: boolean;
  icon?: IconName;
  small?: boolean;
  /** Shows just the icon; the title is still read out by screen readers. */
  iconOnly?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const filled = variant === 'primary' || variant === 'danger';
  // A disabled button turns gray: half-transparent blue is hard to read, most of all in the dark.
  const off = !!disabled && !loading && filled;
  const bg = off ? t.surfaceStrong : { primary: t.primary, secondary: t.surfaceStrong, ghost: 'transparent', danger: t.danger }[variant];
  const fg = off ? t.textSecondary : variant === 'primary' || variant === 'danger' ? t.primaryText : variant === 'ghost' ? t.primary : t.text;
  const inactive = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: inactive, busy: loading }}
      onPress={inactive ? undefined : onPress}
      style={({ pressed }) => [
        styles.button,
        small && styles.buttonSmall,
        { backgroundColor: bg, opacity: inactive && !off ? 0.5 : pressed ? 0.8 : 1 },
        style,
      ]}>
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <>
          {icon && <Icon name={icon} size={iconOnly ? 20 : 16} color={fg} />}
          {!iconOnly && <Text numberOfLines={1} style={[styles.buttonText, small && { fontSize: 13 }, { color: fg }]}>{title}</Text>}
        </>
      )}
    </Pressable>
  );
}

export function Field({
  label,
  error,
  hint,
  right,
  tall,
  ...props
}: TextInputProps & { label: string; error?: string | null; hint?: ReactNode; right?: ReactNode; tall?: boolean }) {
  const t = useTheme();
  return (
    <View style={{ gap: Spacing.one }}>
      <AppText variant="label">{label}</AppText>
      <View style={[styles.inputWrap, { backgroundColor: t.surface, borderColor: error ? t.danger : t.border }]}>
        <TextInput
          placeholderTextColor={t.textSecondary}
          style={[styles.input, { color: t.text }, props.multiline && { minHeight: tall ? 260 : 90, textAlignVertical: 'top' }]}
          accessibilityLabel={label}
          {...props}
        />
        {right}
      </View>
      {error ? (
        <AppText variant="caption" color="danger">
          {error}
        </AppText>
      ) : typeof hint === 'string' ? (
        <AppText variant="caption">{hint}</AppText>
      ) : (
        hint
      )}
    </View>
  );
}

export function ToggleRow({
  label,
  description,
  value,
  onChange,
}: {
  label: string;
  description?: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  const t = useTheme();
  return (
    <Pressable onPress={() => onChange(!value)} style={styles.toggleRow} accessibilityRole="switch" accessibilityState={{ checked: value }}>
      <View style={{ flex: 1 }}>
        <AppText variant="label">{label}</AppText>
        {description && <AppText variant="caption">{description}</AppText>}
      </View>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: t.primary, false: t.surfaceStrong }} thumbColor="#fff" />
    </Pressable>
  );
}

export function Checkbox({ label, value, onChange }: { label: ReactNode; value: boolean; onChange: (v: boolean) => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={() => onChange(!value)}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: value }}
      style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
      <Icon name={value ? 'check-square-fill' : 'square'} size={20} color={value ? t.primary : t.textSecondary} />
      <View style={{ flex: 1 }}>{typeof label === 'string' ? <AppText variant="small">{label}</AppText> : label}</View>
    </Pressable>
  );
}

export function Chip({ label, selected, onPress }: { label: string; selected?: boolean; onPress?: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={[styles.chip, { backgroundColor: selected ? t.primary : t.surface, borderColor: selected ? t.primary : t.border }]}>
      <Text style={{ color: selected ? t.primaryText : t.text, fontSize: 13, fontWeight: '500' }}>{label}</Text>
    </Pressable>
  );
}

/** Rounded squares, like the counters of the logo's letters, instead of circles. */
export const avatarRadius = (size: number) => size * 0.34;

/** Everyone without a photo keeps one colour of the logo, picked from their name. */
const avatarColor = (name: string) => LogoColors[[...name].reduce((sum, c) => sum + c.codePointAt(0)!, 0) % LogoColors.length];

export function Avatar({ user, size = 40, showStatus }: { user: Pick<Author, 'name' | 'avatarUrl' | 'activityStatus'>; size?: number; showStatus?: boolean }) {
  const t = useTheme();
  const initials = user.name
    .split(' ')
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
  return (
    <View style={{ width: size, height: size }}>
      {user.avatarUrl ? (
        <Image source={{ uri: photoUri(user.avatarUrl, 'tile') }} style={{ width: size, height: size, borderRadius: avatarRadius(size) }} contentFit="cover" />
      ) : (
        <View style={[styles.avatarFallback, { width: size, height: size, borderRadius: avatarRadius(size), backgroundColor: avatarColor(user.name) }]}>
          <Text style={{ color: '#101214', fontWeight: '600', fontSize: size * 0.34 }}>{initials}</Text>
        </View>
      )}
      {showStatus && (
        <View style={[styles.statusDot, { backgroundColor: t.background }]}>
          <Text style={{ fontSize: Math.max(10, size * 0.28) }}>{activity(user.activityStatus).emoji}</Text>
        </View>
      )}
    </View>
  );
}

export function Card({ children, style }: PropsWithChildren<{ style?: StyleProp<ViewStyle> }>) {
  const t = useTheme();
  return <View style={[styles.card, { backgroundColor: t.background, borderColor: t.border }, style]}>{children}</View>;
}

export function EmptyState({ icon, title, message, action }: { icon: IconName; title: string; message?: string; action?: ReactNode }) {
  const t = useTheme();
  return (
    <View style={styles.empty}>
      <Icon name={icon} size={48} color={t.primary} weight="duotone" />
      <AppText variant="heading" style={{ textAlign: 'center' }}>
        {title}
      </AppText>
      {message && <AppText color="textSecondary" style={{ textAlign: 'center' }}>{message}</AppText>}
      {action}
    </View>
  );
}

export function ErrorBanner({ message }: { message: string | null }) {
  const t = useTheme();
  if (!message) return null;
  return (
    <View style={[styles.errorBanner, { backgroundColor: t.debateAgainst }]} accessibilityRole="alert">
      <Icon name="warning-circle-fill" size={16} color={t.danger} />
      <AppText variant="small" style={{ flex: 1 }}>
        {message}
      </AppText>
    </View>
  );
}

/** Bar shown while a photo or video uploads; `value` is 0–1, or null when idle. */
export function UploadProgress({ value }: { value: number | null }) {
  const t = useTheme();
  if (value === null) return null;
  const percent = Math.round(value * 100);
  return (
    <View style={{ gap: Spacing.one }} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: percent }}>
      <View style={{ height: 4, borderRadius: 2, backgroundColor: t.surfaceStrong, overflow: 'hidden' }}>
        <View style={{ height: 4, width: `${percent}%`, backgroundColor: t.primary }} />
      </View>
      <AppText variant="caption">{percent < 100 ? `Uploading ${percent}%` : 'Almost done…'}</AppText>
    </View>
  );
}

export function Loading() {
  const t = useTheme();
  return (
    <View style={{ padding: Spacing.five, alignItems: 'center' }}>
      <ActivityIndicator color={t.primary} />
    </View>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 48,
    paddingHorizontal: Spacing.four,
    borderRadius: Radius.pill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
  },
  buttonSmall: { minHeight: 36, paddingHorizontal: Spacing.three },
  buttonText: { fontSize: 14, fontWeight: '600' },
  inputWrap: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: Radius.md },
  input: { flex: 1, paddingHorizontal: Spacing.three, paddingVertical: 12, fontSize: 14, minHeight: 48 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, paddingVertical: Spacing.two },
  chip: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: Radius.pill, borderWidth: 1 },
  avatarFallback: { alignItems: 'center', justifyContent: 'center' },
  statusDot: { position: 'absolute', right: -4, bottom: -4, borderRadius: 999, padding: 1 },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: Radius.lg, padding: Spacing.three },
  empty: { alignItems: 'center', gap: Spacing.two, padding: Spacing.five },
  errorBanner: { flexDirection: 'row', gap: Spacing.two, alignItems: 'center', padding: Spacing.three, borderRadius: Radius.md },
});
