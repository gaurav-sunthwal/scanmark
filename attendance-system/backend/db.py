import os
import re
from datetime import timezone

import psycopg
from psycopg.rows import dict_row
from psycopg.types.datetime import TimestampLoader
from psycopg_pool import ConnectionPool


class UTCTimestampLoader(TimestampLoader):
    # Columns are TIMESTAMP (no tz) written in UTC; tag them so JSON gets "+00:00" like the old Node API.
    def load(self, data):
        return super().load(data).replace(tzinfo=timezone.utc)


psycopg.adapters.register_loader("timestamp", UTCTimestampLoader)

# libpq rejects Prisma-style "?pgbouncer=true" found in Supabase URLs.
_url = re.sub(r"[?&]pgbouncer=[^&]*", "", os.getenv("DATABASE_URL", ""))

pool = ConnectionPool(
    _url,
    min_size=1,
    max_size=int(os.getenv("DB_POOL_SIZE", "10")),
    # prepare_threshold=None: prepared statements break behind pgbouncer transaction pooling.
    kwargs={"row_factory": dict_row, "autocommit": True, "prepare_threshold": None},
    max_idle=120,  # Neon drops idle connections after ~5 min; recycle ours first
    open=False,
)


def query(sql, params=None):
    for attempt in (1, 2):
        try:
            with pool.connection() as conn:
                cur = conn.execute(sql, params)
                return cur.fetchall() if cur.description else []
        except psycopg.OperationalError:
            # The server closed a pooled connection; the pool discards it. Retry once on a fresh one
            # (all writes here are upserts/deletes, so a repeat is harmless).
            if attempt == 2:
                raise


def one(sql, params=None):
    rows = query(sql, params)
    return rows[0] if rows else None


SCHEMA = [
    """CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        email VARCHAR(255) UNIQUE NOT NULL,
        password VARCHAR(255) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)""",
    """CREATE TABLE IF NOT EXISTS classes (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name VARCHAR(255) NOT NULL,
        description TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)""",
    """CREATE TABLE IF NOT EXISTS students (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
        name VARCHAR(255) NOT NULL,
        roll_number VARCHAR(100) NOT NULL,
        barcode VARCHAR(255) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)""",
    """CREATE TABLE IF NOT EXISTS attendance (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
        student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
        date DATE NOT NULL,
        status VARCHAR(20) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)""",
    # Face data lives on the student row (replaces DynamoDB + Rekognition).
    "ALTER TABLE students ADD COLUMN IF NOT EXISTS face_embedding REAL[]",
    "ALTER TABLE students ADD COLUMN IF NOT EXISTS photo_key TEXT",
    # Unique indexes back the ON CONFLICT upserts; the Drizzle schema already had equivalent constraints.
    "CREATE UNIQUE INDEX IF NOT EXISTS students_class_roll_uq ON students (class_id, roll_number)",
    "CREATE UNIQUE INDEX IF NOT EXISTS students_class_barcode_uq ON students (class_id, barcode)",
    "CREATE UNIQUE INDEX IF NOT EXISTS attendance_student_class_date_uq ON attendance (student_id, class_id, date)",
    "CREATE INDEX IF NOT EXISTS students_user_class_idx ON students (user_id, class_id)",
    "CREATE INDEX IF NOT EXISTS attendance_user_date_idx ON attendance (user_id, date, class_id)",
]


def init_schema():
    for stmt in SCHEMA:
        try:
            query(stmt)
        except psycopg.Error as e:
            # e.g. an index can't be built because old rows hold duplicates; log and keep serving.
            print(f"WARNING schema step failed: {e}")
