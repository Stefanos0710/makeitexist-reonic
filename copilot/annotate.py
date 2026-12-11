"""Draw on each photo WHERE the answers and flags come from, so the sales rep sees what to retake and the
engineer sees what to check, without reading the whole checklist.

  red    region behind a flag (problem, retake or check needed)
  orange region behind an answer a human must decide (needs_human / conflict)
  green  region that backs a filled checklist answer
  grey   other relevant region the agent saw
Everything outside the marked regions is dimmed: it was not relevant. A photo with nothing relevant gets a banner.
A numbered legend under the photo says what each box means.

Works for any agent that sets `region` / `box` on its photo Evidence (copilot/schema.py). Boxes are 0-1 fractions
of the image: [x_min, y_min, x_max, y_max].
"""
from __future__ import annotations

import textwrap
from collections import defaultdict
from dataclasses import dataclass, field
from pathlib import Path

from PIL import Image, ImageDraw, ImageEnhance, ImageFont

from copilot.schema import Flag, ItemResult

KINDS = ("problem", "check", "evidence", "context")   # strongest first
COLORS = {"problem": (220, 38, 38), "check": (234, 140, 0), "evidence": (22, 163, 74), "context": (150, 150, 150)}
TAGS = {"problem": "FLAG", "check": "CHECK", "evidence": "OK", "context": "seen"}


@dataclass
class Mark:
    box: list[float]
    region: str
    kind: str = "context"
    texts: list[str] = field(default_factory=list)


def collect(items: list[ItemResult], flags: list[Flag], titles: dict[str, str] | None = None,
            context: dict[str, list[Mark]] | None = None):
    """-> (marks per photo, whole-photo notes per photo). Same region on the same photo = one mark, strongest
    kind wins, texts are merged."""
    titles = titles or {}
    marks: dict[str, dict[tuple, Mark]] = defaultdict(dict)
    notes: dict[str, list[str]] = defaultdict(list)

    def add(file, box, region, kind, text):
        key = (region, tuple(box))
        m = marks[file].get(key)
        if m is None:
            m = marks[file][key] = Mark(list(box), region, kind)
        elif KINDS.index(kind) < KINDS.index(m.kind):
            m.kind = kind
        if text and text not in m.texts:
            m.texts.append(text)

    for f in flags:
        for e in f.evidence:
            if e.type != "photo" or not e.file:
                continue
            text = f"{f.level.upper()}: {f.text}"
            if e.box:
                add(e.file, e.box, e.region or "", "problem", text)
            elif text not in notes[e.file]:
                notes[e.file].append(text)
    for it in items:
        kind = "evidence" if it.status == "filled" else "check"
        title = titles.get(it.item_id, it.item_id)
        if kind == "check":
            text = f"{title}: {it.note or it.status}"
        elif isinstance(it.value, str):
            text = f"{title} = {it.value}"
        else:   # photo slots / checkboxes: being in the slot says nothing new
            text = ""
        for e in it.evidence:
            if e.type == "photo" and e.file and e.box:
                add(e.file, e.box, e.region or "", kind, text)
    for file, ms in (context or {}).items():
        for m in ms:
            add(file, m.box, m.region, "context", "")
    return {f: list(d.values()) for f, d in marks.items()}, dict(notes)


def _font(size: int):
    for name in ("DejaVuSans.ttf", "Arial.ttf", "Helvetica.ttc"):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    try:
        return ImageFont.load_default(size=size)
    except TypeError:  # Pillow < 10.1
        return ImageFont.load_default()


def annotate_photo(path: Path, marks: list[Mark], notes: list[str] = (), banner: str | None = None) -> Image.Image:
    im = Image.open(path).convert("RGB")
    W, H = im.size
    px = lambda b: (int(b[0] * W), int(b[1] * H), int(b[2] * W), int(b[3] * H))  # noqa: E731
    fs = max(14, W // 60)
    font, small = _font(fs), _font(int(fs * 0.85))

    base = ImageEnhance.Brightness(im).enhance(0.35) if (marks or banner) else im.copy()
    marks = sorted(marks, key=lambda m: (KINDS.index(m.kind), -(m.box[2] - m.box[0]) * (m.box[3] - m.box[1])))
    for m in sorted(marks, key=lambda m: -(m.box[2] - m.box[0]) * (m.box[3] - m.box[1])):
        x0, y0, x1, y1 = px(m.box)
        if x1 > x0 and y1 > y0:
            base.paste(im.crop((x0, y0, x1, y1)), (x0, y0))   # relevant area at full brightness
    d = ImageDraw.Draw(base)
    lw = max(3, W // 300)
    for n, m in reversed(list(enumerate(marks, 1))):        # strongest drawn last = on top
        d.rectangle(px(m.box), outline=COLORS[m.kind], width=lw)
    placed: list[tuple] = []
    for n, m in enumerate(marks, 1):                         # tags: first free spot around the box
        x0, y0, x1, y1 = px(m.box)
        tag = f"{n} {m.region}"
        tw, th = d.textbbox((0, 0), tag, font=small)[2:]
        tw, th = tw + 8, th + 6
        spots = [(x0, y0 - th), (x0, y0), (x0, y1), (x0, y1 - th), (x1 - tw, y0 - th), (x1 - tw, y1)]
        spots = [(min(max(x, 0), W - tw), min(max(y, 0), H - th)) for x, y in spots]
        free = lambda r: all(r[2] <= q[0] or r[0] >= q[2] or r[3] <= q[1] or r[1] >= q[3] for q in placed)  # noqa: E731
        x, y = next((sp for sp in spots if free((sp[0], sp[1], sp[0] + tw, sp[1] + th))), spots[0])
        placed.append((x, y, x + tw, y + th))
        d.rectangle(placed[-1], fill=COLORS[m.kind])
        d.text((x + 4, y + 2), tag, fill=(255, 255, 255), font=small)
    if banner:
        tw, th = d.textbbox((0, 0), banner, font=font)[2:]
        d.rectangle((0, H // 2 - th, W, H // 2 + th), fill=(60, 60, 60))
        d.text(((W - tw) // 2, H // 2 - th // 2), banner, fill=(255, 255, 255), font=font)

    # legend under the photo
    wrap = max(40, int(W / (fs * 0.5)))
    lines: list[tuple[tuple, str]] = []
    def add_lines(color, text):
        for j, chunk in enumerate(textwrap.wrap(text, wrap)):
            lines.append((color, chunk if j == 0 else "      " + chunk))

    for n, m in enumerate(marks, 1):
        head = f"{n} [{TAGS[m.kind]}] {m.region}"
        for i, t in enumerate(m.texts or ["relevant area"]):
            add_lines(COLORS[m.kind], f"{head}: {t}" if i == 0 else f"      {t}")
    for t in notes:
        add_lines(COLORS["problem"], f"[whole photo] {t}")
    if not lines:
        return base
    lh = int(fs * 1.35)
    out = Image.new("RGB", (W, H + lh * len(lines) + 16), (255, 255, 255))
    out.paste(base, (0, 0))
    d = ImageDraw.Draw(out)
    for i, (c, t) in enumerate(lines):
        y = H + 8 + i * lh
        if not t.startswith(" "):   # colour key only on the first line of an entry
            d.rectangle((8, y + 4, 8 + fs // 2, y + 4 + fs // 2), fill=c)
        d.text((16 + fs // 2, y), t, fill=(20, 20, 20), font=small)
    return out


def annotate(photos: list[Path], items: list[ItemResult], flags: list[Flag], out_dir: Path = Path("out/annotated"),
             titles: dict[str, str] | None = None, context: dict[str, list[Mark]] | None = None,
             irrelevant: set[str] = frozenset(), banner_text: str = "NOT RELEVANT") -> list[Path]:
    """Write one annotated image per photo to out_dir. Returns the written paths."""
    marks, notes = collect(items, flags, titles, context)
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    written = []
    for p in map(Path, photos):
        img = annotate_photo(p, marks.get(p.name, []), notes.get(p.name, []),
                             banner_text if p.name in irrelevant and not marks.get(p.name) else None)
        dst = out_dir / f"{p.stem}.jpg"
        img.save(dst, quality=88)
        written.append(dst)
    return written
