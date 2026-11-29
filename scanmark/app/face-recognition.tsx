import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, FadeOut } from 'react-native-reanimated';

import CameraCapture from '@/components/Camera';
import IdCard from '@/components/IdCard';
import { Button, errorMessage, RollNo, Tick } from '@/components/ui';
import { C, T, tabular } from '@/constants/theme';
import { api } from '@/utils/api';
import { dayStats, mark, refreshDay, refreshStudents, today, useMarks, useSelectedClass, useStudents } from '@/utils/store';
import { Student } from '@/utils/types';

type Found = { student: Student; already: boolean };

/** Photograph one or several students; everyone whose saved face is found is marked present. */
export default function FaceRecognitionScreen() {
  const cls = useSelectedClass();
  const classId = cls?.id;
  const students = useStudents(classId);
  const marks = useMarks(classId);
  const stats = useMemo(() => dayStats(students, marks), [students, marks]);
  const enrolled = useMemo(() => students.filter(s => s.isFaceEnrolled).length, [students]);
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<{ found: Found[]; unknown: number; at: number } | null>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    if (!classId) return;
    refreshStudents(classId).catch(() => {});
    refreshDay(classId).catch(() => {});
  }, [classId]);
  useEffect(() => () => clearTimeout(hideTimer.current), []);

  const recognize = async (base64: string) => {
    if (!classId) return;
    setBusy(true);
    try {
      // Same matcher as Group photo: 1 face or 15, everyone recognized is marked.
      const r = await api.recognizeGroup(base64, classId);
      const byId = new Map(students.map(s => [s.id, s]));
      const found: Found[] = r.recognized
        .map(x => byId.get(String(x.studentId)))
        .filter((s): s is Student => !!s)
        .map(student => ({ student, already: marks[student.id]?.status === 'present' }));

      if (!found.length) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
        Alert.alert(
          'No match',
          r.unrecognized_count
            ? `Found ${r.unrecognized_count} face${r.unrecognized_count === 1 ? '' : 's'}, but none match a saved face in ${cls?.name}. Save their faces from the Students screen, or try better light.`
            : 'No face found in the photo. Move closer and make sure faces are well lit.',
        );
        return;
      }
      mark(classId, today(), found.filter(f => !f.already).map(f => f.student.id), 'present');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setLast({ found, unknown: r.unrecognized_count, at: Date.now() });
      clearTimeout(hideTimer.current);
      hideTimer.current = setTimeout(() => setLast(null), found.length > 1 ? 8000 : 5000);
    } catch (e) {
      Alert.alert('Recognition failed', errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (cls && enrolled === 0 && students.length > 0) {
    return (
      <View style={s.empty}>
        <Text style={s.emptyTitle}>No faces saved yet</Text>
        <Text style={s.emptyBody}>Save a photo for each student first. Open Students and tap the camera next to a name.</Text>
        <Button title="Open students" onPress={() => router.replace('/students')} />
        <Button variant="ghost" title="Back" onPress={() => router.back()} />
      </View>
    );
  }

  return (
    <CameraCapture
      title={cls ? `Face · ${cls.name}` : 'Face'}
      hint="One person or a group, faces clearly visible"
      multiFace
      busy={busy}
      busyLabel="Matching faces"
      onCapture={recognize}
      onClose={() => router.back()}
    >
      {!last ? (
        <Text style={s.count}>{stats.present} of {stats.total} present · {enrolled} faces saved</Text>
      ) : last.found.length === 1 ? (
        <IdCard key={last.at} student={last.found[0].student} label={last.found[0].already ? 'Already' : 'Present'} muted={last.found[0].already} />
      ) : (
        <Animated.View key={last.at} entering={FadeInDown.duration(200)} exiting={FadeOut.duration(150)} style={s.result}>
          <Text style={[T.heading, tabular]}>
            {last.found.length} recognized{last.unknown ? ` · ${last.unknown} unknown` : ''}
          </Text>
          {last.found.slice(0, 6).map(f => (
            <View key={f.student.id} style={s.row}>
              <RollNo>{f.student.rollNumber}</RollNo>
              <Text style={[T.body, s.flex]} numberOfLines={1}>{f.student.name}</Text>
              {f.already && <Text style={T.meta}>Already</Text>}
              <Tick status="present" />
            </View>
          ))}
          {last.found.length > 6 && <Text style={T.meta}>and {last.found.length - 6} more</Text>}
        </Animated.View>
      )}
    </CameraCapture>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  count: { color: '#fff', fontSize: 14, textAlign: 'center', ...tabular },
  result: { backgroundColor: C.card, borderRadius: 16, padding: 16, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 32 },
  empty: { flex: 1, backgroundColor: C.camera, justifyContent: 'center', padding: 24, gap: 12 },
  emptyTitle: { color: '#fff', fontSize: 20, fontWeight: '500', textAlign: 'center' },
  emptyBody: { color: 'rgba(255,255,255,0.7)', fontSize: 15, textAlign: 'center', lineHeight: 22, marginBottom: 8 },
});
