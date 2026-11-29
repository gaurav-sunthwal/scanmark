import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Alert, Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import CameraCapture from '@/components/Camera';
import { Avatar, Button, Card, errorMessage, RollNo, Tick } from '@/components/ui';
import { C, T, tabular } from '@/constants/theme';
import { api } from '@/utils/api';
import { mark, refreshDay, refreshStudents, today, useSelectedClass, useStudents } from '@/utils/store';
import { Student } from '@/utils/types';

type Result = { found: { student: Student; confidence: number }[]; unknown: number };

/** Photograph the whole room; everyone whose saved face is found is marked present. */
export default function FaceGroupScreen() {
  const cls = useSelectedClass();
  const classId = cls?.id;
  const students = useStudents(classId);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const enrolled = useMemo(() => students.filter(s => s.isFaceEnrolled).length, [students]);

  useEffect(() => {
    if (!classId) return;
    refreshStudents(classId).catch(() => {});
    refreshDay(classId).catch(() => {});
  }, [classId]);

  const recognize = async (base64: string) => {
    if (!classId) return;
    setBusy(true);
    try {
      const r = await api.recognizeGroup(base64, classId);
      const byId = new Map(students.map(s => [s.id, s]));
      const found = r.recognized
        .map(x => ({ student: byId.get(String(x.studentId))!, confidence: x.confidence }))
        .filter(x => x.student);
      mark(classId, today(), found.map(f => f.student.id), 'present');
      Haptics.notificationAsync(found.length ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Warning).catch(() => {});
      setResult({ found, unknown: r.unrecognized_count });
    } catch (e) {
      Alert.alert('Recognition failed', errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <CameraCapture
        title={cls ? `Group photo · ${cls.name}` : 'Group photo'}
        hint="Everyone’s face visible and well lit"
        multiFace
        busy={busy}
        busyLabel="Matching faces"
        onCapture={recognize}
        onClose={() => router.back()}
      >
        <Text style={s.count}>{enrolled} of {students.length} students have a saved face</Text>
      </CameraCapture>

      <Modal visible={!!result} animationType="slide" onRequestClose={() => setResult(null)} presentationStyle="pageSheet">
        <SafeAreaView style={s.sheet} edges={['bottom']}>
          <ScrollView contentContainerStyle={s.body}>
            <View style={s.head}>
              <Text style={s.figure}>{result?.found.length ?? 0}</Text>
              <Text style={T.secondary}>
                marked present{result?.unknown ? ` · ${result.unknown} face${result.unknown === 1 ? '' : 's'} not recognized` : ''}
              </Text>
            </View>
            <Card>
              {result?.found.length ? result.found.map((f, i) => (
                <View key={f.student.id} style={[s.row, i > 0 && s.divider]}>
                  <RollNo>{f.student.rollNumber}</RollNo>
                  <Avatar name={f.student.name} uri={f.student.imageUrl} size={36} />
                  <Text style={[T.body, s.flex]} numberOfLines={1}>{f.student.name}</Text>
                  <Tick status="present" />
                </View>
              )) : (
                <Text style={[T.secondary, s.none]}>
                  Nobody was recognized. Check the light, move closer, and make sure students have saved faces.
                </Text>
              )}
            </Card>
          </ScrollView>
          <View style={s.footer}>
            <Button style={s.flex} variant="secondary" title="Done" onPress={() => { setResult(null); router.back(); }} />
            <Button style={s.flex} title="Take another" icon="camera-outline" onPress={() => setResult(null)} />
          </View>
        </SafeAreaView>
      </Modal>
    </>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  count: { color: '#fff', fontSize: 14, textAlign: 'center', ...tabular },
  sheet: { flex: 1, backgroundColor: C.bg },
  body: { padding: 20, gap: 16, width: '100%', maxWidth: 640, alignSelf: 'center' },
  head: { gap: 4, paddingTop: 12 },
  figure: { fontSize: 44, fontWeight: '500', color: C.text, ...tabular },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 56, paddingHorizontal: 16 },
  divider: { borderTopWidth: 1, borderTopColor: C.border },
  none: { padding: 16 },
  footer: { flexDirection: 'row', gap: 12, paddingHorizontal: 20, paddingTop: 12, width: '100%', maxWidth: 640, alignSelf: 'center' },
});
