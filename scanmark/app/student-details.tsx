import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Alert, Modal, StyleSheet, Text, View } from 'react-native';

import CameraCapture from '@/components/Camera';
import { Avatar, Button, Card, confirm, EmptyState, Row, Screen, SectionLabel, Tick, useAction } from '@/components/ui';
import { C, mono, T, tabular } from '@/constants/theme';
import { enrollFace, refreshHistory, removeFace, useClassById, useStore } from '@/utils/store';

export default function StudentDetails() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const student = useStore(s => {
    for (const list of Object.values(s.students)) {
      const hit = list.find(st => st.id === id);
      if (hit) return hit;
    }
    return null;
  });
  const cls = useClassById(student?.classId);
  const marksByKey = useStore(s => s.marks);
  const [camera, setCamera] = useState(false);

  useEffect(() => {
    if (student) refreshHistory(student.classId).catch(() => {});
  }, [student?.classId]); // eslint-disable-line react-hooks/exhaustive-deps

  // This student's mark on every recorded day of the class, newest first.
  const history = useMemo(() => {
    if (!student) return [];
    const prefix = `${student.classId}|`;
    return Object.entries(marksByKey)
      .filter(([k]) => k.startsWith(prefix))
      .map(([k, marks]) => ({ date: k.slice(prefix.length), mark: marks[student.id] }))
      .filter(d => d.mark)
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [marksByKey, student]);
  const presentDays = history.filter(d => d.mark.status === 'present').length;

  const [save, saving] = useAction(async (base64: string) => {
    if (!student) return;
    await enrollFace(student, base64);
    setCamera(false);
    Alert.alert('Face saved', `${student.name} can now be marked by face.`);
  }, 'Face not saved');
  const [remove, removing] = useAction(async () => { if (student) await removeFace(student); }, 'Could not remove the face');

  if (!student) {
    return (
      <Screen title="Student">
        <EmptyState icon="person-outline" title="Student not found" body="They may have been removed from the class." action={<Button title="Back" onPress={() => router.back()} />} />
      </Screen>
    );
  }

  return (
    <Screen title="Student">
      <Card style={s.idCard}>
        <Avatar name={student.name} uri={student.imageUrl} size={88} />
        <View style={s.idText}>
          <Text style={T.title} numberOfLines={2}>{student.name}</Text>
          <Text style={[T.secondary, tabular]}>Roll {student.rollNumber}</Text>
          <Text style={s.barcode} numberOfLines={1}>{student.barcode}</Text>
        </View>
      </Card>

      <Card>
        <Row first icon="albums-outline" title={cls?.name ?? 'Class'} subtitle="Class" />
        <Row
          icon={student.isFaceEnrolled ? 'happy-outline' : 'scan-outline'}
          title={student.isFaceEnrolled ? 'Face saved' : 'No face saved'}
          subtitle={student.isFaceEnrolled ? 'Can be marked by face and in group photos' : 'Save a photo to mark this student by face'}
          right={<View />}
        />
      </Card>

      <View style={s.actions}>
        <Button
          style={s.flex}
          icon="camera-outline"
          title={student.isFaceEnrolled ? 'Retake face' : 'Save face'}
          onPress={() => setCamera(true)}
        />
        {student.isFaceEnrolled && (
          <Button
            style={s.flex}
            variant="danger"
            icon="trash-outline"
            title="Remove face"
            loading={removing}
            onPress={() => confirm('Remove face', `${student.name} will need a new photo to be marked by face.`, 'Remove', () => remove())}
          />
        )}
      </View>

      <SectionLabel right={history.length ? <Text style={[T.meta, tabular]}>{presentDays} of {history.length} days present</Text> : undefined}>
        Attendance
      </SectionLabel>
      <Card>
        {history.length === 0 ? (
          <EmptyState icon="calendar-outline" title="No attendance yet" body="Days this student is marked will show here." />
        ) : history.slice(0, 60).map((d, i) => (
          <View key={d.date} style={[s.day, i > 0 && s.divider]}>
            <Text style={[T.body, s.flex, tabular]}>
              {new Date(`${d.date}T00:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}
            </Text>
            <Text style={T.meta}>{d.mark.status === 'present' ? 'Present' : 'Absent'}</Text>
            <Tick status={d.mark.status} />
          </View>
        ))}
      </Card>

      <Modal visible={camera} animationType="slide" onRequestClose={() => setCamera(false)}>
        <CameraCapture
          title={student.name}
          hint="Fit one face inside the oval"
          guide="face"
          busy={saving}
          busyLabel="Saving face"
          onCapture={b64 => save(b64).then(() => {})}
          onClose={() => setCamera(false)}
        />
      </Modal>
    </Screen>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  idCard: { flexDirection: 'row', alignItems: 'center', gap: 16, padding: 20 },
  idText: { flex: 1, gap: 4 },
  barcode: { fontSize: 13, color: C.muted, fontFamily: mono, letterSpacing: 1 },
  actions: { flexDirection: 'row', gap: 12 },
  day: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 48, paddingHorizontal: 16 },
  divider: { borderTopWidth: 1, borderTopColor: C.border },
});
