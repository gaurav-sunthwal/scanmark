"""Cloudflare R2 (S3-compatible) photo storage. Without R2 env vars, photos are skipped but face matching still works."""
import os
from typing import List, Optional

import boto3

BUCKET = os.getenv("R2_BUCKET")
URL_TTL = 7 * 24 * 3600  # SigV4 maximum; the app refreshes student lists far more often

_s3 = (
    boto3.client(
        "s3",
        endpoint_url=f"https://{os.getenv('R2_ACCOUNT_ID')}.r2.cloudflarestorage.com",
        aws_access_key_id=os.getenv("R2_ACCESS_KEY_ID"),
        aws_secret_access_key=os.getenv("R2_SECRET_ACCESS_KEY"),
        region_name="auto",
    )
    if BUCKET
    else None
)


def put(key: str, data: bytes) -> Optional[str]:
    if not _s3:
        print("WARNING R2 not configured; photo not stored")
        return None
    _s3.put_object(Bucket=BUCKET, Key=key, Body=data, ContentType="image/jpeg")
    return key


def url(key: Optional[str]) -> Optional[str]:
    if not (_s3 and key):
        return None
    return _s3.generate_presigned_url("get_object", Params={"Bucket": BUCKET, "Key": key}, ExpiresIn=URL_TTL)


def delete(keys: List[str]):
    keys = [k for k in keys if k]
    if not (_s3 and keys):
        return
    try:
        for i in range(0, len(keys), 1000):  # S3 batch delete limit
            _s3.delete_objects(Bucket=BUCKET, Delete={"Objects": [{"Key": k} for k in keys[i:i + 1000]]})
    except Exception as e:
        print(f"WARNING R2 delete failed: {e}")
