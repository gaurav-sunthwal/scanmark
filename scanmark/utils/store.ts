/**
 * The app's one source of truth. Persisted to the device, so every screen renders instantly
 * from the last known data and refreshes in the background.
 *
 * - Stats are derived from students + marks (never fetched separately), so they can't drift.
 * - Marking is optimistic: it updates the UI at once and goes into `queue`, which is flushed to
 *   the server in batches. Scanning keeps working offline and syncs when the network returns.
 * - Writes only replace a slice when its content changed, so background refreshes don't re-render.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { api, ApiError, ApiRecord, clearToken, saveToken } from './api';
import { Class, Mark, Status, Student, User } from './types';

type Marks = Record<string, Mark>; // studentId -> mark
interface Pending { classId: string; date: string; studentId: string; status: Status; at: number }

interface State {
  user: User | null;
  classes: Class[];
  classId: string | null; // selected class
  students: Record<string, Student[]>; // classId -> roster
  marks: Record<string, Marks>; // dayKey -> marks
  queue: Pending[]; // marks not yet confirmed by the server
  syncError: string | null;
}

const initial: State = { user: null, classes: [], classId: null, students: {}, marks: {}, queue: [], syncError: null };

export const useStore = create<State>()(
  persist(() => initial, {
    name: 'scanmark-store-v2',
    storage: createJSONStorage(() => AsyncStorage),
    partialize: ({ syncError, ...rest }) => rest,
    onRehydrateStorage: () => () => { AsyncStorage.removeItem('scanmark_app_cache_v1').catch(() => {}); },
  }),
);
const get = useStore.getState;
const set = useStore.setState;

/** UTC calendar day, matching the server's notion of "today". */
export const today = () => new Date().toISOString().slice(0, 10);
export const dayKey = (classId: string, date: string) => `${classId}|${date}`;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
function putIn<K extends 'students' | 'marks'>(field: K, key: string, value: State[K][string]) {
  if (same(get()[field][key], value)) return;
  set(s => ({ [field]: { ...s[field], [key]: value } }) as Partial<State>);
}

// ---------------------------------------------------------------- loading
const FRESH_MS = 30_000;
const fetchedAt = new Map<string, number>();
const inflight = new Map<string, Promise<void>>();

/** Runs `fn` at most once at a time per key, and skips it if it ran within FRESH_MS (unless forced). */
function load(key: string, force: boolean, fn: () => Promise<void>): Promise<void> {
  const running = inflight.get(key);
  if (running) return running;
  if (!force && Date.now() - (fetchedAt.get(key) ?? 0) < FRESH_MS) return Promise.resolve();
  const p = fn().then(() => { fetchedAt.set(key, Date.now()); }).finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

export const refreshClasses = (force = false) => load('classes', force, async () => {
  const classes = (await api.classes()).map(c => ({ id: String(c.id), name: c.name, description: c.description }));
  if (!same(get().classes, classes)) set({ classes });
  const { classId } = get();
  if (!classId || !classes.some(c => c.id === classId)) set({ classId: classes[0]?.id ?? null });
});

export const refreshStudents = (classId: string, force = false) => load(`students:${classId}`, force, async () => {
  putIn('students', classId, await api.students(classId));
});

/** Server marks for one day, with anything still waiting in the queue laid on top. */
function mergeDay(classId: string, date: string, records: ApiRecord[]): Marks {
  const marks: Marks = {};
  for (const r of records) marks[String(r.student_id)] = { status: r.status, at: Date.parse(r.created_at) };
  for (const q of get().queue) if (q.classId === classId && q.date === date) marks[q.studentId] = { status: q.status, at: q.at };
  return marks;
}

export const refreshDay = (classId: string, date = today(), force = false) => load(`day:${classId}|${date}`, force, async () => {
  putIn('marks', dayKey(classId, date), mergeDay(classId, date, await api.attendance(classId, date)));
});

export const refreshHistory = (classId: string, force = false) => load(`history:${classId}`, force, async () => {
  const byDate: Record<string, ApiRecord[]> = {};
  for (const r of await api.attendance(classId)) (byDate[r.date] ??= []).push(r);
  for (const q of get().queue) if (q.classId === classId) byDate[q.date] ??= [];
  const prefix = `${classId}|`;
  const next: Record<string, Marks> = Object.fromEntries(
    Object.entries(get().marks).filter(([k]) => !k.startsWith(prefix)), // drop this class's days, rebuild below
  );
  for (const [date, records] of Object.entries(byDate)) next[dayKey(classId, date)] = mergeDay(classId, date, records);
  if (!same(get().marks, next)) set({ marks: next });
});

// ---------------------------------------------------------------- marking + sync
let flushTimer: ReturnType<typeof setTimeout> | undefined;
let flushing: Promise<void> | null = null;

export function scheduleFlush(delayMs = 800) {
  clearTimeout(flushTimer);
  flushTimer = setTimeout(() => { flush().catch(() => {}); }, delayMs);
}

/** Optimistically mark students and queue the change for the server. */
export function mark(classId: string, date: string, studentIds: string[], status: Status) {
  if (!studentIds.length) return;
  const at = Date.now();
  const ids = new Set(studentIds);
  const key = dayKey(classId, date);
  set(s => ({
    marks: { ...s.marks, [key]: { ...s.marks[key], ...Object.fromEntries(studentIds.map(id => [id, { status, at }])) } },
    queue: [
      ...s.queue.filter(q => !(q.classId === classId && q.date === date && ids.has(q.studentId))),
      ...studentIds.map(studentId => ({ classId, date, studentId, status, at })),
    ],
  }));
  scheduleFlush();
}

/** Sends queued marks in batches (one request per class/day/status). Safe to call any time. */
export function flush(): Promise<void> {
  if (flushing) return flushing;
  flushing = (async () => {
    while (get().queue.length) {
      const { classId, date, status } = get().queue[0];
      const batch = get().queue.filter(q => q.classId === classId && q.date === date && q.status === status);
      try {
        await api.markBulk(classId, date, batch.map(b => b.studentId), status);
      } catch (e) {
        const code = e instanceof ApiError ? e.status : 0;
        // 4xx (except auth/rate limits) will never succeed, e.g. the student was deleted: drop it.
        if (!(code >= 400 && code < 500 && code !== 401 && code !== 408 && code !== 429)) {
          set({ syncError: e instanceof Error ? e.message : 'Sync failed' });
          scheduleFlush(15_000);
          return;
        }
      }
      set(s => ({ queue: s.queue.filter(q => !batch.includes(q)), syncError: null }));
    }
  })().finally(() => { flushing = null; });
  return flushing;
}

export async function endSession(classId: string) {
  await flush();
  const result = await api.endSession(classId);
  await refreshDay(classId, today(), true);
  return result;
}

/** Clears one day, or every day when `date` is omitted, for a class. */
export async function clearAttendance(classId: string, date?: string) {
  await flush(); // server must have everything before we delete, or queued marks would come back
  await api.clearAttendance(classId, date);
  const prefix = date ? dayKey(classId, date) : `${classId}|`;
  set(s => ({
    marks: Object.fromEntries(Object.entries(s.marks).filter(([k]) => (date ? k !== prefix : !k.startsWith(prefix)))),
    queue: s.queue.filter(q => !(q.classId === classId && (!date || q.date === date))),
  }));
}

// ---------------------------------------------------------------- classes + students
export async function createClass(name: string, description?: string) {
  const c = await api.createClass(name, description);
  const created = { id: String(c.id), name: c.name, description: c.description };
  set(s => ({ classes: [...s.classes, created].sort((a, b) => a.name.localeCompare(b.name)), classId: created.id }));
  return created;
}

export async function deleteClass(classId: string) {
  await api.deleteClass(classId);
  set(s => {
    const classes = s.classes.filter(c => c.id !== classId);
    const { [classId]: _, ...students } = s.students;
    return {
      classes,
      students,
      classId: s.classId === classId ? classes[0]?.id ?? null : s.classId,
      marks: Object.fromEntries(Object.entries(s.marks).filter(([k]) => !k.startsWith(`${classId}|`))),
      queue: s.queue.filter(q => q.classId !== classId),
    };
  });
}

export const selectClass = (classId: string) => set({ classId });

export async function addStudent(classId: string, name: string, rollNumber: string, barcode: string) {
  const student = await api.createStudent(classId, name, rollNumber, barcode);
  set(s => ({ students: { ...s.students, [classId]: [...(s.students[classId] ?? []), student] } }));
  return student;
}

export async function importStudents(classId: string, rows: { name: string; rollNumber: string; barcode: string }[]) {
  const imported = await api.importStudents(classId, rows);
  await refreshStudents(classId, true);
  return imported.length;
}

export async function enrollFace(student: Student, base64: string) {
  await api.enrollFace(student.id, base64);
  await refreshStudents(student.classId, true); // new photo URL + enrolled flag
}

export async function removeFace(student: Student) {
  await api.removeFace(student.id);
  await refreshStudents(student.classId, true);
}

// ---------------------------------------------------------------- account
export async function signIn(session: { token: string; user: User }) {
  await saveToken(session.token);
  if (get().user?.id !== session.user.id) set({ ...initial }); // never show another account's cached data
  set({ user: session.user });
}

export async function signOut() {
  clearTimeout(flushTimer);
  await clearToken();
  fetchedAt.clear();
  set({ ...initial });
}

/** Deletes every student and attendance record on the server (classes stay). */
export async function resetAllData() {
  await api.resetAll();
  fetchedAt.clear();
  set({ students: {}, marks: {}, queue: [] });
}

// ---------------------------------------------------------------- hooks
const NO_STUDENTS: Student[] = [];
const NO_MARKS: Marks = {};

export const useStudents = (classId?: string | null) => useStore(s => (classId && s.students[classId]) || NO_STUDENTS);
export const useMarks = (classId?: string | null, date = today()) =>
  useStore(s => (classId && s.marks[dayKey(classId, date)]) || NO_MARKS);
export const useSelectedClass = () => useStore(s => s.classes.find(c => c.id === s.classId) ?? null);
export const useClassById = (classId?: string | null) => useStore(s => s.classes.find(c => c.id === classId) ?? null);
export const usePendingCount = () => useStore(s => s.queue.length);

/** Present/absent/unmarked for a roster on one day; marks for students no longer in the roster are ignored. */
export function dayStats(students: Student[], marks: Marks) {
  let present = 0;
  let absent = 0;
  for (const s of students) {
    const m = marks[s.id];
    if (m?.status === 'present') present++;
    else if (m?.status === 'absent') absent++;
  }
  return { total: students.length, present, absent, unmarked: students.length - present - absent };
}

/** True once persisted data has been loaded from the device. */
export function useHydrated() {
  const [hydrated, setHydrated] = useState(useStore.persist.hasHydrated());
  useEffect(() => useStore.persist.onFinishHydration(() => setHydrated(true)), []);
  return hydrated;
}
