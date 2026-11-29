import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { Class, Status, Student, User } from './types';

// One FastAPI backend serves everything. Override per machine with EXPO_PUBLIC_API_BASE_URL in scanmark/.env.
export const API_BASE_URL = process.env.EXPO_PUBLIC_API_BASE_URL || 'https://scanmark-api.onrender.com/api';

const TOKEN_KEY = 'scanmark_auth_token';
let token: string | null = null; // in-memory copy so every request doesn't hit the keychain

const secure = {
  get: (k: string) => (Platform.OS === 'web' ? Promise.resolve(localStorage.getItem(k)) : SecureStore.getItemAsync(k)),
  set: (k: string, v: string) => (Platform.OS === 'web' ? Promise.resolve(localStorage.setItem(k, v)) : SecureStore.setItemAsync(k, v)),
  del: (k: string) => (Platform.OS === 'web' ? Promise.resolve(localStorage.removeItem(k)) : SecureStore.deleteItemAsync(k)),
};

export async function loadToken() {
  token = await secure.get(TOKEN_KEY).catch(() => null);
  return token;
}
export async function saveToken(t: string) {
  token = t;
  await secure.set(TOKEN_KEY, t);
}
export async function clearToken() {
  token = null;
  await secure.del(TOKEN_KEY).catch(() => {});
}

/** Raised for HTTP errors; `status` lets callers tell "not found" from "offline". */
export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

let onUnauthorized: () => void = () => {};
export const setUnauthorizedHandler = (fn: () => void) => { onUnauthorized = fn; };

// The free Render server sleeps when idle and takes up to ~60s to wake, so plain requests wait 75s
// and face requests (wake-up + matching on a slow CPU) 120s instead of failing on the first call.
const TIMEOUT_MS = 75_000;
const FACE_TIMEOUT_MS = 120_000;

/** Fire-and-forget request so a sleeping server starts waking while the user is still on the first screen. */
export const wakeServer = () => { fetch(`${API_BASE_URL}/health`).catch(() => {}); };

async function request<T>(path: string, init: RequestInit = {}, timeoutMs = TIMEOUT_MS): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const isForm = init.body instanceof FormData;
  try {
    const res = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        ...(isForm ? {} : { 'Content-Type': 'application/json' }), // fetch sets the multipart boundary itself
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...init.headers,
      },
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 401 && token && !path.startsWith('/auth/')) onUnauthorized();
      throw new ApiError(body.detail || body.error || `Request failed (${res.status})`, res.status);
    }
    return body as T;
  } catch (e: any) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(e?.name === 'AbortError' ? 'The server took too long to answer' : 'Cannot reach the server', 0);
  } finally {
    clearTimeout(timer);
  }
}

const json = (method: string, body?: unknown): RequestInit => ({ method, body: body === undefined ? undefined : JSON.stringify(body) });

// --- wire formats -> app types ---
export const toStudent = (s: any): Student => ({
  id: String(s.id),
  name: s.name,
  rollNumber: s.roll_number,
  barcode: s.barcode,
  classId: String(s.class_id),
  imageUrl: s.photo_url || undefined,
  isFaceEnrolled: !!s.face_enrolled,
});

export interface ApiRecord { id: number; student_id: number; class_id: number; date: string; status: Status; created_at: string }

type Session = { token: string; user: User };

export const api = {
  register: (name: string, email: string, password: string) => request<Session>('/auth/register', json('POST', { name, email, password })),
  login: (email: string, password: string) => request<Session>('/auth/login', json('POST', { email, password })),

  classes: () => request<Class[]>('/classes'),
  createClass: (name: string, description?: string) => request<Class>('/classes', json('POST', { name, description })),
  deleteClass: (id: string) => request(`/classes/${id}`, { method: 'DELETE' }),

  students: async (classId: string) => (await request<any[]>(`/students?class_id=${classId}`)).map(toStudent),
  createStudent: async (classId: string, name: string, rollNumber: string, barcode: string) =>
    toStudent(await request('/students', json('POST', { class_id: Number(classId), name, roll_number: rollNumber, barcode }))),
  importStudents: async (classId: string, rows: { name: string; rollNumber: string; barcode: string }[]) =>
    (await request<{ students: any[] }>('/students/import', json('POST', {
      class_id: Number(classId),
      students: rows.map(r => ({ name: r.name, roll_number: r.rollNumber, barcode: r.barcode })),
    }), TIMEOUT_MS)).students.map(toStudent),

  attendance: (classId: string, date?: string) =>
    request<ApiRecord[]>(`/attendance?class_id=${classId}${date ? `&date=${date}` : ''}`),
  markBulk: (classId: string, date: string, studentIds: string[], status: Status) =>
    request('/attendance/bulk', json('POST', { class_id: Number(classId), date, status, student_ids: studentIds.map(Number) })),
  endSession: (classId: string) => request<{ markedAbsent: number }>('/attendance/end', json('POST', { class_id: Number(classId) })),
  clearAttendance: (classId: string, date?: string) => request(`/attendance?class_id=${classId}`, json('DELETE', { date })),
  resetAll: () => request('/user/reset', { method: 'DELETE' }),

  enrollFace: (studentId: string, base64: string) => {
    const form = new FormData();
    form.append('studentId', studentId);
    form.append('photo_base64', base64);
    return request<{ success: boolean }>('/enroll', { method: 'POST', body: form }, FACE_TIMEOUT_MS);
  },
  removeFace: (studentId: string) => request(`/enroll/${studentId}`, { method: 'DELETE' }),
  recognize: (base64: string, classId: string) =>
    request<{ studentId: string; name: string; confidence: number }>('/recognize', json('POST', { photo_base64: base64, class_id: Number(classId) }), FACE_TIMEOUT_MS),
  recognizeGroup: (base64: string, classId: string) =>
    request<{ recognized: { studentId: string; confidence: number }[]; unrecognized_count: number }>(
      '/recognize-group', json('POST', { photo_base64: base64, class_id: Number(classId) }), FACE_TIMEOUT_MS),
};
