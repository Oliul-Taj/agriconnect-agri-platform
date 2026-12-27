"""Image uploads: decoded, resized, stripped of EXIF/GPS and re-encoded before touching disk."""
from __future__ import annotations

import io

from fastapi import HTTPException, UploadFile
from PIL import Image, ImageOps, UnidentifiedImageError

from app.core.config import get_settings
from app.core.database import new_id

Image.MAX_IMAGE_PIXELS = 60_000_000


def read_limited(upload: UploadFile, max_mb: int) -> bytes:
    raw = upload.file.read(max_mb * 1024 * 1024 + 1)
    if len(raw) > max_mb * 1024 * 1024:
        raise HTTPException(413, f"File is larger than {max_mb} MB.")
    return raw


def save_image(upload: UploadFile, max_mb: int = 12, max_side: int = 1600) -> str:
    raw = read_limited(upload, max_mb)
    try:
        img = ImageOps.exif_transpose(Image.open(io.BytesIO(raw))).convert("RGB")
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError):
        raise HTTPException(415, "That file is not a readable photo. Use JPG, PNG or WebP.")
    img.thumbnail((max_side, max_side))
    name = f"{new_id()}.jpg"
    img.save(get_settings().UPLOAD_DIR / name, "JPEG", quality=84)
    return name


def path_of(name: str):
    if not name or "/" in name or "\\" in name or ".." in name:
        raise HTTPException(404, "Not found")
    p = get_settings().UPLOAD_DIR / name
    if not p.is_file():
        raise HTTPException(404, "Not found")
    return p
