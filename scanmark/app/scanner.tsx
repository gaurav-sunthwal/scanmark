import { BarcodeScanningResult, CameraView, useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Linking, Platform, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import IdCard from '@/components/IdCard';
import { Button, confirm, Field, IconButton, Legend, Sheet, useAction } from '@/components/ui';
import { C, mono, T, tabular } from '@/constants/theme';
import {
  addStudent, dayStats, endSession, mark, refreshDay, refreshStudents, today, useMarks, useSelectedClass, useStudents,
} from '@/utils/store';
import { Student } from '@/utils/types';

const SAME_CODE_COOLDOWN_MS = 3000; // the camera reports the same barcode many times a second
const norm = (code: string) => code.trim().toLowerCase();

type LastScan = { student: Student; already: boolean; at: number };

export default function ScannerScreen() {
  const cls = useSelectedClass();
  const classId = cls?.id;
  const students = useStudents(classId);
  const marks = useMarks(classId);
  const stats = useMemo(() => dayStats(students, marks), [students, marks]);
  const [permission, requestPermission] = useCameraPermissions();
  const insets = useSafeAreaInsets();

  const [torch, setTorch] = useState(false);
  const [last, setLast] = useState<LastScan | null>(null);
  const [unknownCode, setUnknownCode] = useState<string | null>(null);
  const lastCode = useRef({ code: '', at: 0 });
  const hideTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    if (!classId) return;
    refreshStudents(classId).catch(() => {});
    refreshDay(classId).catch(() => {});
  }, [classId]);
  useEffect(() => () => clearTimeout(hideTimer.current), []);

  const byBarcode = useMemo(() => new Map(students.map(st => [norm(st.barcode), st])), [students]);
  // Refs so the scan handler stays stable and doesn't re-subscribe the camera on every mark.
  const lookup = useRef(byBarcode);
  const marksRef = useRef(marks);
  useLayoutEffect(() => {
    lookup.current = byBarcode;
    marksRef.current = marks;
  });

  const show = useCallback((scan: LastScan) => {
    setLast(scan);
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setLast(null), 4000);
  }, []);

  const onScanned = useCallback(({ data }: BarcodeScanningResult) => {
    if (!classId) return;
    const code = norm(data);
    const now = Date.now();
    if (!code || (code === lastCode.current.code && now - lastCode.current.at < SAME_CODE_COOLDOWN_MS)) return;
    lastCode.current = { code, at: now };

    const student = lookup.current.get(code);
    if (!student) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      setUnknownCode(data.trim());
      return;
    }
    const already = marksRef.current[student.id]?.status === 'present';
    if (!already) mark(classId, today(), [student.id], 'present');
    Haptics.notificationAsync(already ? Haptics.NotificationFeedbackType.Warning : Haptics.NotificationFeedbackType.Success).catch(() => {});
    show({ student, already, at: now });
  }, [classId, show]);

  const [end, ending] = useAction(async () => {
    if (!classId) return;
    const r = await endSession(classId);
    confirm('Session ended', `${r.markedAbsent} students marked absent.`, 'Back to home', () => router.back(), false);
  }, 'Could not end the session');

  if (!cls) {
    return (
      <View style={[s.root, s.center, { padding: 24 }]}>
        <Text style={s.lightTitle}>Pick a class first</Text>
        <Button title="Back" onPress={() => router.back()} style={{ marginTop: 16 }} />
      </View>
    );
  }

  if (!permission?.granted) {
    return (
      <View style={[s.root, s.center, { padding: 24, gap: 16 }]}>
        <Text style={s.lightTitle}>Camera access needed</Text>
        <Text style={s.lightBody}>The camera reads the barcode on each student’s ID card.</Text>
        <Button
          title={permission?.canAskAgain === false && Platform.OS !== 'web' ? 'Open settings' : 'Allow camera'}
          onPress={() => (permission?.canAskAgain === false && Platform.OS !== 'web' ? Linking.openSettings() : requestPermission())}
        />
        <Button variant="ghost" title="Back" onPress={() => router.back()} />
      </View>
    );
  }

  return (
    <View style={s.root}>
      <CameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        enableTorch={torch}
        barcodeScannerSettings={{ barcodeTypes: ['qr', 'code128', 'code39', 'code93', 'ean13', 'ean8', 'upc_a', 'pdf417', 'itf14', 'codabar'] }}
        onBarcodeScanned={unknownCode ? undefined : onScanned}
      />

      <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
        <View style={[s.topBar, { paddingTop: insets.top + 8 }]}>
          <IconButton icon="arrow-back" label="Back" tone="dark" onPress={() => router.back()} />
          <View style={s.titleBox}>
            <Text style={s.title}>Scan ID cards</Text>
            <Text style={s.subtitle} numberOfLines={1}>{cls.name}</Text>
          </View>
          <IconButton icon={torch ? 'flashlight' : 'flashlight-outline'} label="Flashlight" tone="dark" onPress={() => setTorch(t => !t)} />
          <IconButton icon="person-outline" label="Switch to face" tone="dark" onPress={() => router.replace('/face-recognition')} />
        </View>

        <View style={s.middle} pointerEvents="none">
          <View style={s.frame}>
            <View style={[s.corner, s.tl]} /><View style={[s.corner, s.tr]} />
            <View style={[s.corner, s.bl]} /><View style={[s.corner, s.br]} />
          </View>
          <Text style={s.hint}>Hold the barcode inside the frame</Text>
        </View>

        <View style={[s.panel, { paddingBottom: insets.bottom + 16 }]}>
          {last && <IdCard key={last.at} student={last.student} label={last.already ? 'Already' : 'Present'} muted={last.already} />}

          <View style={s.counts}>
            <Text style={s.countFigure}>{stats.present}<Text style={s.countOf}> / {stats.total}</Text></Text>
            <Legend inverted items={[['Present', stats.present, C.present], ['Absent', stats.absent, C.absent], ['Left', stats.unmarked, 'rgba(255,255,255,0.5)']]} />
          </View>
          <View style={s.actions}>
            <Button style={s.flex} variant="secondary" icon="people-outline" title="Students" onPress={() => router.push('/students')} />
            <Button
              style={s.flex}
              variant="secondary"
              icon="stop-circle-outline"
              title="End session"
              loading={ending}
              disabled={stats.unmarked === 0}
              onPress={() => confirm('End session', `Mark the ${stats.unmarked} students who weren’t scanned as absent?`, 'Mark absent', () => end(), false)}
            />
          </View>
        </View>
      </View>

      <AddScannedStudent
        classId={cls.id}
        code={unknownCode}
        onDone={student => {
          setUnknownCode(null);
          lastCode.current = { code: '', at: 0 };
          if (student) {
            mark(cls.id, today(), [student.id], 'present');
            show({ student, already: false, at: Date.now() });
          }
        }}
      />
    </View>
  );
}

/** An unknown barcode: add the student to this class and mark them present in one step. */
function AddScannedStudent({ classId, code, onDone }: { classId: string; code: string | null; onDone: (s?: Student) => void }) {
  const [name, setName] = useState('');
  const [roll, setRoll] = useState('');
  const [save, busy] = useAction(async () => {
    if (!code) return;
    if (!name.trim() || !roll.trim()) throw new Error('Enter a name and roll number');
    const student = await addStudent(classId, name.trim(), roll.trim(), code);
    setName(''); setRoll('');
    onDone(student);
  }, 'Student not added');

  return (
    <Sheet visible={!!code} onClose={() => onDone()} title="New ID card">
      <Text style={T.secondary}>
        Nobody in this class has barcode <Text style={{ fontFamily: mono, color: C.text }}>{code}</Text>. Add them and mark present?
      </Text>
      <Field label="Full name" value={name} onChangeText={setName} placeholder="Aarav Sharma" autoFocus />
      <Field label="Roll number" value={roll} onChangeText={setRoll} placeholder="12" onSubmitEditing={() => save()} />
      <Button title="Add and mark present" onPress={() => save()} loading={busy} />
    </Sheet>
  );
}

const CORNER = 28;
const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.camera },
  center: { alignItems: 'center', justifyContent: 'center' },
  flex: { flex: 1 },
  lightTitle: { color: '#fff', fontSize: 20, fontWeight: '500', textAlign: 'center' },
  lightBody: { color: 'rgba(255,255,255,0.7)', fontSize: 15, textAlign: 'center', lineHeight: 22 },

  topBar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16 },
  titleBox: { flex: 1, paddingHorizontal: 4 },
  title: { color: '#fff', fontSize: 16, fontWeight: '500' },
  subtitle: { color: 'rgba(255,255,255,0.65)', fontSize: 13 },

  middle: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 },
  frame: { width: '78%', maxWidth: 560, aspectRatio: 1.6 },
  corner: { position: 'absolute', width: CORNER, height: CORNER, borderColor: '#fff' },
  tl: { top: 0, left: 0, borderTopWidth: 3, borderLeftWidth: 3, borderTopLeftRadius: 12 },
  tr: { top: 0, right: 0, borderTopWidth: 3, borderRightWidth: 3, borderTopRightRadius: 12 },
  bl: { bottom: 0, left: 0, borderBottomWidth: 3, borderLeftWidth: 3, borderBottomLeftRadius: 12 },
  br: { bottom: 0, right: 0, borderBottomWidth: 3, borderRightWidth: 3, borderBottomRightRadius: 12 },
  hint: { color: '#fff', fontSize: 14, backgroundColor: 'rgba(0,0,0,0.45)', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, overflow: 'hidden' },

  panel: {
    backgroundColor: 'rgba(15,15,16,0.88)', paddingTop: 16, paddingHorizontal: 20, gap: 16, borderTopLeftRadius: 20, borderTopRightRadius: 20,
    width: '100%', maxWidth: 560, alignSelf: 'center', // desktop: a phone-width panel, not a strip across the window
  },
  counts: { gap: 8 },
  countFigure: { color: '#fff', fontSize: 32, fontWeight: '500', ...tabular },
  countOf: { color: 'rgba(255,255,255,0.6)', fontSize: 18 },
  actions: { flexDirection: 'row', gap: 12 },

});
