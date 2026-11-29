import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, FadeOut } from 'react-native-reanimated';

import { Avatar, Tick } from '@/components/ui';
import { C, mono, T, tabular } from '@/constants/theme';
import { Student } from '@/utils/types';

/** Scan confirmation drawn as the student's ID card, stamped with the register tick. */
export default function IdCard({ student, label = 'Present', muted }: { student: Student; label?: string; muted?: boolean }) {
  return (
    <Animated.View entering={FadeInDown.duration(200)} exiting={FadeOut.duration(150)} style={s.card}>
      <View style={s.slot} />
      <View style={s.body}>
        <Avatar name={student.name} uri={student.imageUrl} size={56} />
        <View style={s.text}>
          <Text style={T.heading} numberOfLines={1}>{student.name}</Text>
          <Text style={[T.secondary, tabular]}>Roll {student.rollNumber}</Text>
          <Text style={s.barcode} numberOfLines={1}>{student.barcode}</Text>
        </View>
        <View style={[s.stamp, muted && { borderColor: C.muted }]}>
          <Tick status="present" size={16} />
          <Text style={[s.stampText, muted && { color: C.text2 }]}>{label}</Text>
        </View>
      </View>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: C.card, borderRadius: 16, paddingTop: 10, paddingBottom: 16, paddingHorizontal: 16 },
  slot: { alignSelf: 'center', width: 40, height: 6, borderRadius: 3, backgroundColor: C.raised, borderWidth: 1, borderColor: C.border, marginBottom: 12 },
  body: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  text: { flex: 1 },
  barcode: { color: C.muted, fontSize: 12, marginTop: 4, letterSpacing: 1, fontFamily: mono },
  stamp: {
    flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1.5, borderColor: C.present, borderRadius: 6,
    paddingHorizontal: 8, paddingVertical: 4, transform: [{ rotate: '-6deg' }],
  },
  stampText: { color: C.present, fontSize: 13, fontWeight: '600' },
});
