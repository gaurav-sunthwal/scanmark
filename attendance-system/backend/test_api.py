"""End-to-end self-check. Needs a throwaway Postgres: either TEST_DATABASE_URL, or `pip install pgserver`.
Face checks run when two photos of different people are given:  python test_api.py face_a.jpg face_b.jpg
"""
import base64
import os
import sys
import tempfile

import cv2
import numpy as np

if not os.getenv("TEST_DATABASE_URL"):
    import pgserver
    _pg = pgserver.get_server(tempfile.mkdtemp(), cleanup_mode="stop")
    os.environ["TEST_DATABASE_URL"] = _pg.get_uri()
os.environ["DATABASE_URL"] = os.environ["TEST_DATABASE_URL"]
os.environ["R2_BUCKET"] = ""  # never touch real storage; set (not unset) so .env can't fill it back in

from fastapi.testclient import TestClient  # noqa: E402

from main import app  # noqa: E402


def check(resp, code=200):
    assert resp.status_code == code, f"{resp.request.method} {resp.request.url} -> {resp.status_code} {resp.text}"
    return resp.json()


with TestClient(app) as c:
    assert check(c.get("/api/health"))["status"] == "connected"
    tok = check(c.post("/api/auth/register", json={"name": "T", "email": "t@x.io", "password": "pw"}))["token"]
    check(c.post("/api/auth/register", json={"name": "T", "email": "t@x.io", "password": "pw"}), 409)
    check(c.post("/api/auth/login", json={"email": "t@x.io", "password": "bad"}), 401)
    check(c.post("/api/auth/login", json={"email": "t@x.io", "password": "pw"}))
    H = {"Authorization": f"Bearer {tok}"}
    check(c.get("/api/classes"), 401)
    assert check(c.post("/api/auth/verify", headers=H))["valid"]

    cls = check(c.post("/api/classes", json={"name": "CS"}, headers=H), 201)["id"]
    s1 = check(c.post("/api/students", json={"name": "A", "roll_number": "1", "barcode": "B1", "class_id": str(cls)},
                      headers=H), 201)
    assert s1["face_enrolled"] is False and "face_embedding" not in s1
    check(c.post("/api/students", json={"name": "A", "roll_number": "1", "barcode": "B1", "class_id": cls},
                 headers=H), 409)
    imp = check(c.post("/api/students/import", headers=H, json={"class_id": cls, "students": [
        {"name": "A2", "roll_number": "1", "barcode": "B1"}, {"name": "B", "roll_number": "2", "barcode": "B2"},
        {"name": "C", "roll_number": "3", "barcode": "B3"}]}))
    assert len(imp["students"]) == 3 and len(check(c.get(f"/api/students?class_id={cls}", headers=H))) == 3
    assert check(c.get("/api/students/barcode/B2", headers=H))["name"] == "B"
    check(c.post("/api/students", headers=H, json={"name": "missing"}), 400)

    # A second user must not be able to touch the first user's data.
    tok2 = check(c.post("/api/auth/register", json={"name": "U", "email": "u@x.io", "password": "pw"}))["token"]
    H2 = {"Authorization": f"Bearer {tok2}"}
    check(c.post("/api/attendance", headers=H2, json={"student_id": s1["id"], "class_id": cls, "date": "2026-01-01",
                                                      "status": "present"}), 404)
    check(c.post("/api/students/import", headers=H2, json={"class_id": cls, "students": []}), 404)

    day = "2026-01-01"
    rec = check(c.post("/api/attendance", headers=H, json={"student_id": str(s1["id"]), "class_id": cls, "date": day,
                                                           "status": "absent"}), 201)
    assert rec["name"] == "A2" and rec["date"] == day
    scan = check(c.post("/api/attendance/scan", headers=H, json={"barcode": "B1", "class_id": cls, "date": day}))
    assert scan["record"]["status"] == "present" and scan["stats"] == {"totalStudents": 3, "present": 1, "absent": 0}
    ids = [s["id"] for s in imp["students"]]
    bulk = check(c.post("/api/attendance/bulk", headers=H, json={"student_ids": ids, "class_id": cls, "date": day}))
    assert (bulk["inserted"], bulk["updated"]) == (2, 1)
    assert len(check(c.get(f"/api/attendance?class_id={cls}&date={day}", headers=H))) == 3
    assert len(check(c.get("/api/attendance?limit=2", headers=H))) == 2

    end = check(c.post("/api/attendance/end", headers=H, json={"class_id": cls}))
    assert end == {"markedAbsent": 3, "alreadyMarked": 0}  # today != `day`
    st = check(c.get(f"/api/stats?class_id={cls}", headers=H))
    assert (st["totalStudents"], st["absent"], st["unmarked"]) == (3, 3, 0)
    check(c.request("DELETE", "/api/attendance", headers=H, json={"date": day}))
    assert len(check(c.get(f"/api/attendance?date={day}", headers=H))) == 0

    if len(sys.argv) == 3:
        a, b = (cv2.imread(p) for p in sys.argv[1:])
        enc = lambda img: base64.b64encode(cv2.imencode(".jpg", img)[1].tobytes()).decode()
        check(c.post("/api/enroll", headers=H, data={"studentId": ids[0], "photo_base64": enc(a)}))
        # Phone photos as base64 exceed Starlette's default 1MB form-field cap.
        big = base64.b64encode(cv2.imencode(".png", cv2.resize(a, None, fx=3, fy=3))[1].tobytes()).decode()
        assert len(big) > 1024 * 1024, len(big)
        check(c.post("/api/enroll", headers=H, data={"studentId": ids[0], "photo_base64": big}))
        check(c.post("/api/enroll", headers=H, data={"studentId": ids[1], "photo_base64": enc(np.zeros((200, 200, 3),
                                                                                                    np.uint8))}), 400)
        check(c.post("/api/enroll", headers=H2, data={"studentId": ids[1], "photo_base64": enc(a)}), 404)
        assert [s["face_enrolled"] for s in check(c.get(f"/api/students?class_id={cls}", headers=H))] == [True, False,
                                                                                                         False]
        # Same face, re-encoded smaller and brighter, should still match.
        a2 = cv2.convertScaleAbs(cv2.resize(a, None, fx=0.7, fy=0.7), alpha=1.1, beta=15)
        hit = check(c.post("/api/recognize", headers=H, json={"photo_base64": enc(a2), "class_id": cls}))
        assert hit["studentId"] == str(ids[0]), hit
        # Phone held sideways / tilted head: the face must still be found and matched.
        for rot in (cv2.ROTATE_90_CLOCKWISE, cv2.ROTATE_180):
            r = check(c.post("/api/recognize-group", headers=H, json={"photo_base64": enc(cv2.rotate(a2, rot))}))
            assert [x["studentId"] for x in r["recognized"]] == [str(ids[0])], (rot, r)
        check(c.post("/api/recognize", headers=H, json={"photo_base64": enc(b)}), 404)
        check(c.post("/api/recognize", headers=H2, json={"photo_base64": enc(a2)}), 404)  # other user's roster

        h = max(a.shape[0], b.shape[0])
        pad = lambda img: cv2.copyMakeBorder(img, 0, h - img.shape[0], 0, 0, cv2.BORDER_CONSTANT)
        grp = check(c.post("/api/recognize-group", headers=H, json={"photo_base64": enc(np.hstack([pad(b), pad(a2)]))}))
        assert [r["studentId"] for r in grp["recognized"]] == [str(ids[0])] and grp["unrecognized_count"] >= 1, grp
        check(c.delete(f"/api/enroll/{ids[0]}", headers=H))
        check(c.post("/api/recognize", headers=H, json={"photo_base64": enc(a2)}), 404)
        print("face checks passed")

    check(c.delete("/api/user/reset", headers=H))
    assert check(c.get("/api/students", headers=H)) == []
    print("all checks passed")
