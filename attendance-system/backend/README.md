# ScanMark API

One FastAPI server for everything: auth, classes, students, attendance, stats and face recognition.

- **Database**: Postgres. Face embeddings live on `students.face_embedding`.
- **Photos**: Cloudflare R2, through the S3-compatible API.
- **Face recognition**: OpenCV YuNet + SFace. Free and CPU-only, with models downloaded once into `face_models/`.

```bash
cp .env.example .env    # fill in DATABASE_URL, JWT_SECRET, R2_*
pip install -r requirements.txt
python main.py          # http://localhost:8080  (API under /api)
python test_api.py      # end-to-end check against a throwaway Postgres
```

Tables and the new columns are created automatically on startup, and the schema matches the old Drizzle one.
