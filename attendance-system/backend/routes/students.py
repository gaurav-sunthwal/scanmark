from typing import List, Optional

import psycopg
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

import storage
from db import one, query
from security import current_user

router = APIRouter()

COLUMNS = "id, class_id, name, roll_number, barcode, created_at, photo_key, face_embedding IS NOT NULL AS face_enrolled"


def present(row):
    """Public shape: never expose the embedding or raw R2 key, hand out a signed photo URL instead."""
    row = dict(row)
    row["photo_url"] = storage.url(row.pop("photo_key", None))
    return row


class StudentIn(BaseModel):
    name: Optional[str] = None
    roll_number: Optional[str] = None
    barcode: Optional[str] = None
    class_id: Optional[int] = None


class ImportIn(BaseModel):
    students: Optional[List[StudentIn]] = None
    class_id: Optional[int] = None


def owned_class(user, class_id: int):
    if not one("SELECT 1 FROM classes WHERE id = %s AND user_id = %s", (class_id, user["userId"])):
        raise HTTPException(404, "Class not found")


@router.get("/students")
def list_students(class_id: Optional[int] = None, user=Depends(current_user)):
    rows = query(f"SELECT {COLUMNS} FROM students WHERE user_id = %s AND (%s::int IS NULL OR class_id = %s) "
                 "ORDER BY roll_number", (user["userId"], class_id, class_id))
    return [present(r) for r in rows]


@router.post("/students", status_code=201)
def create_student(body: StudentIn, user=Depends(current_user)):
    if not (body.name and body.roll_number and body.barcode and body.class_id):
        raise HTTPException(400, "Name, roll_number, barcode, and class_id are required")
    owned_class(user, body.class_id)
    try:
        row = one(f"INSERT INTO students (user_id, class_id, name, roll_number, barcode) VALUES (%s, %s, %s, %s, %s) "
                  f"RETURNING {COLUMNS}", (user["userId"], body.class_id, body.name, body.roll_number, body.barcode))
    except psycopg.errors.UniqueViolation:
        raise HTTPException(409, "A student with this roll number or barcode already exists in this class.")
    return present(row)


@router.post("/students/import")
def import_students(body: ImportIn, user=Depends(current_user)):
    if body.students is None:
        raise HTTPException(400, "Invalid students list")
    if not body.class_id:
        raise HTTPException(400, "class_id is required")
    owned_class(user, body.class_id)
    # Last row wins per roll number; Postgres rejects one upsert touching the same row twice.
    rows = list({s.roll_number: s for s in body.students if s.name and s.roll_number and s.barcode}.values())
    if not rows:
        return {"message": "Successfully imported 0 students", "students": []}
    try:
        result = query(
            f"""INSERT INTO students (user_id, class_id, name, roll_number, barcode)
                SELECT %s, %s, n, r, b FROM unnest(%s::text[], %s::text[], %s::text[]) AS t(n, r, b)
                ON CONFLICT (class_id, roll_number) DO UPDATE SET name = EXCLUDED.name, barcode = EXCLUDED.barcode
                RETURNING {COLUMNS}""",
            (user["userId"], body.class_id, [s.name for s in rows], [s.roll_number for s in rows],
             [s.barcode for s in rows]))
    except psycopg.errors.UniqueViolation:
        raise HTTPException(409, "Two students in this class share the same barcode.")
    return {"message": f"Successfully imported {len(result)} students", "students": [present(r) for r in result]}


@router.get("/students/barcode/{barcode}")
def student_by_barcode(barcode: str, class_id: Optional[int] = None, user=Depends(current_user)):
    row = one("SELECT id, name, roll_number, barcode, class_id FROM students "
              "WHERE barcode = %s AND user_id = %s AND (%s::int IS NULL OR class_id = %s) LIMIT 1",
              (barcode.strip(), user["userId"], class_id, class_id))
    if not row:
        raise HTTPException(404, "Student not found in this class")
    return row


@router.delete("/students")
def clear_students(class_id: Optional[int] = None, user=Depends(current_user)):
    keys = [r["photo_key"] for r in query(
        "DELETE FROM students WHERE user_id = %s AND (%s::int IS NULL OR class_id = %s) RETURNING photo_key",
        (user["userId"], class_id, class_id))]
    storage.delete(keys)
    return {"message": "Students cleared"}


@router.delete("/user/reset")
def reset_user(user=Depends(current_user)):
    query("DELETE FROM attendance WHERE user_id = %s", (user["userId"],))
    keys = [r["photo_key"] for r in query("DELETE FROM students WHERE user_id = %s RETURNING photo_key",
                                          (user["userId"],))]
    storage.delete(keys)
    return {"success": True,
            "message": "All of your students and attendance records have been deleted from the database"}
