# Quick Start

There are two parts:

- **attendance-system/backend**: one FastAPI server for auth, classes, students, attendance and face recognition. It uses Postgres for data and Cloudflare R2 for photos, with no AWS.
- **scanmark**: the Expo mobile app.

## 1. Backend

```bash
cd attendance-system/backend
cp .env.example .env        # DATABASE_URL, JWT_SECRET, R2_*
uv venv -p 3.11 .venv && VIRTUAL_ENV=.venv uv pip install -r requirements.txt   # first time only
.venv/bin/python main.py    # http://localhost:8080/api
```

Tables are created on first start. The first run also downloads the free face models (about 38 MB) into `face_models/`.

## 2. Mobile app

```bash
cd scanmark
echo "EXPO_PUBLIC_API_BASE_URL=http://YOUR_LAN_IP:8080/api" > .env
pnpm install
pnpm start
```

Without `EXPO_PUBLIC_API_BASE_URL`, the app uses the deployed Render API (`https://scanmark-api.onrender.com/api`).

## Deploy

`render.yaml` defines the single service. Set `DATABASE_URL`, `JWT_SECRET` and the four `R2_*` variables in Render.

### Cloudflare R2 setup

1. In the Cloudflare dashboard, go to R2 and create a bucket, for example `scanmark`. Keep it private.
2. Go to R2, then Manage API tokens, and create a token with **Object Read & Write** on that bucket.
3. Copy the Account ID, Access Key ID and Secret Access Key into the `R2_*` variables.

R2's free tier covers 10 GB of storage with no egress fees, which is far more than face photos need.

## Tests

```bash
cd attendance-system/backend
pip install pgserver httpx
python test_api.py face_a.jpg face_b.jpg   # two photos of different people
```
