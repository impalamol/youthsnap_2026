import { View } from 'react-native';

import { AppText } from '@/components/ui';
import { Spacing, useTheme } from '@/constants/theme';

import type { DateTimeFieldProps } from './date-time-field';

const pad = (n: number) => String(n).padStart(2, '0');

/** The browser's own picker, for the web preview. */
export function DateTimeField({ label, value, onChange }: DateTimeFieldProps) {
  const t = useTheme();
  const local = `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}T${pad(value.getHours())}:${pad(value.getMinutes())}`;
  return (
    <View style={{ gap: Spacing.one }}>
      <AppText variant="label">{label}</AppText>
      <input
        type="datetime-local"
        aria-label={label}
        value={local}
        onChange={(e) => e.target.value && onChange(new Date(e.target.value))}
        style={{ padding: 12, borderRadius: 12, border: `1px solid ${t.border}`, background: t.surface, color: t.text, fontSize: 15 }}
      />
    </View>
  );
}
