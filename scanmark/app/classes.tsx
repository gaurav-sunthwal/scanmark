import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Button, Card, confirm, EmptyState, Field, IconButton, Screen, Sheet, useAction } from '@/components/ui';
import { C, T, tabular } from '@/constants/theme';
import { createClass, deleteClass, refreshClasses, selectClass, useStore } from '@/utils/store';

export default function ClassesScreen() {
  const classes = useStore(s => s.classes);
  const selected = useStore(s => s.classId);
  const counts = useStore(s => s.students);
  const [adding, setAdding] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  useFocusEffect(useCallback(() => { refreshClasses().catch(() => {}); }, []));

  const [remove] = useAction(deleteClass, 'Could not delete the class');

  return (
    <Screen
      title="Classes"
      refreshing={refreshing}
      onRefresh={async () => { setRefreshing(true); await refreshClasses(true).catch(() => {}); setRefreshing(false); }}
      right={classes.length > 0 && <IconButton icon="add" label="New class" tone="accent" onPress={() => setAdding(true)} />}
    >
      {classes.length === 0 ? (
        <Card>
          <EmptyState
            icon="albums-outline"
            title="No classes yet"
            body="Create one for each group you take attendance for, like “CSE A, 3rd year”."
            action={<Button title="Create a class" icon="add" onPress={() => setAdding(true)} />}
          />
        </Card>
      ) : (
        <Card>
          {classes.map((c, i) => {
            const n = counts[c.id]?.length;
            const active = c.id === selected;
            return (
              <Pressable
                key={c.id}
                onPress={() => { selectClass(c.id); router.back(); }}
                style={({ pressed }) => [s.row, i > 0 && s.divider, pressed && { backgroundColor: C.raised }]}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
              >
                <View style={[s.dot, active && { backgroundColor: C.accent }]} />
                <View style={s.text}>
                  <Text style={T.body} numberOfLines={1}>{c.name}</Text>
                  <Text style={[T.meta, tabular]} numberOfLines={1}>
                    {[n !== undefined && `${n} students`, c.description].filter(Boolean).join(' · ') || 'Tap to open'}
                  </Text>
                </View>
                {active && <Text style={s.current}>Current</Text>}
                <IconButton
                  icon="trash-outline"
                  label={`Delete ${c.name}`}
                  onPress={() => confirm(
                    `Delete ${c.name}`,
                    'This deletes the class with all of its students and attendance. It can’t be undone.',
                    'Delete',
                    () => remove(c.id),
                  )}
                />
              </Pressable>
            );
          })}
        </Card>
      )}

      <NewClassSheet visible={adding} onClose={() => setAdding(false)} />
    </Screen>
  );
}

function NewClassSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [create, busy] = useAction(async () => {
    if (!name.trim()) throw new Error('Give the class a name');
    await createClass(name.trim(), description.trim() || undefined);
    setName('');
    setDescription('');
    onClose();
    router.back(); // the new class is selected; go straight to it
  }, 'Could not create the class');

  return (
    <Sheet visible={visible} onClose={onClose} title="New class">
      <Field label="Class name" value={name} onChangeText={setName} placeholder="CSE A, 3rd year" autoFocus returnKeyType="next" />
      <Field label="Description (optional)" value={description} onChangeText={setDescription} placeholder="Room 204, Monday and Thursday" onSubmitEditing={() => create()} />
      <Button title="Create class" onPress={() => create()} loading={busy} />
    </Sheet>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingLeft: 16, paddingRight: 12 },
  divider: { borderTopWidth: 1, borderTopColor: C.border },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: C.faint },
  text: { flex: 1, gap: 2 },
  current: { fontSize: 13, color: C.accent, fontWeight: '500' },
});
