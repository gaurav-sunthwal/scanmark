import { Platform } from 'react-native';

/**
 * ScanMark palette: graphite neutrals (a paper register), one ink-blue accent,
 * green/red only for present/absent. Use these instead of raw hex values.
 */
export const C = {
  bg: '#fafafa',
  card: '#ffffff',
  raised: '#f4f4f5',
  border: '#e8e8e8', // hairline, ~8% of text on white
  faint: '#d4d4d4', // empty register cells, disabled
  text: '#171717',
  text2: '#525252',
  muted: '#737373',
  accent: '#2563eb', // 5.2:1 on white
  accentSoft: '#eef3fe',
  onAccent: '#ffffff',
  present: '#16a34a',
  presentSoft: '#eefaf2',
  absent: '#dc2626',
  absentSoft: '#fdf1f1',
  warn: '#b45309',
  warnSoft: '#fdf6ec',
  camera: '#0f0f10', // camera screens stay dark
  scrim: 'rgba(15,15,16,0.45)',
};

/** Desktop web: past this width screens use a centered column instead of stretching edge to edge. */
export const WIDE = 900;
export const COLUMN = 760; // regular screens
export const COLUMN_WIDE = 1120; // home dashboard (two columns)

/** Roll numbers, counts and dates line up in columns. */
export const tabular = { fontVariant: ['tabular-nums' as const] };
export const mono = Platform.select({ ios: 'Menlo', default: 'monospace' });

/** Type scale: a few sizes, weights 400/500/600 only. */
export const T = {
  title: { fontSize: 24, fontWeight: '500' as const, color: C.text },
  heading: { fontSize: 18, fontWeight: '500' as const, color: C.text },
  section: { fontSize: 16, fontWeight: '500' as const, color: C.text },
  body: { fontSize: 16, color: C.text },
  secondary: { fontSize: 14, color: C.text2 },
  meta: { fontSize: 13, color: C.muted },
};
