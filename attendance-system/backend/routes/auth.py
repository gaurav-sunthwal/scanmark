from typing import Optional

import psycopg
from fastapi import APIRouter, Header, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from db import one, query
from security import check_password, current_user, hash_password, make_token

router = APIRouter()


class Credentials(BaseModel):
    name: Optional[str] = None
    email: Optional[str] = None
    password: Optional[str] = None


def _session(user):
    return {"token": make_token(user), "user": {"id": user["id"], "email": user["email"], "name": user["name"]}}


@router.post("/auth/register")
def register(body: Credentials):
    if not (body.name and body.email and body.password):
        raise HTTPException(400, "Name, email and password are required")
    try:
        user = one("INSERT INTO users (name, email, password) VALUES (%s, %s, %s) RETURNING id, name, email",
                   (body.name, body.email, hash_password(body.password)))
    except psycopg.errors.UniqueViolation:
        raise HTTPException(409, "Email already exists")
    return _session(user)


@router.post("/auth/login")
def login(body: Credentials):
    if not (body.email and body.password):
        raise HTTPException(400, "Email and password are required")
    user = one("SELECT id, name, email, password FROM users WHERE email = %s", (body.email,))
    if not user or not check_password(body.password, user["password"]):
        raise HTTPException(401, "Invalid email or password")
    if not user["password"].startswith("$2"):
        query("UPDATE users SET password = %s WHERE id = %s", (hash_password(body.password), user["id"]))
    return _session(user)


@router.post("/auth/verify")
def verify(authorization: Optional[str] = Header(None)):
    try:
        user = current_user(authorization)
    except HTTPException:
        return JSONResponse({"valid": False}, status_code=401)
    return {"valid": True, "user": user}
