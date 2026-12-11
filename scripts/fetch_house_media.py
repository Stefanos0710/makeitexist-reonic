"""Fetch + trim the house-sequence media (stock clips are not committed; the repo is public).

  python scripts/fetch_house_media.py            # download Pexels clips, trim, copy Reonic photos
Needs ffmpeg (FFMPEG env var or on PATH) and data/images (scripts/setup_data.py).
Writes app/static/house/clips/*.mp4 and app/static/house/reonic/*.jpg (both git-ignored).
Licences: Pexels License (free to use and modify, no attribution required, don't imply endorsement) — see
app/static/house/SOURCES.md. Reonic photos: hackathon data, fictional, hackathon use only.
"""
from __future__ import annotations

import os
import shutil
import subprocess
import sys
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "app/static/house"
TMP = Path(os.getenv("HOUSE_TMP", "D:/dev-cache/tmp/pexels"))
FFMPEG = os.getenv("FFMPEG", "ffmpeg")
B = "https://videos.pexels.com/video-files/"

# id -> (pexels file, trim start s, seconds)
CLIPS = {
    "outside": ("31291696/13361089_1920_1080_30fps.mp4", 2, 6),
    "after": ("15046856/15046856-hd_1366_720_24fps.mp4", 1, 6),
    "roof": ("5018919/5018919-hd_1920_1080_30fps.mp4", 0, 6),
    "people": ("8814516/8814516-hd_1920_1080_25fps.mp4", 1, 6),
    "roofer": ("8853486/8853486-hd_1080_1920_24fps.mp4", 1, 6),
    "scaffold": ("39173868/16669055_1920_1080_25fps.mp4", 1, 6),
    "chimney": ("19582358/19582358-hd_1920_1080_24fps.mp4", 1, 6),
    "metalroof": ("3968975/3968975-hd_1920_1080_24fps.mp4", 1, 6),
}

# spec library from Reonic's own challenge photos (data/images, labels in LABELS.csv) -> app/static/house/reonic/
REONIC = {
    "tile_frankfurt": "img_ud0zlwud0zlwud0z.jpg",
    "tile_beaver": "img_qsucfrqsucfrqsuc.jpg",
    "roof_asbestos": "img_j2dsl7j2dsl7j2ds.jpg",
    "meter_old": "img_1l7ird1l7ird1l7i.jpg",
    "heating_tank": "img_lzqddulzqddulzqd.jpg",
    "sink_heater": "img_vytndzvytndzvytn.jpg",
    "solar_thermal": "img_7y7qae7y7qae7y7q.jpg",
    "oil_boiler": "img_2lwd9u2lwd9u2lwd.jpg",
    "existing_pv": "img_1q04fs1q04fs1q04.jpg",
    "tile_interlocking": "img_x5hsetx5hsetx5hs.jpg",
    "roof_skylights": "img_6rqpx36rqpx36rqp.jpg",
    "roof_dormer_dish": "img_g965f0g965f0g965.jpg",
    "roof_shaded": "img_2ev91n2ev91n2ev9.jpg",
    "roof_flat_gravel": "img_89lk0k89lk0k89lk.jpg",
    "listed_building": "img_qonin4qonin4qoni.jpg",
    "meter_wooden": "img_hsizg1hsizg1hsiz.jpg",
    "meter_new": "img_qej4l7qej4l7qej4.jpg",
    "meter_reading": "img_r6syotr6syotr6sy.jpg",
    "meter_reflection": "img_dojgfxdojgfxdojg.jpg",
    "service_box_closed": "img_z587n9z587n9z587.jpg",
    "service_box_open": "img_jqbxgmjqbxgmjqbx.jpg",
    "hp_outdoor": "img_pg4729pg4729pg47.jpg",
    "hp_outdoor_narrow": "img_o3qo1so3qo1so3qo.jpg",
    "hp_indoor": "img_b30evsb30evsb30e.jpg",
    "wall_inside": "img_ts3bdcts3bdcts3b.jpg",
    "wall_outside": "img_djus69djus69djus.jpg",
    "wallbox": "img_lqvh9llqvh9llqvh.jpg",
    "photo_finger": "img_fyapcnfyapcnfyap.jpg",
}


def fetch() -> None:
    TMP.mkdir(parents=True, exist_ok=True)
    (OUT / "clips").mkdir(parents=True, exist_ok=True)
    for name, (f, start, dur) in CLIPS.items():
        raw = TMP / f"{name}.mp4"
        if not raw.exists():
            with httpx.stream("GET", B + f, headers={"User-Agent": "Mozilla/5.0"}, timeout=180, follow_redirects=True) as r:
                r.raise_for_status()
                with raw.open("wb") as fh:
                    for chunk in r.iter_bytes(1 << 16):
                        fh.write(chunk)
        dst = OUT / "clips" / f"{name}.mp4"
        vf = "crop=iw:iw*9/16:0:ih-iw*9/16,scale=1280:-2" if "1080_1920" in f else "scale=1280:-2"   # vertical -> bottom 16:9 crop (hands + panels)
        subprocess.run([FFMPEG, "-v", "error", "-y", "-ss", str(start), "-t", str(dur), "-i", str(raw), "-an",
                        "-vf", vf + ",format=yuv420p", "-c:v", "libx264", "-preset", "slow", "-crf", "27",
                        "-movflags", "+faststart", str(dst)], check=True)
        print(f"{name:10} {dst.stat().st_size / 1e6:4.1f} MB")
    (OUT / "reonic").mkdir(parents=True, exist_ok=True)
    for name, src in REONIC.items():
        p = ROOT / "data/images" / src
        if p.exists():
            shutil.copy(p, OUT / "reonic" / f"{name}.jpg")
        else:
            print("missing Reonic photo (run scripts/setup_data.py):", src, file=sys.stderr)


if __name__ == "__main__":
    fetch()
