"""Generate the held-out test photos in eval/synthetic/spec.yaml with an OpenAI image model.

  python eval/synthetic/generate.py --list-models        # which image models this key can use
  python eval/synthetic/generate.py                      # every photo that does not exist yet
  python eval/synthetic/generate.py --only syn_hak_3x25_readable --force

Writes eval/synthetic/photos/<id>.jpg (longest side 1280, like data/images) and photos/meta.json (model + prompt).
Model: --model, else OPENAI_IMAGE_MODEL, else the newest gpt-image* model the key lists. Roughly $0.03 per photo."""
from __future__ import annotations

import argparse
import base64
import io
import json
import os
import sys
import urllib.request
from pathlib import Path

import yaml
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from copilot.tracing import openai  # noqa: E402  (team rule: traced client)

HERE = Path(__file__).resolve().parent
PHOTOS = HERE / "photos"
PORTRAIT = {"meter_reading"}   # close-ups look natural upright


def image_models(client) -> list[str]:
    ids = [m.id for m in client.models.list().data]
    return sorted([i for i in ids if "image" in i and not i.startswith(("dall-e",))], reverse=True)


def pick_model(client, wanted: str | None) -> str:
    if wanted:
        return wanted
    models = image_models(client)
    if not models:
        sys.exit("No image model available for this key: pass --model.")
    return models[0]


def generate(client, model: str, prompt: str, size: str, quality: str) -> Image.Image:
    r = client.images.generate(model=model, prompt=prompt, size=size, quality=quality, n=1)
    d = r.data[0]
    raw = base64.b64decode(d.b64_json) if getattr(d, "b64_json", None) else urllib.request.urlopen(d.url).read()
    return Image.open(io.BytesIO(raw)).convert("RGB")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", default=os.getenv("OPENAI_IMAGE_MODEL"))
    ap.add_argument("--quality", default="medium", help="low | medium | high")
    ap.add_argument("--only", nargs="*", help="photo ids")
    ap.add_argument("--force", action="store_true", help="regenerate even if the photo exists")
    ap.add_argument("--list-models", action="store_true")
    a = ap.parse_args()
    if not os.getenv("OPENAI_API_KEY"):
        sys.exit("Needs OPENAI_API_KEY (.env).")
    client = openai.OpenAI()
    if a.list_models:
        print("\n".join(image_models(client)) or "(none)")
        return
    model = pick_model(client, a.model)
    spec = yaml.safe_load((HERE / "spec.yaml").read_text())
    PHOTOS.mkdir(exist_ok=True)
    meta_path = PHOTOS / "meta.json"
    meta = json.loads(meta_path.read_text()) if meta_path.exists() else {}
    todo = [p for p in spec["photos"] if (not a.only or p["id"] in a.only)
            and (a.force or not (PHOTOS / f"{p['id']}.jpg").exists())]
    print(f"model {model}, quality {a.quality}: {len(todo)} photo(s) to generate")
    for p in todo:
        portrait = p["expect"].get("sorter", {}).get("category") in PORTRAIT
        size = p.get("size") or ("1024x1536" if portrait else "1536x1024")
        prompt = f"{spec['style'].strip()}\n\n{p['prompt'].strip()}"
        try:
            img = generate(client, model, prompt, size, a.quality)
        except Exception as e:  # noqa: BLE001  keep going, report at the end
            print(f"  FAILED {p['id']}: {type(e).__name__}: {e}")
            continue
        img.thumbnail((1280, 1280))
        img.save(PHOTOS / f"{p['id']}.jpg", quality=85)
        meta[p["id"]] = {"model": model, "quality": a.quality, "size": size, "prompt": prompt}
        meta_path.write_text(json.dumps(meta, indent=1))
        print(f"  ok {p['id']} ({img.size[0]}x{img.size[1]})")


if __name__ == "__main__":
    main()
