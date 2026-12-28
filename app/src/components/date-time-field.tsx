import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { Platform, View } from 'react-native';

import { AppText, Button } from '@/components/ui';
import { Spacing } from '@/constants/theme';

export interface DateTimeFieldProps {
  label: string;
  value: Date;
  onChange: (date: Date) => void;
}

/** Picks a date and a time with the phone's own pickers. */
export function DateTimeField({ label, value, onChange }: DateTimeFieldProps) {
  const open = (mode: 'date' | 'time') => DateTimePickerAndroid.open({ value, mode, onValueChange: (_event, date) => onChange(date) });
  return (
    <View style={{ gap: Spacing.one }}>
      <AppText variant="label">{label}</AppText>
      <View style={{ flexDirection: 'row', gap: Spacing.two }}>
        {Platform.OS === 'android' ? (
          <>
            <Button
              small
              variant="secondary"
              icon="calendar-outline"
              title={value.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })}
              onPress={() => open('date')}
            />
            <Button
              small
              variant="secondary"
              icon="time-outline"
              title={value.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
              onPress={() => open('time')}
            />
          </>
        ) : (
          <DateTimePicker value={value} mode="datetime" onValueChange={(_event, date) => onChange(date)} accessibilityLabel={label} />
        )}
      </View>
    </View>
  );
}
