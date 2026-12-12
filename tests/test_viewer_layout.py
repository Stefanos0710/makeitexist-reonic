"""The viewer's window placement (web/viewer3d.js layoutOpenings) run under node on a synthetic house: a window the photo puts at image fraction f must
land where the camera ray through that image position hits the wall (perspective, oblique view); without a camera the photo is a straight-on elevation;
a second look from another street dresses another side and never a wall an earlier look claimed."""
import json
import math
import re
import shutil
import subprocess
from pathlib import Path

import pytest

JS = Path(__file__).resolve().parents[1] / "web" / "viewer3d.js"
PREVIEW_JS = JS.with_name("house-preview.js")
pytestmark = pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")

RUNNER = r"""
const src = %s, args = %s;
const lay = new Function(src.inPoly + src.layout + "; return layoutOpenings;")();
const r = lay(args.M, {floors: 1}, 2.9, args.A, args.cam, args.camXZ, args.sides);
console.log(JSON.stringify({items: r.items.filter(i => i.kind === "win").map(i => [i.x, i.z, i.ww]), all: r.items.length, matched: r.matched}));
"""

SOUTH = {"ring": [[-5, 0, 4], [5, 0, 4], [5, 6, 4], [-5, 6, 4]], "n": [0, 1]}          # a 10 x 8 m house: south wall (+z) ...
EAST = {"ring": [[5, 0, -4], [5, 0, 4], [5, 6, 4], [5, 6, -4]], "n": [1, 0]}            # ... and east wall (+x), 6 m high
WALL = {"ring": [[-5, 0, 0], [5, 0, 0], [5, 6, 0], [-5, 6, 0]], "n": [0, 1]}            # one 10 m wall facing south at z = 0


def look(*xs, door=None):
    return {"layout_ok": True, "rows": [[{"x": x, "w": 0.1, "kind": "window", "h": 1.4} for x in xs]], "door": door, "garage": None}


def place(walls, A, cam, cam_xz, sides=()):
    s = JS.read_text(encoding="utf-8")
    src = {"inPoly": re.search(r"function inPoly\(.*\n", s).group(0), "layout": s[s.index("function layoutOpenings"):s.index("// the look the vision model reported")]}
    js = RUNNER % (json.dumps(src), json.dumps({"M": {"tWalls": walls}, "A": A, "cam": cam, "camXZ": cam_xz, "sides": list(sides)}))
    return json.loads(subprocess.run(["node", "-e", js], capture_output=True, text=True, timeout=30, check=True).stdout)


def reproject(x, z, cam_xz, heading, fov):
    """Image position of a wall point in [0, 1] between the two wall corners as the camera sees them (independent of the viewer code)."""
    look_ = (math.sin(math.radians(heading)), -math.cos(math.radians(heading)))
    right = (-look_[1], look_[0])
    th = math.tan(math.radians(fov) / 2)

    def ndc(px):
        dx, dz = px[0] - cam_xz[0], px[1] - cam_xz[1]
        return (dx * right[0] + dz * right[1]) / (dx * look_[0] + dz * look_[1]) / th
    n0, n1 = ndc((-5, 0)), ndc((5, 0))
    return (ndc((x, z)) - n0) / (n1 - n0)


def test_oblique_street_view_window_lands_where_the_camera_ray_hits_the_wall():
    cam_xz, heading = [8, 20], 338.2                              # 8 m to the right of the wall's centre line, 20 m away, looking at the house centre
    for f in (0.2, 0.5, 0.8):
        res = place([WALL], look(f), {"heading": heading, "fov": 60}, cam_xz)
        (x, z, _), = res["items"]
        assert res["matched"] == 1 and z == pytest.approx(0, abs=1e-6)                   # on the wall plane
        assert reproject(x, z, cam_xz, heading, 60) == pytest.approx(f, abs=1e-6)        # and at the requested place in the photo
    assert place([WALL], look(0.5), {"heading": heading, "fov": 60}, cam_xz)["items"][0][0] == pytest.approx(0.43, abs=0.02)   # not the 0 an elevation would give


def test_site_photo_without_a_camera_is_a_straight_on_elevation():
    (x, z, ww), = place([WALL], look(0.25), None, None)["items"]
    assert x == pytest.approx(-2.5, abs=1e-6) and ww == pytest.approx(1.0, abs=1e-6)     # 25 % of 10 m from the left corner, 10 % wide


def test_a_second_street_dresses_the_other_side_and_never_a_claimed_wall():
    south_cam = {"heading": 0, "fov": 60}                          # camera south of the house looking north
    east = {"A": look(0.25), "cam": {"heading": 270, "fov": 60}, "camXZ": [25, 0]}       # camera east of the house looking west; left corner as seen = south end (+z)
    res = place([SOUTH, EAST], look(0.5), south_cam, [0, 24], [east])
    assert res["all"] == 2 and res["matched"] == 2                                       # one window per side, no generic windows on either claimed wall
    on_east = [i for i in res["items"] if i[0] == pytest.approx(5, abs=1e-6)]
    on_south = [i for i in res["items"] if i[1] == pytest.approx(4, abs=1e-6)]
    assert on_east[0][1] == pytest.approx(2, abs=1e-6) and on_south[0][0] == pytest.approx(0, abs=1e-6)
    again = {"A": look(0.1, 0.9), "cam": south_cam, "camXZ": [0, 24]}                    # a second look at the south wall changes nothing
    assert place([SOUTH, EAST], look(0.5), south_cam, [0, 24], [again])["items"] == place([SOUTH, EAST], look(0.5), south_cam, [0, 24])["items"]
    assert place([SOUTH, EAST], look(0.5), south_cam, [0, 24])["all"] > 1                # without the second street the east wall gets the generic rhythm


def test_diagonal_corner_photo_places_openings_on_both_visible_walls():
    cam = {"heading": 315, "fov": 60}
    result = place([SOUTH, EAST], look(0.25, 0.75), cam, [20, 20])
    assert result["matched"] == 2 and result["all"] == 2
    assert any(z == pytest.approx(4) and x < 5 for x, z, _ in result["items"])
    assert any(x == pytest.approx(5) and z < 4 for x, z, _ in result["items"])
    assert place([EAST, SOUTH], look(0.25, 0.75), cam, [20, 20])["items"] == result["items"]


def test_overlapping_diagonal_photo_preserves_full_photo_coordinates():
    diagonal = {"A": look(0.25, 0.75), "cam": {"heading": 315, "fov": 60}, "camXZ": [20, 20]}
    alone = place([SOUTH, EAST], diagonal["A"], diagonal["cam"], diagonal["camXZ"])
    result = place([SOUTH, EAST], look(0.5), {"heading": 0, "fov": 60}, [0, 24], [diagonal])
    east_only = lambda r: [p for p in r["items"] if p[0] == pytest.approx(5, abs=1e-6)]
    assert result["matched"] == result["all"] == 2
    assert east_only(result) == east_only(alone)   # the south opening is skipped, not rescaled onto the east wall


def test_house_preview_turns_towards_the_primary_street_view():
    source = JS.read_text(encoding="utf-8")
    angle = source[source.index("function previewFrontAngle"):source.index("export function renderHousePreview")]
    script = (
        "const RAD = Math.PI / 180; "
        "const THREE = {MathUtils:{clamp:(value,min,max)=>Math.max(min,Math.min(max,value))}}; "
        + angle
        + "console.log(JSON.stringify([124.3, 163].map(heading => previewFrontAngle({front:[-1,0],heading},[]) / RAD)));"
    )
    result = subprocess.run(["node", "-e", script], capture_output=True, text=True, timeout=30, check=True)
    assert json.loads(result.stdout) == pytest.approx([-124.3, -126])


def test_house_preview_reuses_the_raster_until_the_geometry_version_changes():
    source = PREVIEW_JS.read_text(encoding="utf-8").replace("export async", "async")
    source = source.replace('import("/viewer3d.js")', "loadRenderer()")
    script = r"""
const assert = require("node:assert/strict"), storage = new Map();
const localStorage = {getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value)};
const host = {prepend: element => images.push(element.src)}, status = {remove() {}}, footer = {};
const document = {querySelector: selector => ({main: host, "#status": status, footer})[selector], createElement: () => ({})};
let requests = 0, imports = 0, renders = 0;
const images = [];
const fetch = async () => { requests++; return {ok: true, json: async () => ({})}; };
const loadRenderer = async () => {
  imports++;
  return {renderHousePreview: () => ({image: "data:image/webp;base64," + ++renders, lod2: true})};
};
const show = new Function("localStorage", "document", "navigator", "fetch", "loadRenderer", SOURCE + "\nreturn showHousePreview")
  (localStorage, document, {}, fetch, loadRenderer);
const options = {id: "demo", url: "/geometry", version: "first"};
(async () => {
  await show(options);
  await show(options);
  assert.deepEqual([requests, imports, renders], [1, 1, 1]);
  assert.equal(images[0], images[1]);
  assert.match(footer.textContent, /CC BY 4.0/);
  await show({...options, version: "second"});
  assert.deepEqual([requests, imports, renders], [2, 2, 2]);
  assert.notEqual(images[1], images[2]);
})().catch(error => { console.error(error); process.exitCode = 1; });
""".replace("SOURCE", json.dumps(source), 1)
    subprocess.run(["node", "-e", script], capture_output=True, text=True, timeout=30, check=True)
