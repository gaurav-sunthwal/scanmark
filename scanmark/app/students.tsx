import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, FlatList, Modal, Platform, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';

import CameraCapture from '@/components/Camera';
import {
  Avatar, Button, EmptyState, Field, IconButton, Loading, RollNo, Screen, Sheet, useAction,
} from '@/components/ui';
import { C, T, tabular } from '@/constants/theme';
import { buildTemplateSheet, parseStudentSheet, shareFile } from '@/utils/excel';
import { addStudent, enrollFace, importStudents, refreshStudents, useSelectedClass, useStore, useStudents } from '@/utils/store';
import { Student } from '@/utils/types';

export default function StudentsScreen() {
  const cls = useSelectedClass();
  const classId = cls?.id;
  const students = useStudents(classId);
  const loaded = useStore(s => !!classId && classId in s.students);
  const params = useLocalSearchParams<{ import?: string }>();
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [enrolling, setEnrolling] = useState<Student | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  useFocusEffect(useCallback(() => { if (classId) refreshStudents(classId).catch(() => {}); }, [classId]));

  const [runImport, importing] = useAction(async () => {
    if (!classId) return;
    const pick = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
    if (pick.canceled) return;
    const file = pick.assets[0];
    if (!/\.(xlsx|xls|csv)$/i.test(file.name ?? '')) throw new Error('Choose an Excel (.xlsx, .xls) or CSV file');
    const rows = parseStudentSheet(Platform.OS === 'web' && file.file ? await file.file.arrayBuffer() : await new File(file.uri).base64());
    if (!rows.length) throw new Error('No students found. The sheet needs a “Name” column.');
    const n = await importStudents(classId, rows);
    Alert.alert('Import done', `${n} students are in ${cls?.name}.`);
  }, 'Import failed');

  // Home's "Import your class list" lands here and opens the picker straight away.
  useEffect(() => { if (params.import === '1' && classId) runImport(); }, [params.import, classId, runImport]);

  const [template, templating] = useAction(async () => shareFile(buildTemplateSheet()), 'Could not create the template');

  const [enroll, enrollBusy] = useAction(async (base64: string) => {
    if (!enrolling) return;
    await enrollFace(enrolling, base64);
    Alert.alert('Face saved', `${enrolling.name} can now be marked by face.`);
    setEnrolling(null);
  }, 'Face not saved');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return students;
    return students.filter(s => s.name.toLowerCase().includes(q) || s.rollNumber.toLowerCase().includes(q) || s.barcode.toLowerCase().includes(q));
  }, [students, query]);
  const enrolledCount = useMemo(() => students.filter(s => s.isFaceEnrolled).length, [students]);

  const renderItem = useCallback(({ item, index }: { item: Student; index: number }) => (
    <StudentRow student={item} first={index === 0} onEnroll={setEnrolling} />
  ), []);

  if (!cls) {
    return <Screen title="Students"><EmptyState icon="albums-outline" title="Pick a class first" action={<Button title="Classes" onPress={() => router.replace('/classes')} />} /></Screen>;
  }

  return (
    <Screen
      title="Students"
      subtitle={cls.name}
      scroll={false}
      right={<IconButton icon="add" label="Add student" tone="accent" onPress={() => setAdding(true)} />}
    >
      <FlatList
        data={filtered}
        keyExtractor={s => s.id}
        renderItem={renderItem}
        contentContainerStyle={s.list}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={20}
        windowSize={10}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => {
          setRefreshing(true);
          await refreshStudents(cls.id, true).catch(() => {});
          setRefreshing(false);
        }} />}
        ListHeaderComponent={
          <View style={s.header}>
            <View style={s.summary}>
              <Text style={[T.meta, tabular]}>{students.length} students · {enrolledCount} with face saved</Text>
            </View>
            <View style={s.search}>
              <Ionicons name="search" size={18} color={C.muted} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Search"
                placeholderTextColor={C.muted}
                style={s.searchInput}
                autoCorrect={false}
                clearButtonMode="while-editing"
              />
            </View>
            <View style={s.actions}>
              <Button style={s.flex} variant="secondary" icon="cloud-upload-outline" title="Import" loading={importing} onPress={() => runImport()} />
              <Button style={s.flex} variant="secondary" icon="document-outline" title="Template" loading={templating} onPress={() => template()} />
            </View>
          </View>
        }
        ListFooterComponent={filtered.length ? <View style={s.listEnd} /> : undefined}
        ListEmptyComponent={
          !loaded ? <Loading label="Loading students" /> : query ? (
            <EmptyState icon="search" title="No match" body={`Nobody matches “${query}”.`} />
          ) : (
            <EmptyState
              icon="people-outline"
              title="No students yet"
              body="Import an Excel or CSV list, or add students one at a time."
              action={<Button title="Import a class list" icon="cloud-upload-outline" onPress={() => runImport()} />}
            />
          )
        }
      />

      <AddStudentSheet classId={cls.id} visible={adding} onClose={() => setAdding(false)} />

      <Modal visible={!!enrolling} animationType="slide" onRequestClose={() => setEnrolling(null)}>
        {enrolling && (
          <CameraCapture
            title={enrolling.name}
            hint="Fit one face inside the oval"
            guide="face"
            busy={enrollBusy}
            busyLabel="Saving face"
            onCapture={b64 => enroll(b64).then(() => {})}
            onClose={() => setEnrolling(null)}
          />
        )}
      </Modal>
    </Screen>
  );
}

const StudentRow = memo(function StudentRow({ student, first, onEnroll }: { student: Student; first: boolean; onEnroll: (s: Student) => void }) {
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/student-details', params: { id: student.id } })}
      style={({ pressed }) => [s.row, first ? s.rowFirst : s.divider, pressed && { backgroundColor: C.raised }]}
    >
      <RollNo>{student.rollNumber}</RollNo>
      <Avatar name={student.name} uri={student.imageUrl} size={40} />
      <View style={s.flex}>
        <Text style={T.body} numberOfLines={1}>{student.name}</Text>
        <Text style={[T.meta, tabular]} numberOfLines={1}>{student.barcode}</Text>
      </View>
      {student.isFaceEnrolled ? (
        <Ionicons name="happy-outline" size={20} color={C.present} accessibilityLabel="Face saved" />
      ) : (
        <IconButton icon="camera-outline" label={`Save face for ${student.name}`} onPress={() => onEnroll(student)} />
      )}
    </Pressable>
  );
});

function AddStudentSheet({ classId, visible, onClose }: { classId: string; visible: boolean; onClose: () => void }) {
  const [name, setName] = useState('');
  const [roll, setRoll] = useState('');
  const [barcode, setBarcode] = useState('');
  const [save, busy] = useAction(async () => {
    if (!name.trim() || !roll.trim()) throw new Error('Enter a name and roll number');
    await addStudent(classId, name.trim(), roll.trim(), barcode.trim() || roll.trim());
    setName(''); setRoll(''); setBarcode('');
    onClose();
  }, 'Student not added');

  return (
    <Sheet visible={visible} onClose={onClose} title="Add student">
      <Field label="Full name" value={name} onChangeText={setName} placeholder="Aarav Sharma" autoFocus />
      <Field label="Roll number" value={roll} onChangeText={setRoll} placeholder="12" />
      <Field label="Barcode on ID card (optional)" value={barcode} onChangeText={setBarcode} placeholder="Same as roll number if empty" autoCapitalize="none" />
      <Button title="Add student" onPress={() => save()} loading={busy} />
    </Sheet>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  list: { paddingHorizontal: 20, paddingBottom: 40 },
  header: { gap: 12, paddingBottom: 16 },
  summary: { flexDirection: 'row' },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, paddingHorizontal: 12, borderRadius: 10, backgroundColor: C.card, borderWidth: 1, borderColor: C.border },
  searchInput: { flex: 1, fontSize: 16, color: C.text },
  actions: { flexDirection: 'row', gap: 12 },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingHorizontal: 12,
    backgroundColor: C.card, borderLeftWidth: 1, borderRightWidth: 1, borderColor: C.border,
  },
  rowFirst: { borderTopWidth: 1, borderTopLeftRadius: 16, borderTopRightRadius: 16 },
  divider: { borderTopWidth: 1 },
  // Closes the card drawn by the rows (rows carry top/left/right borders so dividers don't double up).
  listEnd: {
    height: 8, backgroundColor: C.card, borderWidth: 1, borderTopWidth: 0, borderColor: C.border,
    borderBottomLeftRadius: 16, borderBottomRightRadius: 16,
  },
});
