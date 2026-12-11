"""Copy Reonic's hackathon data into data/ (it is not committed: the repo is public, the data is hackathon-only).

  python scripts/setup_data.py ~/Desktop/CSEEHackathon/OneDrive_1_11-12-2026
  python scripts/setup_data.py ~/Downloads/OneDrive_1_11-12-2026.zip

Accepts the OneDrive folder or zip from Reonic. Writes:
  data/images/img_<id>.jpg      48 photos, downscaled to 1280 px (names match LABELS.csv / electrical_golden.json)
  data/transcripts/*.json       3 transcripts
  docs/CONTEXT.md               the challenge brief
"""
from __future__ import annotations

import io
import sys
import zipfile
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]


def walk(name: str, data: bytes, out: dict) -> None:
    """Recursively open zips (Reonic nests them) and collect files by base name."""
    if name.lower().endswith(".zip"):
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            for info in z.infolist():
                if info.is_dir() or "__MACOSX" in info.filename or Path(info.filename).name.startswith("._"):
                    continue
                walk(info.filename, z.read(info), out)
    else:
        out[name] = data


def main(src: str) -> None:
    src_path = Path(src).expanduser()
    files: dict[str, bytes] = {}
    if src_path.is_dir():
        for p in src_path.rglob("*"):
            if p.is_file() and "__MACOSX" not in p.parts and not p.name.startswith("._"):
                walk(str(p), p.read_bytes(), files)
    else:
        walk(str(src_path), src_path.read_bytes(), files)

    img_dir, tr_dir = ROOT / "data/images", ROOT / "data/transcripts"
    img_dir.mkdir(parents=True, exist_ok=True)
    tr_dir.mkdir(parents=True, exist_ok=True)
    n_img = n_tr = 0
    seen = set()
    for name, data in files.items():
        base = Path(name).name
        if base.startswith("Gemini_Generated_Image_") and base.lower().endswith((".jpg", ".jpeg", ".png")):
            target = img_dir / (base.replace("Gemini_Generated_Image_", "img_").rsplit(".", 1)[0] + ".jpg")
            if target.name in seen:
                continue
            seen.add(target.name)
            im = Image.open(io.BytesIO(data)).convert("RGB")
            im.thumbnail((1280, 1280))
            im.save(target, quality=82)
            n_img += 1
        elif base.startswith("transcript-") and base.endswith(".json"):
            (tr_dir / base).write_bytes(data)
            n_tr += 1
        elif base == "CONTEXT.md":
            (ROOT / "docs").mkdir(exist_ok=True)
            (ROOT / "docs/CONTEXT.md").write_bytes(data)
        elif base in ("checklist.example.en.json", "checklist.types.ts") and not (ROOT / "data" / base).exists():
            (ROOT / "data" / base).write_bytes(data)
    print(f"images: {n_img}, transcripts: {n_tr}, CONTEXT.md: {(ROOT / 'docs/CONTEXT.md').exists()}")
    if n_img != 48:
        print("warning: expected 48 photos")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
