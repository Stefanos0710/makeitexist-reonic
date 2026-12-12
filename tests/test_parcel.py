"""parcel: the lot is the region the black lines enclose around the model centre; leaks, missing fill and HTTP errors give no outline."""
import asyncio
import io

import pytest
from PIL import Image, ImageDraw

from maps_agent import parcel
from maps_agent.contract import NoData

MPP = 2 * parcel.HALF_M / parcel.SIZE


def tile(gap=False, fill=True):
    """A 960 px Parzellarkarte look-alike: white street, a pink 300 x 200 px lot with a black border, a grey building (black outline) at the centre."""
    im = Image.new("RGB", (parcel.SIZE, parcel.SIZE), "white")
    d = ImageDraw.Draw(im)
    if fill:
        d.rectangle([330, 380, 630, 580], fill=(252, 222, 222))
    d.rectangle([330, 380, 630, 580], outline="black", width=2)
    if gap:
        d.line([330, 450, 330, 500], fill=(252, 222, 222), width=4)                  # the left boundary line is interrupted
    d.rectangle([440, 440, 520, 520], fill=(176, 176, 176), outline="black", width=2)
    buf = io.BytesIO()
    im.save(buf, "PNG")
    return buf.getvalue()


def test_lot_is_the_enclosed_region_with_the_building_inside():
    r = parcel.trace(tile(), MPP)
    assert abs(r["area_m2"] - 300 * 200 * MPP * MPP) < 0.06 * r["area_m2"]            # 300 x 200 px incl. the building, which is a hole of the fill but not of the lot
    xs, zs = [p[0] for p in r["lot"]], [p[1] for p in r["lot"]]
    assert abs((max(xs) - min(xs)) - 300 * MPP) < 0.5 and abs((max(zs) - min(zs)) - 200 * MPP) < 0.5
    assert min(xs) < 0 < max(xs) and min(zs) < 0 < max(zs) and not r["clipped"]       # metres around the centre, x east, z south


def test_gap_in_the_boundary_or_no_fill_gives_no_lot():
    with pytest.raises(NoData):
        parcel.trace(tile(gap=True), MPP)                                              # the fill ran out into the street
    with pytest.raises(NoData):
        parcel.trace(tile(fill=False), MPP)                                            # no lot colour anywhere near the building


def test_wms_error_gives_no_lot():
    class Resp:
        status_code, headers, content = 503, {"content-type": "text/html"}, b""

    class Client:
        async def get(self, url, params=None):
            return Resp()
    with pytest.raises(NoData):
        asyncio.run(parcel.fetch(Client(), (48.14, 11.6)))
