export type Status = 'present' | 'absent';

export interface User {
  id: number;
  name: string;
  email: string;
}

export interface Class {
  id: string;
  name: string;
  description?: string | null;
}

export interface Student {
  id: string;
  name: string;
  rollNumber: string;
  barcode: string;
  classId: string;
  imageUrl?: string;
  isFaceEnrolled?: boolean;
}

/** One student's mark on one day. `at` is when it was marked (ms). */
export interface Mark {
  status: Status;
  at: number;
}
