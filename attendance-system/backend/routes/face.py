import base64
import binascii
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel
from starlette.datastructures import UploadFile as StarletteUpload

import face_engine
import storage
from db import one, query
from security import current_user

router = APIRouter()
MAX_PHOTO_BYTES = 10 * 1024 * 1024


def decode_b64(data: str) -> bytes:
    try:
        return base64.b64decode(data.split(",", 1)[-1], validate=False)
    except (binascii.Error, ValueError):
        raise HTTPException(400, "Invalid image data")


def embed(photo: bytes):
    if not photo:
        raise HTTPException(400, "No photo provided")
    if len(photo) > MAX_PHOTO_BYTES:
        raise HTTPException(413, "Photo too large")
    try:
        return face_engine.embed_faces(photo)
    except ValueError as e:
        raise HTTPException(400, str(e))


def candidates(user, class_id):
    return [(r["id"], r["face_embedding"]) for r in query(
        "SELECT id, face_embedding FROM students WHERE user_id = %s AND face_embedding IS NOT NULL "
        "AND (%s::int IS NULL OR class_id = %s)", (user["userId"], class_id, class_id))]


def describe(student_ids_scores):
    if not student_ids_scores:
        return []
    by_id = {r["id"]: r for r in query("SELECT id, name, roll_number, barcode FROM students WHERE id = ANY(%s)",
                                        ([sid for sid, _ in student_ids_scores],))}
    return [{"success": True, "studentId": str(sid), "name": by_id[sid]["name"], "prn": by_id[sid]["roll_number"],
             "barcode": by_id[sid]["barcode"], "confidence": round(score, 3)} for sid, score in student_ids_scores]


@router.post("/enroll")
async def enroll(request: Request, user=Depends(current_user)):
    # Parse the form ourselves: Starlette caps non-file fields at 1MB and the app sends the photo as base64 text.
    form = await request.form(max_part_size=MAX_PHOTO_BYTES * 4 // 3 + 1024)
    photo = form.get("photo")
    data = await photo.read(MAX_PHOTO_BYTES + 1) if isinstance(photo, StarletteUpload) else \
        decode_b64(str(form.get("photo_base64") or ""))
    try:
        student_id = int(form.get("studentId") or 0)
    except ValueError:
        student_id = 0
    # name / prn / class_name are still sent by the app but the student row is the source of truth now.
    return await run_in_threadpool(_enroll, user, student_id, data)


def _enroll(user, studentId: int, data: bytes):
    if not studentId:
        raise HTTPException(400, "Missing required fields")
    if not one("SELECT 1 FROM students WHERE id = %s AND user_id = %s", (studentId, user["userId"])):
        raise HTTPException(404, "Student not found")
    faces = embed(data)
    if not faces:
        raise HTTPException(400, "No face detected in photo. Please ensure your face is clearly visible.")

    key = storage.put(f"faces/{user['userId']}/{studentId}.jpg", data)
    query("UPDATE students SET face_embedding = %s, photo_key = COALESCE(%s, photo_key) WHERE id = %s",
          (faces[0].tolist(), key, studentId))
    return {"success": True, "studentId": str(studentId)}


@router.delete("/enroll/{student_id}")
def unenroll(student_id: int, user=Depends(current_user)):
    row = one("""UPDATE students s SET face_embedding = NULL, photo_key = NULL FROM students old
                 WHERE old.id = s.id AND s.id = %s AND s.user_id = %s RETURNING old.photo_key""",
              (student_id, user["userId"]))
    if not row:
        raise HTTPException(404, "Student not found")
    storage.delete([row["photo_key"]])
    return {"success": True}


class RecognizeIn(BaseModel):
    photo_base64: str
    class_id: Optional[int] = None  # restricts matching to this class's roster
    class_name: Optional[str] = None
    date: Optional[str] = None


@router.post("/recognize")
def recognize(body: RecognizeIn, user=Depends(current_user)):
    faces = embed(decode_b64(body.photo_base64))
    if not faces:
        raise HTTPException(404, "Student not recognized")
    hit = face_engine.best_single(faces[0], candidates(user, body.class_id))
    if not hit:
        raise HTTPException(404, "Student not recognized")
    return describe([hit])[0]


@router.post("/recognize-group")
def recognize_group(body: RecognizeIn, user=Depends(current_user)):
    faces = embed(decode_b64(body.photo_base64))
    found, unmatched = face_engine.match(faces, candidates(user, body.class_id))
    return {"success": True, "recognized": describe(found), "unrecognized_count": unmatched}
