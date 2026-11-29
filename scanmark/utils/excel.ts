import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import * as XLSX from 'xlsx';

import { Mark, Student } from './types';

export interface ImportRow { name: string; rollNumber: string; barcode: string }

const pick = (row: Record<string, unknown>, names: string[]) => {
  // Column names vary between sheets: match case- and space-insensitively.
  const norm = (k: string) => k.toLowerCase().replace(/[\s_]/g, '');
  const wanted = names.map(norm);
  const key = Object.keys(row).find(k => wanted.includes(norm(k)));
  return key ? String(row[key] ?? '').trim() : '';
};

/** Reads the first sheet of an .xlsx/.xls/.csv file (base64 on phones, bytes on web) into student rows. */
export function parseStudentSheet(data: string | ArrayBuffer): ImportRow[] {
  const book = typeof data === 'string' ? XLSX.read(data, { type: 'base64' }) : XLSX.read(data, { type: 'array' });
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(book.Sheets[book.SheetNames[0]]);
  return rows
    .map((row, i) => {
      const rollNumber = pick(row, ['Roll Number', 'Roll No', 'Roll', 'RollNumber', 'ID']) || String(i + 1);
      return {
        name: pick(row, ['Student Name', 'Name', 'Full Name']),
        rollNumber,
        barcode: pick(row, ['Barcode', 'Barcode Value', 'PRN', 'QR', 'UID', 'Student ID']) || rollNumber,
      };
    })
    .filter(r => r.name);
}

/** Phones: writes to cache and returns its uri for shareFile(). Web: downloads straight away and returns ''. */
function writeWorkbook(sheet: XLSX.WorkSheet, sheetName: string, fileName: string) {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, sheetName);
  if (Platform.OS === 'web') {
    XLSX.writeFile(book, fileName);
    return '';
  }
  const file = new File(Paths.cache, fileName);
  file.create({ overwrite: true });
  file.write(XLSX.write(book, { type: 'base64', bookType: 'xlsx' }), { encoding: 'base64' });
  return file.uri;
}

/** One row per student, one column per day: "P 09:14" or "A". */
export function buildAttendanceSheet(className: string, students: Student[], days: Record<string, Record<string, Mark>>) {
  const dates = Object.keys(days).sort();
  const rows = students.map(s => {
    const row: Record<string, string> = { 'Student Name': s.name, 'Roll Number': s.rollNumber, Barcode: s.barcode };
    for (const d of dates) {
      const m = days[d][s.id];
      row[d] = !m ? '' : m.status === 'absent' ? 'A'
        : `P ${new Date(m.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    }
    return row;
  });
  const safe = className.replace(/[^\w-]+/g, '_').slice(0, 40) || 'Class';
  return writeWorkbook(XLSX.utils.json_to_sheet(rows), 'Attendance', `Attendance_${safe}_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function buildTemplateSheet() {
  return writeWorkbook(XLSX.utils.json_to_sheet([
    { 'Student Name': 'Aarav Sharma', 'Roll Number': '1', Barcode: '1032230001' },
    { 'Student Name': 'Diya Patel', 'Roll Number': '2', Barcode: '1032230002' },
  ]), 'Students', 'ScanMark_student_template.xlsx');
}

export async function shareFile(uri: string) {
  if (!uri) return; // web: already downloaded by writeWorkbook
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device');
  await Sharing.shareAsync(uri, {
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    dialogTitle: 'Share spreadsheet',
  });
}
