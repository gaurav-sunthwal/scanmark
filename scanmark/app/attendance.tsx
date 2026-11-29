import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { memo, useCallback, useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';

import DateSelector from '@/components/date-selector';
import {
  Button, Card, confirm, EmptyState, IconButton, Legend, Loading, RollNo, Screen, Sheet, Tick, useAction,
} from '@/components/ui';
import { C, T, tabular } from '@/constants/theme';
import {
  clearAttendance, dayKey, dayStats, mark, refreshHistory, refreshStudents, today, useSelectedClass, useStore, useStudents,
} from '@/utils/store';
import { Mark, Student } from '@/utils/types';

type Mode = { kind: 'day'; date: string } | { kind: 'all' };

const formatDay = (date: string, opts: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long' }) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString(undefined, { ...opts, timeZone: 'UTC' });

export default function AttendanceScreen() {
  const cls = useSelectedClass();
  const classId = cls?.id;
  const students = useStudents(classId);
  const allMarks = useStore(s => s.marks);
  const [view, setView] = useState<Mode>({ kind: 'day', date: today() });
  const [picking, setPicking] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async (force = false) => {
    if (!classId) return;
    await Promise.all([refreshStudents(classId, force), refreshHistory(classId, force)]).catch(() => {});
    setLoaded(true);
  }, [classId]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  // Every recorded day for this class, newest first, with its totals.
  const days = useMemo(() => {
    if (!classId) return [];
    const prefix = `${classId}|`;
    return Object.keys(allMarks)
      .filter(k => k.startsWith(prefix) && Object.keys(allMarks[k]).length > 0)
      .map(k => k.slice(prefix.length))
      .sort((a, b) => b.localeCompare(a))
      .map(date => ({ date, ...dayStats(students, allMarks[dayKey(classId, date)]) }));
  }, [allMarks, classId, students]);
  const markedDates = useMemo(() => new Set(days.map(d => d.date)), [days]);

  const date = view.kind === 'day' ? view.date : null;
  const dayMarks = (classId && date && allMarks[dayKey(classId, date)]) || EMPTY;
  const stats = useMemo(() => dayStats(students, dayMarks), [students, dayMarks]);

  const [clear, clearing] = useAction((d?: string) => clearAttendance(classId!, d), 'Could not clear attendance');

  const toggle = useCallback((st: Student) => {
    if (!classId || !date) return;
    mark(classId, date, [st.id], dayMarks[st.id]?.status === 'present' ? 'absent' : 'present');
  }, [classId, date, dayMarks]);

  const renderStudent = useCallback(({ item, index }: { item: Student; index: number }) => (
    <StudentMarkRow student={item} status={dayMarks[item.id]?.status} first={index === 0} onToggle={toggle} />
  ), [dayMarks, toggle]);

  if (!cls) return <Screen title="Attendance"><EmptyState icon="albums-outline" title="Pick a class first" /></Screen>;

  const header = (
    <View style={s.header}>
      <View style={s.tabs}>
        <Tab label="Today" active={view.kind === 'day' && view.date === today()} onPress={() => setView({ kind: 'day', date: today() })} />
        <Tab
          label={view.kind === 'day' && view.date !== today() ? formatDay(view.date, { day: 'numeric', month: 'short' }) : 'Pick a day'}
          icon="calendar-outline"
          active={view.kind === 'day' && view.date !== today()}
          onPress={() => setPicking(true)}
        />
        <Tab label="All days" active={view.kind === 'all'} onPress={() => setView({ kind: 'all' })} />
      </View>

      {view.kind === 'day' ? (
        <Card style={s.summary}>
          <Text style={T.meta}>{formatDay(view.date)}</Text>
          <Text style={s.figure}>{stats.present}<Text style={s.figureOf}> of {stats.total} present</Text></Text>
          <Legend items={[['Present', stats.present, C.present], ['Absent', stats.absent, C.absent], ['Unmarked', stats.unmarked, C.faint]]} />
          <Text style={T.meta}>Tap a student to switch between present and absent</Text>
        </Card>
      ) : (
        <Text style={[T.meta, tabular]}>{days.length} days recorded</Text>
      )}
    </View>
  );

  const footer = (
    <Button
      variant="danger"
      icon="trash-outline"
      loading={clearing}
      style={s.clear}
      title={view.kind === 'all' ? 'Clear all days' : 'Clear this day'}
      onPress={() => view.kind === 'all'
        ? confirm('Clear all days', `Delete every attendance record for ${cls.name}? This can’t be undone.`, 'Delete all', () => clear())
        : confirm('Clear this day', `Delete attendance for ${formatDay(view.date)}?`, 'Clear', () => clear(view.date))}
    />
  );

  const refreshControl = (
    <RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(true); setRefreshing(false); }} />
  );

  return (
    <Screen title="Attendance" subtitle={cls.name} scroll={false}
      right={<IconButton icon="calendar-outline" label="Pick a day" onPress={() => setPicking(true)} />}>
      {view.kind === 'day' ? (
        <FlatList
          data={students}
          keyExtractor={st => st.id}
          renderItem={renderStudent}
          extraData={dayMarks}
          contentContainerStyle={s.list}
          refreshControl={refreshControl}
          ListHeaderComponent={header}
          ListFooterComponent={students.length ? <><View style={s.listEnd} />{stats.present + stats.absent > 0 && footer}</> : undefined}
          ListEmptyComponent={loaded ? <EmptyState icon="people-outline" title="No students in this class" /> : <Loading />}
        />
      ) : (
        <FlatList
          data={days}
          keyExtractor={d => d.date}
          contentContainerStyle={s.list}
          refreshControl={refreshControl}
          ListHeaderComponent={header}
          renderItem={({ item, index }) => (
            <Pressable
              onPress={() => setView({ kind: 'day', date: item.date })}
              style={({ pressed }) => [s.row, index === 0 ? s.rowFirst : s.divider, pressed && { backgroundColor: C.raised }]}
            >
              <View style={s.flex}>
                <Text style={T.body}>{formatDay(item.date, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</Text>
                <Text style={[T.meta, tabular]}>{item.present} present · {item.absent} absent</Text>
              </View>
              <View style={s.miniBar}>
                <View style={{ flex: item.present, backgroundColor: C.present }} />
                <View style={{ flex: item.absent, backgroundColor: C.absent }} />
                <View style={{ flex: item.unmarked }} />
              </View>
              <Ionicons name="chevron-forward" size={18} color={C.muted} />
            </Pressable>
          )}
          ListFooterComponent={days.length ? <><View style={s.listEnd} />{footer}</> : undefined}
          ListEmptyComponent={loaded ? <EmptyState icon="calendar-outline" title="No attendance yet" body="Days appear here once you mark students." /> : <Loading />}
        />
      )}

      <Sheet visible={picking} onClose={() => setPicking(false)} title="Pick a day">
        <DateSelector
          selectedDate={view.kind === 'day' ? view.date : today()}
          markedDates={markedDates}
          onDateSelect={d => { setView({ kind: 'day', date: d }); setPicking(false); }}
        />
      </Sheet>
    </Screen>
  );
}

const EMPTY: Record<string, Mark> = {};

const StudentMarkRow = memo(function StudentMarkRow({ student, status, first, onToggle }: {
  student: Student; status?: 'present' | 'absent'; first: boolean; onToggle: (s: Student) => void;
}) {
  return (
    <Pressable
      onPress={() => onToggle(student)}
      accessibilityRole="button"
      accessibilityHint="Switches between present and absent"
      style={({ pressed }) => [s.row, first ? s.rowFirst : s.divider, pressed && { backgroundColor: C.raised }]}
    >
      <RollNo>{student.rollNumber}</RollNo>
      <Text style={[T.body, s.flex]} numberOfLines={1}>{student.name}</Text>
      <Text style={[T.meta, { color: status === 'absent' ? C.absent : status ? C.present : C.muted }]}>
        {status === 'present' ? 'Present' : status === 'absent' ? 'Absent' : 'Not marked'}
      </Text>
      <Tick status={status} />
    </Pressable>
  );
});

function Tab({ label, active, onPress, icon }: { label: string; active: boolean; onPress: () => void; icon?: 'calendar-outline' }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="tab" accessibilityState={{ selected: active }} style={[s.tab, active && s.tabActive]}>
      {icon && <Ionicons name={icon} size={14} color={active ? C.text : C.text2} />}
      <Text style={[s.tabText, active && { color: C.text, fontWeight: '500' }]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  list: { paddingHorizontal: 20, paddingBottom: 40 },
  header: { gap: 16, paddingBottom: 16 },
  tabs: { flexDirection: 'row', backgroundColor: C.raised, borderRadius: 10, padding: 4, gap: 4 },
  tab: { flex: 1, height: 36, borderRadius: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  tabActive: { backgroundColor: C.card, borderWidth: 1, borderColor: C.border },
  tabText: { fontSize: 14, color: C.text2 },
  summary: { padding: 20, gap: 12 },
  figure: { fontSize: 32, fontWeight: '500', color: C.text, ...tabular },
  figureOf: { fontSize: 16, fontWeight: '400', color: C.text2 },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 16,
    backgroundColor: C.card, borderLeftWidth: 1, borderRightWidth: 1, borderColor: C.border,
  },
  rowFirst: { borderTopWidth: 1, borderTopLeftRadius: 16, borderTopRightRadius: 16 },
  divider: { borderTopWidth: 1 },
  listEnd: {
    height: 8, backgroundColor: C.card, borderWidth: 1, borderTopWidth: 0, borderColor: C.border,
    borderBottomLeftRadius: 16, borderBottomRightRadius: 16,
  },
  miniBar: { width: 64, height: 6, borderRadius: 3, overflow: 'hidden', flexDirection: 'row', backgroundColor: C.raised },
  clear: { marginTop: 24 },
});
