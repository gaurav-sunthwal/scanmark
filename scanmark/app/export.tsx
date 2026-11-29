import { router } from 'expo-router';
import { Alert } from 'react-native';

import { Card, confirm, EmptyState, Row, Screen, SectionLabel, useAction } from '@/components/ui';
import { buildAttendanceSheet, buildTemplateSheet, shareFile } from '@/utils/excel';
import { clearAttendance, flush, refreshHistory, refreshStudents, resetAllData, useSelectedClass, useStore } from '@/utils/store';

export default function ExportScreen() {
  const cls = useSelectedClass();

  const [exportSheet, exporting] = useAction(async () => {
    if (!cls) return;
    await flush(); // include marks taken offline
    await Promise.all([refreshStudents(cls.id, true), refreshHistory(cls.id, true)]);
    const { students, marks } = useStore.getState();
    const prefix = `${cls.id}|`;
    const days = Object.fromEntries(
      Object.entries(marks).filter(([k]) => k.startsWith(prefix)).map(([k, v]) => [k.slice(prefix.length), v]),
    );
    if (!Object.keys(days).length) throw new Error('There is no attendance to export yet');
    await shareFile(buildAttendanceSheet(cls.name, students[cls.id] ?? [], days));
  }, 'Export failed');

  const [template, templating] = useAction(async () => shareFile(buildTemplateSheet()), 'Could not create the template');
  const [clear, clearing] = useAction(async () => {
    if (!cls) return;
    await clearAttendance(cls.id);
    Alert.alert('Cleared', `All attendance for ${cls.name} is deleted.`);
  }, 'Could not clear attendance');
  const [reset, resetting] = useAction(async () => {
    await resetAllData();
    Alert.alert('Reset done', 'Every student and attendance record is deleted. Your classes are kept.', [
      { text: 'OK', onPress: () => router.dismissAll() },
    ]);
  }, 'Reset failed');

  if (!cls) return <Screen title="Export and data"><EmptyState icon="albums-outline" title="Pick a class first" /></Screen>;

  return (
    <Screen title="Export and data" subtitle={cls.name}>
      <SectionLabel>Export</SectionLabel>
      <Card>
        <Row
          first
          icon="download-outline"
          title={exporting ? 'Preparing spreadsheet…' : 'Attendance spreadsheet'}
          subtitle="Excel file, one column per day, with times"
          onPress={() => exportSheet()}
        />
        <Row
          icon="document-outline"
          title={templating ? 'Preparing…' : 'Student list template'}
          subtitle="Fill it in and import it on the Students screen"
          onPress={() => template()}
        />
      </Card>

      <SectionLabel>Delete data</SectionLabel>
      <Card>
        <Row
          first
          danger
          icon="calendar-clear-outline"
          title={clearing ? 'Clearing…' : 'Clear attendance for this class'}
          subtitle="Every day’s marks for this class. Students stay."
          onPress={() => confirm('Clear attendance', `Delete every attendance record for ${cls.name}? This can’t be undone.`, 'Delete', () => clear())}
        />
        <Row
          danger
          icon="warning-outline"
          title={resetting ? 'Resetting…' : 'Reset all data'}
          subtitle="Every student and attendance record in all classes"
          onPress={() => confirm('Reset all data', 'This deletes every student and attendance record in all your classes. It can’t be undone.', 'Reset everything', () => reset())}
        />
      </Card>
    </Screen>
  );
}
