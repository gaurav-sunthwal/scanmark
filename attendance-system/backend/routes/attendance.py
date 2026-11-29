from datetime import date as Date, datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from db import one, query
from security import current_user

router = APIRouter()


def mark(user, class_id: int, student_ids: List[int], day, status: str):
    """One-statement upsert. Only the caller's own students in the caller's own class are written."""
    return query(
        """WITH up AS (
             INSERT INTO attendance (user_id, class_id, student_id, date, status)
             SELECT %(u)s, %(c)s, s.id, %(d)s, %(st)s FROM students s
             WHERE s.id = ANY(%(ids)s) AND s.user_id = %(u)s
               AND EXISTS (SELECT 1 FROM classes WHERE id = %(c)s AND user_id = %(u)s)
             ON CONFLICT (student_id, class_id, date)
             DO UPDATE SET status = EXCLUDED.status, created_at = CURRENT_TIMESTAMP
             RETURNING id, student_id, class_id, date, status, created_at, (xmax = 0) AS inserted)
           SELECT up.*, s.name, s.roll_number, s.barcode FROM up JOIN students s ON s.id = up.student_id""",
        {"u": user["userId"], "c": class_id, "ids": list(student_ids), "d": day, "st": status})


def class_stats(user, class_id: int, day):
    return one(
        """SELECT count(*) AS "totalStudents",
                  count(*) FILTER (WHERE a.status = 'present') AS present,
                  count(*) FILTER (WHERE a.status = 'absent') AS absent
           FROM students s
           LEFT JOIN attendance a ON a.student_id = s.id AND a.class_id = %(c)s AND a.date = %(d)s
           WHERE s.class_id = %(c)s AND s.user_id = %(u)s""",
        {"u": user["userId"], "c": class_id, "d": day})


def today():
    return datetime.now(timezone.utc).date()  # UTC, matching the app's toISOString() dates


class MarkIn(BaseModel):
    student_id: Optional[int] = None
    class_id: Optional[int] = None
    date: Optional[Date] = None
    status: Optional[str] = None


class BulkIn(BaseModel):
    student_ids: Optional[List[int]] = None
    class_id: Optional[int] = None
    date: Optional[Date] = None
    status: str = "present"


class ScanIn(BaseModel):
    barcode: Optional[str] = None
    class_id: Optional[int] = None
    date: Optional[Date] = None
    status: str = "present"


class EndIn(BaseModel):
    class_id: Optional[int] = None


def check_status(status):
    if status not in ("present", "absent"):
        raise HTTPException(400, "status must be 'present' or 'absent'")


def public(r):
    return {k: r[k] for k in ("id", "student_id", "class_id", "date", "status", "created_at", "name", "roll_number")}


@router.get("/attendance")
def list_attendance(class_id: Optional[int] = None, date: Optional[Date] = None, limit: Optional[int] = None,
                    offset: Optional[int] = None, user=Depends(current_user)):
    return query(
        """SELECT a.id, a.student_id, a.class_id, a.date, a.status, a.created_at, s.name, s.roll_number
           FROM attendance a JOIN students s ON s.id = a.student_id
           WHERE a.user_id = %(u)s AND (%(c)s::int IS NULL OR a.class_id = %(c)s)
             AND (%(d)s::date IS NULL OR a.date = %(d)s)
           ORDER BY a.created_at DESC LIMIT %(l)s OFFSET %(o)s""",
        {"u": user["userId"], "c": class_id, "d": date, "l": limit, "o": offset or 0})


@router.post("/attendance", status_code=201)
def mark_one(body: MarkIn, user=Depends(current_user)):
    if not (body.student_id and body.date and body.status and body.class_id):
        raise HTTPException(400, "student_id, date, status, and class_id are required")
    check_status(body.status)
    rows = mark(user, body.class_id, [body.student_id], body.date, body.status)
    if not rows:
        raise HTTPException(404, "Student or class not found")
    return public(rows[0])


@router.post("/attendance/bulk")
def mark_bulk(body: BulkIn, user=Depends(current_user)):
    if not (body.student_ids and body.class_id and body.date):
        raise HTTPException(400, "student_ids (array), class_id, and date are required")
    check_status(body.status)
    rows = mark(user, body.class_id, body.student_ids, body.date, body.status)
    inserted = sum(1 for r in rows if r["inserted"])
    return {"success": True, "count": len(rows), "inserted": inserted, "updated": len(rows) - inserted}


@router.post("/attendance/scan")
def scan(body: ScanIn, user=Depends(current_user)):
    if not (body.barcode and body.class_id and body.date):
        raise HTTPException(400, "barcode, class_id, and date are required")
    check_status(body.status)
    student = one("SELECT id FROM students WHERE barcode = %s AND class_id = %s AND user_id = %s",
                  (body.barcode.strip(), body.class_id, user["userId"]))
    if not student:
        raise HTTPException(404, "Student not found with this barcode")
    r = mark(user, body.class_id, [student["id"]], body.date, body.status)[0]
    return {
        "student": {"id": r["student_id"], "name": r["name"], "roll_number": r["roll_number"], "barcode": r["barcode"]},
        "record": {"id": r["id"], "status": r["status"], "date": r["date"]},
        "stats": class_stats(user, body.class_id, body.date),
    }


@router.post("/attendance/end")
def end_session(body: EndIn, user=Depends(current_user)):
    if not body.class_id:
        raise HTTPException(400, "class_id is required")
    params = {"u": user["userId"], "c": body.class_id, "d": today()}
    already = one("SELECT count(*) AS n FROM attendance WHERE user_id = %(u)s AND class_id = %(c)s AND date = %(d)s",
                  params)["n"]
    absent = query("""INSERT INTO attendance (user_id, class_id, student_id, date, status)
                      SELECT %(u)s, %(c)s, id, %(d)s, 'absent' FROM students WHERE user_id = %(u)s AND class_id = %(c)s
                      ON CONFLICT (student_id, class_id, date) DO NOTHING RETURNING id""", params)
    return {"markedAbsent": len(absent), "alreadyMarked": already}


@router.delete("/attendance")
async def clear_attendance(request: Request, class_id: Optional[int] = None, user=Depends(current_user)):
    try:
        day = (await request.json()).get("date")
    except Exception:
        day = None  # no / non-JSON body
    query("DELETE FROM attendance WHERE user_id = %s AND (%s::int IS NULL OR class_id = %s) "
          "AND (%s::date IS NULL OR date = %s::date)", (user["userId"], class_id, class_id, day, day))
    return {"message": "Attendance records cleared"}


@router.get("/stats")
def stats(class_id: Optional[int] = None, user=Depends(current_user)):
    day = today()
    p = {"u": user["userId"], "c": class_id, "d": day}
    r = one("""SELECT
                 (SELECT count(*) FROM students WHERE user_id = %(u)s AND (%(c)s::int IS NULL OR class_id = %(c)s)) AS total,
                 count(*) FILTER (WHERE status = 'present') AS present,
                 count(*) FILTER (WHERE status = 'absent') AS absent
               FROM attendance WHERE user_id = %(u)s AND date = %(d)s AND (%(c)s::int IS NULL OR class_id = %(c)s)""", p)
    return {"totalStudents": r["total"], "present": r["present"], "absent": r["absent"],
            "unmarked": max(0, r["total"] - r["present"] - r["absent"]), "date": day}
