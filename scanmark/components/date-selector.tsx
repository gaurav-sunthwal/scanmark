import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { IconButton } from '@/components/ui';
import { C, T, tabular } from '@/constants/theme';
import { today } from '@/utils/store';

const WEEK = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const pad = (n: number) => String(n).padStart(2, '0');

/** Month calendar. Days with records get a dot; future days are disabled. */
export default function DateSelector({ selectedDate, onDateSelect, markedDates }: {
  selectedDate: string;
  onDateSelect: (date: string) => void;
  markedDates?: Set<string>;
}) {
  const [month, setMonth] = useState(() => {
    const [y, m] = selectedDate.split('-').map(Number);
    return { y, m: m - 1 };
  });
  const first = new Date(month.y, month.m, 1);
  const daysInMonth = new Date(month.y, month.m + 1, 0).getDate();
  const cells: (number | null)[] = [...Array(first.getDay()).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)];
  const now = today();
  const shift = (d: number) => setMonth(({ y, m }) => ({ y: m + d < 0 ? y - 1 : m + d > 11 ? y + 1 : y, m: (m + d + 12) % 12 }));

  return (
    <View style={s.root}>
      <View style={s.header}>
        <IconButton icon="chevron-back" label="Previous month" onPress={() => shift(-1)} />
        <Text style={T.section}>{first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</Text>
        <IconButton icon="chevron-forward" label="Next month" onPress={() => shift(1)} />
      </View>
      <View style={s.grid}>
        {WEEK.map((d, i) => <Text key={i} style={[s.cell, s.week]}>{d}</Text>)}
        {cells.map((day, i) => {
          if (!day) return <View key={`e${i}`} style={s.cell} />;
          const date = `${month.y}-${pad(month.m + 1)}-${pad(day)}`;
          const selected = date === selectedDate;
          const future = date > now;
          return (
            <Pressable
              key={date}
              disabled={future}
              onPress={() => onDateSelect(date)}
              accessibilityRole="button"
              accessibilityState={{ selected, disabled: future }}
              style={[s.cell, s.day, selected && s.selected, date === now && !selected && s.today]}
            >
              <Text style={[s.dayText, selected && { color: C.onAccent }, future && { color: C.faint }]}>{day}</Text>
              {markedDates?.has(date) && <View style={[s.dot, selected && { backgroundColor: C.onAccent }]} />}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { gap: 12 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: `${100 / 7}%`, aspectRatio: 1, alignItems: 'center', justifyContent: 'center' },
  week: { fontSize: 12, color: C.muted, textAlign: 'center', textAlignVertical: 'center', lineHeight: 40 },
  day: { borderRadius: 10 },
  selected: { backgroundColor: C.accent },
  today: { borderWidth: 1, borderColor: C.accent },
  dayText: { fontSize: 15, color: C.text, ...tabular },
  dot: { position: 'absolute', bottom: 6, width: 4, height: 4, borderRadius: 2, backgroundColor: C.accent },
});
