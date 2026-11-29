from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

import storage
from db import one, query
from security import current_user

router = APIRouter()


class ClassIn(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None


@router.get("/classes")
def list_classes(user=Depends(current_user)):
    return query("SELECT id, name, description, created_at FROM classes WHERE user_id = %s ORDER BY name",
                 (user["userId"],))


@router.post("/classes", status_code=201)
def create_class(body: ClassIn, user=Depends(current_user)):
    if not body.name:
        raise HTTPException(400, "Class name is required")
    return one("INSERT INTO classes (user_id, name, description) VALUES (%s, %s, %s) "
               "RETURNING id, name, description, created_at", (user["userId"], body.name, body.description))


@router.delete("/classes/{class_id}")
def delete_class(class_id: int, user=Depends(current_user)):
    # Students cascade with the class; collect their photos first so R2 doesn't keep orphans.
    keys = [r["photo_key"] for r in query("SELECT photo_key FROM students WHERE class_id = %s AND user_id = %s",
                                          (class_id, user["userId"]))]
    query("DELETE FROM classes WHERE id = %s AND user_id = %s", (class_id, user["userId"]))
    storage.delete(keys)
    return {"message": "Class deleted successfully"}
