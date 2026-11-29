import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import {
  Button, Card, confirm, EmptyState, IconButton, IconName, Legend, Row, RollNo, Screen, SectionLabel, Sheet, Tick, useAction, useWide,
} from '@/components/ui';
import { C, T, tabular } from '@/constants/theme';
import {
  clearAttendance, dayStats, endSession, refreshClasses, refreshDay, refreshStudents, selectClass, today,
  useMarks, usePendingCount, useSelectedClass, useStore, useStudents,
} from '@/utils/store';

const REGISTER_GRID_MAX = 120; // beyond this the cells get too small, fall back to a bar

export default function Home() {
  const cls = useSelectedClass();
  const classCount = useStore(s => s.classes.length);
  const [switching, setSwitching] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const classId = cls?.id;

  const refresh = useCallback(async (force = false) => {
    await refreshClasses(force).catch(() => {});
    const id = useStore.getState().classId;
    if (id) await Promise.all([refreshStudents(id, force), refreshDay(id, today(), force)]).catch(() => {});
  }, []);

  // Cheap on every focus: the store skips anything fetched in the last 30s. Also reload when the class changes.
  useFocusEffect(useCallback(() => { refresh(); }, [refresh]));
  useEffect(() => { if (classId) refresh(); }, [refresh, classId]);

  const onRefresh = async () => {
    setRefreshing(true);
    await refresh(true);
    setRefreshing(false);
  };

  return (
    <Screen
      back={false}
      wide
      refreshing={refreshing}
      onRefresh={onRefresh}
      right={
        <>
          <IconButton icon="albums-outline" label="Classes" onPress={() => router.push('/classes')} />
          <IconButton icon="settings-outline" label="Settings" onPress={() => router.push('/settings')} />
        </>
      }
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Switch class"
        onPress={() => (classCount ? setSwitching(true) : router.push('/classes'))}
        style={s.classPicker}
      >
        <View style={s.flex}>
          <Text style={T.title} numberOfLines={1}>{cls?.name ?? 'ScanMark'}</Text>
          <Text style={T.meta}>{cls ? (classCount > 1 ? 'Tap to switch class' : 'Your class') : 'No class yet'}</Text>
        </View>
        {classCount > 1 && <Ionicons name="chevron-down" size={20} color={C.text2} />}
      </Pressable>

      {!cls ? (
        <Card>
          <EmptyState
            icon="albums-outline"
            title="Create your first class"
            body="A class holds its student list and every day's attendance."
            action={<Button title="Create a class" icon="add" onPress={() => router.push('/classes')} />}
          />
        </Card>
      ) : (
        <ClassHome classId={cls.id} />
      )}

      <ClassSwitcher visible={switching} onClose={() => setSwitching(false)} />
    </Screen>
  );
}

function ClassHome({ classId }: { classId: string }) {
  const students = useStudents(classId);
  const hasStudents = students.length > 0;
  const wide = useWide();
  const today_ = <RegisterCard classId={classId} />;
  const actions = (
    <>
      <SectionLabel>{hasStudents ? 'Take attendance' : 'Get started'}</SectionLabel>
      {hasStudents ? <Modes /> : <GettingStarted />}
      <Card>
        <Row first icon="people-outline" title="Students" subtitle={`${students.length} in this class`} onPress={() => router.push('/students')} />
        <Row icon="calendar-outline" title="Attendance records" subtitle="By day, with totals" onPress={() => router.push('/attendance')} />
      </Card>
    </>
  );
  const recent = hasStudents && <RecentScans classId={classId} />;

  // Desktop: today's register and recent scans on the left, ways to take attendance on the right.
  if (wide) {
    return (
      <View style={s.columns}>
        <View style={s.mainColumn}>{today_}{recent}</View>
        <View style={s.sideColumn}>{actions}</View>
      </View>
    );
  }
  return <>{today_}{actions}{recent}</>;
}

/** Today's register: big present count, one ruled cell per student, session actions. */
const RegisterCard = memo(function RegisterCard({ classId }: { classId: string }) {
  const students = useStudents(classId);
  const marks = useMarks(classId);
  const pending = usePendingCount();
  const syncError = useStore(s => s.syncError);
  const st = useMemo(() => dayStats(students, marks), [students, marks]);
  const cells = useMemo(
    () => [...Array(st.present).fill(C.present), ...Array(st.absent).fill(C.absent), ...Array(st.unmarked).fill(null)],
    [st],
  );

  const [end, ending] = useAction(() => endSession(classId), 'Could not end the session');
  const [reset, resetting] = useAction(() => clearAttendance(classId, today()), 'Could not reset today');

  const dateLabel = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <Animated.View entering={FadeIn.duration(250)}>
      <Card style={s.register}>
        <Text style={T.meta}>{dateLabel}</Text>
        <View style={s.figureRow}>
          <Text style={s.figure}>{st.present}</Text>
          <Text style={s.figureOf}>of {st.total} present</Text>
        </View>

        {st.total > 0 && (st.total <= REGISTER_GRID_MAX ? (
          <View style={s.grid} accessibilityLabel={`${st.present} present, ${st.absent} absent, ${st.unmarked} not marked`}>
            {cells.map((color, i) => (
              <View key={i} style={[s.cell, color && { backgroundColor: color, borderColor: color }]} />
            ))}
          </View>
        ) : (
          <View style={s.bar}>
            <View style={{ flex: st.present, backgroundColor: C.present }} />
            <View style={{ flex: st.absent, backgroundColor: C.absent }} />
            <View style={{ flex: st.unmarked }} />
          </View>
        ))}

        <Legend items={[['Present', st.present, C.present], ['Absent', st.absent, C.absent], ['Unmarked', st.unmarked, C.faint]]} />

        {(pending > 0 || syncError) && (
          <View style={s.sync}>
            <Ionicons name={syncError ? 'cloud-offline-outline' : 'sync-outline'} size={14} color={C.muted} />
            <Text style={T.meta}>
              {`${syncError ? '' : 'Syncing '}${pending} mark${pending === 1 ? '' : 's'}${syncError ? ' saved on this phone, will sync when online' : ''}`}
            </Text>
          </View>
        )}

        {st.total > 0 && (
          <View style={s.sessionActions}>
            {st.unmarked > 0 && (
              <Button
                style={s.flex}
                variant="secondary"
                icon="stop-circle-outline"
                title="End session"
                loading={ending}
                onPress={() => confirm('End session',
                  `Mark the ${st.unmarked} students who weren’t scanned as absent?`, 'Mark absent', () => end(), false)}
              />
            )}
            {st.present + st.absent > 0 && (
              <Button
                style={s.flex}
                variant="danger"
                icon="refresh-outline"
                title="Reset today"
                loading={resetting}
                onPress={() => confirm('Reset today', 'Clear every mark taken today in this class?', 'Reset', () => reset())}
              />
            )}
          </View>
        )}
      </Card>
    </Animated.View>
  );
});

function Modes() {
  const modes: { icon: IconName; title: string; path: '/scanner' | '/face-recognition' | '/face-group'; primary?: boolean }[] = [
    { icon: 'barcode-outline', title: 'ID cards', path: '/scanner', primary: true },
    { icon: 'person-outline', title: 'Face', path: '/face-recognition' },
    { icon: 'people-outline', title: 'Group photo', path: '/face-group' },
  ];
  return (
    <View style={s.modes}>
      {modes.map(m => (
        <Pressable
          key={m.path}
          accessibilityRole="button"
          onPress={() => router.push(m.path)}
          style={({ pressed }) => [s.mode, pressed && s.pressed]}
        >
          <View style={[s.modeIcon, m.primary && { backgroundColor: C.accent }]}>
            <Ionicons name={m.icon} size={24} color={m.primary ? C.onAccent : C.text} />
          </View>
          <Text style={s.modeTitle}>{m.title}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function GettingStarted() {
  return (
    <View style={s.stack}>
      <Button title="Import your class list" icon="cloud-upload-outline" onPress={() => router.push({ pathname: '/students', params: { import: '1' } })} />
      <Button variant="secondary" title="Scan and add students one by one" icon="scan-outline" onPress={() => router.push('/scanner')} />
      <Text style={[T.meta, s.centerText]}>Excel or CSV with name, roll number and barcode columns</Text>
    </View>
  );
}

const RecentScans = memo(function RecentScans({ classId }: { classId: string }) {
  const students = useStudents(classId);
  const marks = useMarks(classId);
  const recent = useMemo(() => {
    const byId = new Map(students.map(st => [st.id, st]));
    return Object.entries(marks)
      .sort((a, b) => b[1].at - a[1].at)
      .slice(0, 5)
      .map(([id, m]) => ({ id, mark: m, student: byId.get(id) }))
      .filter(r => r.student);
  }, [students, marks]);

  return (
    <>
      <SectionLabel right={<Button variant="ghost" title="See all" onPress={() => router.push('/attendance')} style={s.seeAll} />}>
        Recent scans
      </SectionLabel>
      <Card>
        {recent.length === 0 ? (
          <EmptyState icon="time-outline" title="No one marked yet today" body="Students appear here as you scan them." />
        ) : recent.map((r, i) => (
          <View key={r.id} style={[s.recent, i > 0 && s.divider]}>
            <RollNo>{r.student!.rollNumber}</RollNo>
            <Text style={[T.body, s.flex]} numberOfLines={1}>{r.student!.name}</Text>
            <Text style={T.meta}>{new Date(r.mark.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</Text>
            <Tick status={r.mark.status} />
          </View>
        ))}
      </Card>
    </>
  );
});

function ClassSwitcher({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const classes = useStore(s => s.classes);
  const selected = useStore(s => s.classId);
  return (
    <Sheet visible={visible} onClose={onClose} title="Switch class">
      <Card>
        {classes.map((c, i) => (
          <Row
            key={c.id}
            first={i === 0}
            title={c.name}
            subtitle={c.description || undefined}
            onPress={() => { selectClass(c.id); onClose(); }}
            right={c.id === selected ? <Ionicons name="checkmark" size={20} color={C.accent} /> : <View />}
          />
        ))}
      </Card>
      <Button variant="secondary" icon="albums-outline" title="Manage classes" onPress={() => { onClose(); router.push('/classes'); }} />
    </Sheet>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  stack: { gap: 12 },
  columns: { flexDirection: 'row', gap: 24, alignItems: 'flex-start' },
  mainColumn: { flex: 3, gap: 16 },
  sideColumn: { flex: 2, gap: 16 },
  centerText: { textAlign: 'center' },
  pressed: { opacity: 0.85, transform: [{ scale: 0.98 }] },
  classPicker: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },

  register: { padding: 20, gap: 16 },
  figureRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8, marginTop: -8 },
  figure: { fontSize: 44, fontWeight: '500', color: C.text, ...tabular },
  figureOf: { fontSize: 16, color: C.text2, ...tabular },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  cell: { width: 16, height: 16, borderRadius: 4, borderWidth: 1, borderColor: C.faint, backgroundColor: C.card },
  bar: { flexDirection: 'row', height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: C.raised },
  sync: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sessionActions: { flexDirection: 'row', gap: 12 },

  modes: { flexDirection: 'row', gap: 12 },
  mode: { flex: 1, alignItems: 'center', gap: 8, paddingVertical: 16, backgroundColor: C.card, borderRadius: 16, borderWidth: 1, borderColor: C.border },
  modeIcon: { width: 48, height: 48, borderRadius: 12, backgroundColor: C.raised, alignItems: 'center', justifyContent: 'center' },
  modeTitle: { fontSize: 14, fontWeight: '500', color: C.text },

  seeAll: { height: 32, paddingHorizontal: 0 },
  recent: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 52, paddingHorizontal: 16 },
  divider: { borderTopWidth: 1, borderTopColor: C.border },
});
