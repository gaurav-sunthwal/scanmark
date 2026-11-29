import os
import threading
from contextlib import asynccontextmanager

from dotenv import load_dotenv

load_dotenv()  # before importing modules that read env at import time

import uvicorn
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse

import face_engine
from db import init_schema, one, pool
from routes import attendance, auth, classes, face, students


@asynccontextmanager
async def lifespan(app):
    pool.open(wait=True, timeout=30)
    init_schema()
    # Warm the face models in the background so the first scan isn't slow (downloads ~38MB once).
    threading.Thread(target=face_engine.load_models, daemon=True).start()
    yield
    pool.close()


app = FastAPI(title="ScanMark API", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
app.add_middleware(GZipMiddleware, minimum_size=1024)


@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, exc: RequestValidationError):
    # The app shows `detail` as a message, so flatten pydantic's list into one readable string.
    msg = "; ".join(f"{'.'.join(str(p) for p in e['loc'][1:])}: {e['msg']}" for e in exc.errors())
    return JSONResponse({"detail": msg or "Invalid request"}, status_code=400)


for r in (auth, classes, students, attendance, face):
    app.include_router(r.router, prefix="/api")


@app.get("/")
@app.get("/api/health")
def health():
    one("SELECT 1")
    return {"status": "connected", "database": "PostgreSQL",
            "message": "System is ready and connected to the database."}


if __name__ == "__main__":
    uvicorn.run("main:app", host="0.0.0.0", port=int(os.getenv("PORT", 8080)))
