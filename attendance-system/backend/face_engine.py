"""Free, CPU-only face recognition: OpenCV YuNet (detect) + SFace (128-d embedding). Replaces AWS Rekognition."""
import hashlib
import os
import threading
import urllib.request
from typing import List, Optional, Sequence, Tuple

import cv2
import numpy as np

_ZOO = "https://github.com/opencv/opencv_zoo/raw/main/models"
MODELS = {
    "yunet": (f"{_ZOO}/face_detection_yunet/face_detection_yunet_2023mar.onnx",
              "8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4"),
    "sface": (f"{_ZOO}/face_recognition_sface/face_recognition_sface_2021dec.onnx",
              "0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79"),
}
MODEL_DIR = os.getenv("FACE_MODEL_DIR", os.path.join(os.path.dirname(os.path.abspath(__file__)), "face_models"))
MATCH_THRESHOLD = float(os.getenv("FACE_MATCH_THRESHOLD", "0.363"))  # OpenCV's published SFace cosine threshold
# Group shots: 10-15 faces in one frame are often only ~80-150px each, so keep resolution high
# and accept lower-confidence detections (0.8 missed ~100px faces in testing).
MAX_SIDE = 2560
DETECT_THRESHOLD = float(os.getenv("FACE_DETECT_THRESHOLD", "0.6"))

_lock = threading.Lock()  # OpenCV DNN nets are not safe for concurrent use
_det = None
_rec = None


def _model_path(name: str) -> str:
    url, sha = MODELS[name]
    path = os.path.join(MODEL_DIR, f"{name}.onnx")
    if not os.path.exists(path):
        os.makedirs(MODEL_DIR, exist_ok=True)
        tmp = path + ".part"
        urllib.request.urlretrieve(url, tmp)
        with open(tmp, "rb") as f:
            if hashlib.sha256(f.read()).hexdigest() != sha:
                os.remove(tmp)
                raise RuntimeError(f"Checksum mismatch for {name} model")
        os.replace(tmp, path)
    return path


def load_models():
    global _det, _rec
    with _lock:
        if _rec is None:
            _det = cv2.FaceDetectorYN.create(_model_path("yunet"), "", (320, 320), DETECT_THRESHOLD)
            _rec = cv2.FaceRecognizerSF.create(_model_path("sface"), "")


# YuNet only finds faces within ~±30° of upright (measured: 45° and beyond are missed). Searching the
# photo at 8 rotations, 45° apart, puts every face within 22.5° of upright in at least one of them.
ROTATIONS = (0, 90, 180, 270, 45, 135, 225, 315)


def _rotate(img: np.ndarray, angle: int):
    """Rotate counter-clockwise on an enlarged canvas (nothing cropped). Returns (image, 2x3 matrix original->rotated)."""
    h, w = img.shape[:2]
    m = cv2.getRotationMatrix2D((w / 2, h / 2), angle, 1.0)
    cos, sin = abs(m[0, 0]), abs(m[0, 1])
    nw, nh = int(h * sin + w * cos), int(h * cos + w * sin)
    m[0, 2] += nw / 2 - w / 2
    m[1, 2] += nh / 2 - h / 2
    return cv2.warpAffine(img, m, (nw, nh), borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0)), m


def _detect_any_angle(img: np.ndarray):
    """Every face at any rotation, once each: [(rotated_image, yunet_row)] keeping the most confident view."""
    found = []  # (score, size, center in original image, rotated image, row)
    for angle in ROTATIONS:
        rot, m = (img, None) if angle == 0 else _rotate(img, angle)
        _det.setInputSize((rot.shape[1], rot.shape[0]))
        _, faces = _det.detect(rot)
        if faces is None:
            continue
        inv = None if m is None else cv2.invertAffineTransform(m)
        for f in faces:
            cx, cy = f[0] + f[2] / 2, f[1] + f[3] / 2
            if inv is not None:
                cx, cy = inv @ np.array([cx, cy, 1.0])
            found.append((float(f[14]), float(max(f[2], f[3])), (cx, cy), rot, f))
    # Same face seen in neighbouring rotations: keep the most confident (most upright) detection.
    kept = []
    for score, size, (cx, cy), rot, f in sorted(found, key=lambda x: x[0], reverse=True):
        if all(np.hypot(cx - kx, cy - ky) > 0.5 * max(size, ks) for _, ks, (kx, ky), _, _ in kept):
            kept.append((score, size, (cx, cy), rot, f))
    return [(rot, f) for _, _, _, rot, f in sorted(kept, key=lambda x: x[1], reverse=True)]


def embed_faces(image_bytes: bytes) -> List[np.ndarray]:
    """Unit-length embeddings for every face found at any angle, largest face first."""
    img = cv2.imdecode(np.frombuffer(image_bytes, np.uint8), cv2.IMREAD_COLOR)  # applies EXIF rotation
    if img is None:
        raise ValueError("Invalid image data")
    h, w = img.shape[:2]
    scale = MAX_SIDE / max(h, w)
    if scale < 1:
        img = cv2.resize(img, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA)

    load_models()
    with _lock:
        out = []
        for rot, f in _detect_any_angle(img):
            crop = _rec.alignCrop(rot, f)  # aligned upright using the eye/nose landmarks
            # Average with the mirrored crop: selfies are often saved flipped, and the
            # mirror-invariant descriptor is also more stable for off-angle faces.
            feat = _rec.feature(crop).flatten() + _rec.feature(cv2.flip(crop, 1)).flatten()
            out.append(feat / np.linalg.norm(feat))
        return out


def match(embeddings: Sequence[np.ndarray], candidates: Sequence[Tuple[int, Sequence[float]]]) -> Tuple[List[Tuple[int, float]], int]:
    """Assign each face to at most one enrolled student (greedy, best score first).
    Returns ([(student_id, score)], unmatched_face_count)."""
    if not embeddings:
        print("[face] no faces detected in the photo", flush=True)
        return [], 0
    if not candidates:
        print(f"[face] {len(embeddings)} faces but nobody in this class has a saved face", flush=True)
        return [], len(embeddings)
    ids = [c[0] for c in candidates]
    gallery = np.asarray([c[1] for c in candidates], dtype=np.float32)
    scores = np.stack(embeddings) @ gallery.T  # cosine similarity; both sides are unit length

    pairs = sorted(((scores[i, j], i, j) for i in range(scores.shape[0]) for j in range(scores.shape[1])
                    if scores[i, j] >= MATCH_THRESHOLD), reverse=True)
    used_faces, used_students, result = set(), set(), []
    for s, i, j in pairs:
        if i in used_faces or j in used_students:
            continue
        used_faces.add(i)
        used_students.add(j)
        result.append((ids[j], float(s)))
    # Diagnostics only (no images or names): shows whether faces were missed or scored just under the threshold.
    print(f"[face] {scores.shape[0]} faces vs {scores.shape[1]} enrolled | best per face: "
          f"{[round(float(x), 2) for x in scores.max(axis=1)]} | threshold {MATCH_THRESHOLD} | matched {len(result)}", flush=True)
    return result, len(embeddings) - len(result)


def best_single(embedding: np.ndarray, candidates) -> Optional[Tuple[int, float]]:
    found, _ = match([embedding], candidates)
    return found[0] if found else None
