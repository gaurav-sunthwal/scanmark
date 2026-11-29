import { Ionicons } from '@expo/vector-icons';
import { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { C, T } from '@/constants/theme';

/** Shared frame for login/register: wordmark, a plain headline, the form, a footer link. */
export default function AuthLayout({ title, subtitle, children, footer }: {
  title: string; subtitle: string; children: ReactNode; footer: ReactNode;
}) {
  return (
    <SafeAreaView style={s.root}>
      <KeyboardAvoidingView style={s.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
          <View style={s.brand}>
            <View style={s.mark}><Ionicons name="checkmark" size={18} color={C.onAccent} /></View>
            <Text style={s.wordmark}>ScanMark</Text>
          </View>
          <View style={s.headline}>
            <Text style={s.title}>{title}</Text>
            <Text style={T.secondary}>{subtitle}</Text>
          </View>
          <View style={s.form}>{children}</View>
          <View style={s.footer}>{footer}</View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  content: { flexGrow: 1, padding: 24, paddingTop: 48, gap: 32, width: '100%', maxWidth: 440, alignSelf: 'center' },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  mark: { width: 32, height: 32, borderRadius: 8, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' },
  wordmark: { fontSize: 18, fontWeight: '600', color: C.text },
  headline: { gap: 8 },
  title: { fontSize: 28, fontWeight: '500', color: C.text, lineHeight: 34 },
  form: { gap: 16 },
  footer: { flex: 1, justifyContent: 'flex-end', alignItems: 'center' },
});
