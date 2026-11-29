import Constants from 'expo-constants';
import { router } from 'expo-router';
import * as Updates from 'expo-updates';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { Avatar, Button, Card, confirm, Row, Screen, SectionLabel, useAction } from '@/components/ui';
import { C, T } from '@/constants/theme';
import { API_BASE_URL } from '@/utils/api';
import { buildTemplateSheet, shareFile } from '@/utils/excel';
import { signOut, usePendingCount, useSelectedClass, useStore } from '@/utils/store';

export default function SettingsScreen() {
  const user = useStore(s => s.user);
  const cls = useSelectedClass();
  const pending = usePendingCount();

  const [template] = useAction(async () => shareFile(buildTemplateSheet()), 'Could not create the template');
  const [checkUpdate, checking] = useAction(async () => {
    if (!Updates.isEnabled) {
      Alert.alert('Updates', 'Over-the-air updates only work in an installed build, not in Expo Go.');
      return;
    }
    const update = await Updates.checkForUpdateAsync();
    if (!update.isAvailable) {
      Alert.alert('Up to date', 'You have the latest version.');
      return;
    }
    await Updates.fetchUpdateAsync();
    confirm('Update ready', 'Restart ScanMark to use the new version.', 'Restart now', () => Updates.reloadAsync(), false);
  }, 'Update check failed');

  const logout = () => confirm(
    'Log out',
    pending ? `${pending} marks haven’t synced yet and will be lost. Log out anyway?` : 'You can log back in any time.',
    'Log out',
    () => signOut(),
  );

  return (
    <Screen title="Settings">
      {user && (
        <Card style={s.profile}>
          <Avatar name={user.name} size={48} />
          <View style={s.flex}>
            <Text style={T.section} numberOfLines={1}>{user.name}</Text>
            <Text style={T.meta} numberOfLines={1}>{user.email}</Text>
          </View>
        </Card>
      )}

      <SectionLabel>Classes</SectionLabel>
      <Card>
        <Row first icon="albums-outline" title="Manage classes" subtitle={cls ? `Current: ${cls.name}` : 'No class yet'} onPress={() => router.push('/classes')} />
        <Row icon="people-outline" title="Students" subtitle="Add, import, save faces" onPress={() => router.push('/students')} />
      </Card>

      <SectionLabel>Data</SectionLabel>
      <Card>
        <Row first icon="download-outline" title="Export and data" subtitle="Spreadsheet export, clear or reset" onPress={() => router.push('/export')} />
        <Row icon="document-outline" title="Student list template" subtitle="Excel file to fill in and import" onPress={() => template()} />
      </Card>

      <SectionLabel>App</SectionLabel>
      <Card>
        <Row
          first
          icon="cloud-download-outline"
          title={checking ? 'Checking…' : 'Check for updates'}
          onPress={() => checkUpdate()}
        />
        <Row
          icon={pending ? 'sync-outline' : 'checkmark-done-outline'}
          title={pending ? `${pending} marks waiting to sync` : 'Everything synced'}
          subtitle={API_BASE_URL.replace(/^https?:\/\//, '')}
        />
      </Card>

      <Button variant="danger" icon="log-out-outline" title="Log out" onPress={logout} />
      <Text style={[T.meta, s.version]}>ScanMark {Constants.expoConfig?.version ?? ''}</Text>
    </Screen>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  profile: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16 },
  version: { textAlign: 'center', color: C.muted },
});
