/** Shared building blocks so every screen has the same spacing, type and controls. */
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { ComponentProps, ReactNode, useCallback, useLayoutEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  useWindowDimensions,
  View,
  ViewStyle,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { C, COLUMN, COLUMN_WIDE, mono, T, tabular, WIDE } from '@/constants/theme';
import { Status } from '@/utils/types';

export type IconName = ComponentProps<typeof Ionicons>['name'];

/** True on desktop-sized web windows (and tablets in landscape). */
export const useWide = () => useWindowDimensions().width >= WIDE;

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');

/** Wraps an async action: tracks `busy`, ignores double taps, shows errors in an alert. */
export function useAction<A extends unknown[], R>(fn: (...args: A) => Promise<R>, errorTitle = 'That didn’t work') {
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const fnRef = useRef(fn);
  useLayoutEffect(() => { fnRef.current = fn; });
  const run = useCallback(async (...args: A): Promise<R | undefined> => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      return await fnRef.current(...args);
    } catch (e) {
      Alert.alert(errorTitle, errorMessage(e));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, [errorTitle]);
  return [run, busy] as const;
}

export function confirm(title: string, message: string, action: string, onConfirm: () => void, destructive = true) {
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: action, style: destructive ? 'destructive' : 'default', onPress: onConfirm },
  ]);
}

// ---------------------------------------------------------------- layout
interface ScreenProps {
  title?: string;
  subtitle?: string;
  back?: boolean;
  right?: ReactNode;
  children: ReactNode;
  scroll?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  footer?: ReactNode;
  /** Wider centered column on desktop (home dashboard). */
  wide?: boolean;
}

/** Page shell: safe area, a 56px header with back button and title, scrollable body, optional pinned footer. */
export function Screen({ title, subtitle, back = true, right, children, scroll = true, refreshing, onRefresh, footer, wide }: ScreenProps) {
  // Phones: full width. Desktop: everything (header, body, footer) sits in one centered column.
  const column = { width: '100%' as const, maxWidth: wide ? COLUMN_WIDE : COLUMN, alignSelf: 'center' as const };
  return (
    <SafeAreaView style={s.screen} edges={['top', 'left', 'right']}>
      {(title || back || right) && (
        <View style={[s.header, column]}>
          {back && <IconButton icon="arrow-back" label="Back" onPress={() => router.back()} />}
          <View style={s.headerText}>
            {!!title && <Text style={T.heading} numberOfLines={1}>{title}</Text>}
            {!!subtitle && <Text style={T.meta} numberOfLines={1}>{subtitle}</Text>}
          </View>
          <View style={s.headerRight}>{right}</View>
        </View>
      )}
      {scroll ? (
        <ScrollView
          contentContainerStyle={[s.body, column]}
          keyboardShouldPersistTaps="handled"
          refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} /> : undefined}
        >
          {children}
        </ScrollView>
      ) : (
        <View style={[s.fill, column]}>{children}</View>
      )}
      {footer && <SafeAreaView edges={['bottom']} style={[s.footer, column]}>{footer}</SafeAreaView>}
    </SafeAreaView>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.card, style]}>{children}</View>;
}

export function SectionLabel({ children, right }: { children: string; right?: ReactNode }) {
  return (
    <View style={s.sectionLabel}>
      <Text style={T.section}>{children}</Text>
      {right}
    </View>
  );
}

// ---------------------------------------------------------------- controls
interface ButtonProps {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function Button({ title, onPress, variant = 'primary', icon, loading, disabled, style }: ButtonProps) {
  const v = BUTTON[variant];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [s.button, v.box, (disabled || loading) && s.disabled, pressed && s.pressed, style]}
    >
      {loading ? <ActivityIndicator color={v.fg} /> : (
        <>
          {icon && <Ionicons name={icon} size={18} color={v.fg} />}
          <Text style={[s.buttonText, { color: v.fg }]}>{title}</Text>
        </>
      )}
    </Pressable>
  );
}

const BUTTON = {
  primary: { box: { backgroundColor: C.accent }, fg: C.onAccent },
  secondary: { box: { backgroundColor: C.card, borderWidth: 1, borderColor: C.border }, fg: C.text },
  danger: { box: { backgroundColor: C.card, borderWidth: 1, borderColor: C.border }, fg: C.absent },
  ghost: { box: { backgroundColor: 'transparent' }, fg: C.accent },
};

export function IconButton({ icon, label, onPress, tone = 'default', disabled }: {
  icon: IconName; label: string; onPress: () => void; tone?: 'default' | 'accent' | 'dark'; disabled?: boolean;
}) {
  const box = tone === 'accent' ? s.iconAccent : tone === 'dark' ? s.iconDark : s.iconDefault;
  const fg = tone === 'accent' ? C.onAccent : tone === 'dark' ? '#fff' : C.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [s.iconButton, box, pressed && s.pressed, disabled && s.disabled]}
    >
      <Ionicons name={icon} size={20} color={fg} />
    </Pressable>
  );
}

/** A tappable list row; put several inside a Card, they get hairline dividers. */
export function Row({ icon, title, subtitle, right, onPress, danger, first }: {
  icon?: IconName; title: string; subtitle?: string; right?: ReactNode; onPress?: () => void; danger?: boolean; first?: boolean;
}) {
  return (
    <Pressable
      disabled={!onPress}
      onPress={onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      style={({ pressed }) => [s.row, !first && s.rowDivider, pressed && { backgroundColor: C.raised }]}
    >
      {icon && (
        <View style={[s.rowIcon, danger && { backgroundColor: C.absentSoft }]}>
          <Ionicons name={icon} size={18} color={danger ? C.absent : C.text2} />
        </View>
      )}
      <View style={s.rowText}>
        <Text style={[T.body, danger && { color: C.absent }]} numberOfLines={1}>{title}</Text>
        {!!subtitle && <Text style={T.meta} numberOfLines={2}>{subtitle}</Text>}
      </View>
      {right ?? (onPress && <Ionicons name="chevron-forward" size={18} color={C.muted} />)}
    </Pressable>
  );
}

export function Field({ label, ...props }: TextInputProps & { label: string; ref?: ComponentProps<typeof TextInput>['ref'] }) {
  return (
    <View style={s.field}>
      <Text style={s.fieldLabel}>{label}</Text>
      <TextInput placeholderTextColor={C.muted} style={s.input} {...props} />
    </View>
  );
}

/** Bottom sheet that stays above the keyboard. */
export function Sheet({ visible, onClose, title, children }: { visible: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const wide = useWide(); // desktop: a centered dialog instead of a bottom sheet
  return (
    <Modal visible={visible} transparent animationType={wide ? 'fade' : 'slide'} onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView style={[s.sheetWrap, wide && s.dialogWrap]} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
        <View style={[s.sheet, wide ? s.dialog : { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
          {!wide && <View style={s.sheetHandle} />}
          <View style={s.sheetHeader}>
            <Text style={T.heading}>{title}</Text>
            <IconButton icon="close" label="Close" onPress={onClose} />
          </View>
          {children}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function EmptyState({ icon, title, body, action }: { icon: IconName; title: string; body?: string; action?: ReactNode }) {
  return (
    <View style={s.empty}>
      <View style={s.emptyIcon}><Ionicons name={icon} size={28} color={C.muted} /></View>
      <Text style={[T.section, s.center]}>{title}</Text>
      {!!body && <Text style={[T.secondary, s.center, s.emptyBody]}>{body}</Text>}
      {action && <View style={s.emptyAction}>{action}</View>}
    </View>
  );
}

export function Loading({ label }: { label?: string }) {
  return (
    <View style={s.empty}>
      <ActivityIndicator color={C.muted} />
      {!!label && <Text style={[T.meta, s.emptyBody]}>{label}</Text>}
    </View>
  );
}

// ---------------------------------------------------------------- register vocabulary
export function Avatar({ name, uri, size = 40 }: { name: string; uri?: string; size?: number }) {
  const initials = name.split(/\s+/).filter(Boolean).map(w => w[0]).slice(0, 2).join('').toUpperCase();
  const box = { width: size, height: size, borderRadius: size / 4 };
  return uri ? (
    <Image source={{ uri }} style={[box, s.avatar]} contentFit="cover" transition={150} cachePolicy="memory-disk" />
  ) : (
    <View style={[box, s.avatar]}><Text style={[s.initials, { fontSize: size * 0.36 }]}>{initials}</Text></View>
  );
}

/** The register tick: the app's one signature mark for present/absent. */
export function Tick({ status, size = 18 }: { status?: Status; size?: number }) {
  if (!status) return <View style={[s.tickEmpty, { width: size, height: size, borderRadius: size / 4 }]} />;
  return (
    <Ionicons
      name={status === 'present' ? 'checkmark' : 'close'}
      size={size}
      color={status === 'present' ? C.present : C.absent}
      accessibilityLabel={status === 'present' ? 'Present' : 'Absent'}
    />
  );
}

export function RollNo({ children }: { children: string }) {
  return <Text style={s.roll} numberOfLines={1}>{children}</Text>;
}

/** Inline "● Present 12  ● Absent 3" legend used wherever day totals appear. */
export function Legend({ items, inverted }: { items: [string, number, string][]; inverted?: boolean }) {
  return (
    <View style={s.legend}>
      {items.map(([label, n, color]) => (
        <View key={label} style={s.legendItem}>
          <View style={[s.legendDot, { backgroundColor: color }]} />
          <Text style={[s.legendLabel, inverted && { color: 'rgba(255,255,255,0.7)' }]}>{label}</Text>
          <Text style={[s.legendValue, inverted && { color: '#fff' }]}>{n}</Text>
        </View>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  fill: { flex: 1 },
  header: { height: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, gap: 12 },
  headerText: { flex: 1 },
  headerRight: { flexDirection: 'row', gap: 8 },
  body: { padding: 20, paddingTop: 8, paddingBottom: 40, gap: 16 },
  footer: { paddingHorizontal: 20, paddingTop: 12, backgroundColor: C.bg, borderTopWidth: 1, borderTopColor: C.border },
  card: { backgroundColor: C.card, borderRadius: 16, borderWidth: 1, borderColor: C.border, overflow: 'hidden' },
  sectionLabel: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 },

  button: { height: 48, borderRadius: 12, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  buttonText: { fontSize: 16, fontWeight: '500' },
  pressed: { opacity: 0.85, transform: [{ scale: 0.98 }] },
  disabled: { opacity: 0.5 },

  iconButton: { width: 40, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  iconDefault: { backgroundColor: C.card, borderWidth: 1, borderColor: C.border },
  iconAccent: { backgroundColor: C.accent },
  iconDark: { backgroundColor: 'rgba(255,255,255,0.14)' },

  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 8 },
  rowDivider: { borderTopWidth: 1, borderTopColor: C.border },
  rowIcon: { width: 32, height: 32, borderRadius: 8, backgroundColor: C.raised, alignItems: 'center', justifyContent: 'center' },
  rowText: { flex: 1, gap: 2 },

  field: { gap: 6 },
  fieldLabel: { fontSize: 13, color: C.text2, fontWeight: '500' },
  input: { height: 48, borderRadius: 10, borderWidth: 1, borderColor: C.border, backgroundColor: C.card, paddingHorizontal: 14, fontSize: 16, color: C.text },

  sheetWrap: { flex: 1, justifyContent: 'flex-end', backgroundColor: C.scrim },
  sheet: { backgroundColor: C.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 20, gap: 16 },
  dialogWrap: { justifyContent: 'center', alignItems: 'center', padding: 24 },
  dialog: { width: '100%', maxWidth: 480, borderRadius: 20, paddingTop: 12, paddingBottom: 24 },
  sheetHandle: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: C.faint, marginTop: 8 },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },

  empty: { alignItems: 'center', paddingVertical: 48, paddingHorizontal: 24 },
  emptyIcon: { width: 56, height: 56, borderRadius: 16, backgroundColor: C.raised, alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
  emptyBody: { marginTop: 4, maxWidth: 300 },
  emptyAction: { marginTop: 20, alignSelf: 'stretch' },
  center: { textAlign: 'center' },

  avatar: { backgroundColor: C.raised, alignItems: 'center', justifyContent: 'center' },
  initials: { color: C.text2, fontWeight: '500' },
  tickEmpty: { borderWidth: 1, borderColor: C.faint },
  roll: { width: 44, fontSize: 13, color: C.muted, fontFamily: mono, ...tabular },

  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 20, rowGap: 8 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendLabel: { fontSize: 13, color: C.text2 },
  legendValue: { fontSize: 13, fontWeight: '500', color: C.text, ...tabular },
});
