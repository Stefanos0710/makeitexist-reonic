"""roof3d on a synthetic house with known truth: gable roof, a chimney, a skylight, a tree over the eave, photo/DSM shifted against LoD2."""
import base64
import io
import math

import numpy as np
from PIL import Image
from shapely.geometry import Polygon

from maps_agent import roof3d

C = [48.14, 11.60]                                   # model3d centre
KX, KY = math.cos(math.radians(C[0])) * 111320, 110540
PX, N = 0.25, 160                                    # 40 m x 40 m grid
GZ, EAVE, RIDGE = 500.0, 6.0, 10.0                   # gable: ridge along x at z = 0, house x -6..6, z -5..5
SHIFT = (0.75, -0.5)                                 # photo/DSM sit this far from LoD2 (x, z)


def ll(x, z, y):
    return [C[1] + x / KX, C[0] - z / KY, GZ + y]


def roof_y(x, z):
    return RIDGE - (RIDGE - EAVE) * abs(z) / 5


def _lod2():
    S = [{"t": "roof", "rings": [[ll(-6, 0, RIDGE), ll(6, 0, RIDGE), ll(6, 5, EAVE), ll(-6, 5, EAVE), ll(-6, 0, RIDGE)]]},    # south face
         {"t": "roof", "rings": [[ll(-6, -5, EAVE), ll(6, -5, EAVE), ll(6, 0, RIDGE), ll(-6, 0, RIDGE), ll(-6, -5, EAVE)]]},   # north face
         {"t": "ground", "rings": [[ll(-6, -5, 0), ll(6, -5, 0), ll(6, 5, 0), ll(-6, 5, 0), ll(-6, -5, 0)]]}]
    return {"buildings": [{"id": "T", "surfaces": S}], "target_id": "T", "ground_z": GZ}


def _model3d():
    X = (np.arange(N) - (N - 1) / 2) * PX
    gx, gz = np.meshgrid(X, X)
    x, z = gx - SHIFT[0], gz - SHIFT[1]                          # LoD2 coordinates of each pixel
    house = (np.abs(x) <= 6) & (z >= -5) & (z <= 5.5)               # the south eave overhangs the wall line by 0.5 m (LoD2 ends at z = 5)
    h = np.where(house, roof_y(x, z), 0.0)
    chim = (np.abs(x - 2.0) <= 0.4) & (np.abs(z - 2.0) <= 0.3)   # 0.8 x 0.6 m chimney on the south face, 1.3 m above the roof
    h = np.where(chim, roof_y(2.0, 2.0) + 1.3, h)
    tree = np.hypot(x + 6.5, z - 5.5) < 2.2                       # crown over the south-west eave, 7 m high
    h = np.where(tree, np.maximum(h, 7.0), h)
    rng = np.random.default_rng(1)
    h = h + rng.normal(0, 0.03, h.shape)
    rgb = np.zeros((N * 2, N * 2, 3), np.uint8)                   # 12.5 cm photo
    rx = (np.arange(N * 2) + 0.5) * PX / 2 - N * PX / 2
    px_, pz_ = np.meshgrid(rx, rx)
    lx, lz = px_ - SHIFT[0], pz_ - SHIFT[1]
    rgb[:] = (90, 130, 70)
    rgb[(np.abs(lx) <= 6) & (lz >= -5) & (lz <= 5.5)] = (150, 80, 60)   # red tiles
    rgb[(np.abs(lx + 2.0) <= 0.6) & (np.abs(lz - 2.5) <= 0.45)] = (215, 220, 225)   # skylight 1.2 x 0.9 m (ground) on the south face
    rgb[np.hypot(lx + 6.5, lz - 5.5) < 2.2] = (60, 110, 50)
    buf = io.BytesIO()
    Image.fromarray(rgb).save(buf, "PNG")
    enc = lambda a: base64.b64encode(a.tobytes()).decode()
    return {"w": N, "h": N, "pixel_m": PX, "center": C, "heights_b64": enc((h * 100).astype("<i2")),
            "mask_b64": enc((house | (h > 2.5) & ~tree).astype(np.uint8)), "rgb": "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()}


def test_roof3d_measures_objects_aligns_and_lays_out_panels():
    out = roof3d.build(_model3d(), _lod2())
    assert out["shift"] == [SHIFT[0], SHIFT[1]]
    kinds = sorted(o["kind"] for o in out["obstacles"])
    assert kinds == ["chimney", "skylight"], out["obstacles"]                 # the tree crown over the eave is not an obstacle
    ch = next(o for o in out["obstacles"] if o["kind"] == "chimney")
    assert abs(ch["w"] - 0.8) <= 0.3 and abs(ch["h"] - 1.3) <= 0.2          # width along the eave, height above the roof
    sk = next(o for o in out["obstacles"] if o["kind"] == "skylight")
    rafter = 0.9 / math.cos(math.atan(4 / 5))                                # in-plane length of a 0.9 m ground projection on a 38.7° roof
    assert abs(sk["w"] - 1.2) <= 0.15 and abs(sk["l"] - rafter) <= 0.2
    assert out["dims"]["eave_y"] == EAVE and out["dims"]["ridge_y"] == RIDGE
    assert sorted(e["m"] for e in out["dims"]["edges"]) == [10.0, 10.0, 12.0, 12.0]
    south = out["panels"]
    assert len(south) == 1 and list(south.values())[0]["n"] >= 6             # north face gets none, south face is filled
    blocks = [Polygon(o["corners"]) for o in out["obstacles"]]
    for q in list(south.values())[0]["quads"]:
        P = Polygon([(p[0], p[2]) for p in q])
        assert not any(P.intersects(b) for b in blocks)
    south_eave = [e for e in out["overhangs"] if e["eave"] and e["n"][1] > 0.9]
    assert len(south_eave) == 1 and south_eave[0]["measured"] and abs(south_eave[0]["d"] - 0.5) <= 0.15
    assert any(math.hypot(t["x"] + 6.5, t["z"] - 5.5) < 2 for t in out["trees"]) or not out["trees"]


def test_overhang_strips_never_lie_on_other_roof_parts():
    from shapely.ops import unary_union
    # two faces side by side whose shared edge is not exactly shared (0.2 m gap): the strip of one must not cover the other
    A = Polygon([(0, 0), (6, 0), (6, 5), (0, 5)])
    Bp = Polygon([(6.2, 0), (12, 0), (12, 5), (6.2, 5)])
    plane = (0.0, 0.0, 6.0)
    def face(si, poly):
        r = np.array([[x, 6.0, z] for x, z in list(poly.exterior.coords)])
        return {"si": si, "ring": r, "poly": poly, "plane": plane, "az": 180.0}
    faces = [face(0, A), face(1, Bp)]
    mask = np.ones((60, 130), bool)
    hts = np.full((60, 130), 6.0)
    ov = roof3d.overhangs(faces, mask, hts, 0.1, 0.0, 0.0, 130, 60)
    roofs = unary_union([f["poly"] for f in faces])
    for e in ov:
        q = Polygon([(e["a"][0], e["a"][2]), (e["b"][0], e["b"][2]), (e["b2"][0], e["b2"][2]), (e["a2"][0], e["a2"][2])])
        assert q.intersection(roofs).area <= 0.06 * q.area + 1e-6, e


def test_ground_and_tree_looks_come_from_the_aerial_image():
    out = roof3d.build(_model3d(), _lod2())
    g = out["ground"]
    assert g["png"].startswith("data:image/png;base64,") and len(g["paved"]) == 3 and len(g["soil"]) == 3
    assert out["trees"] and all(isinstance(t["conifer"], bool) for t in out["trees"])        # tree crown (60,110,50) over a 7 m high, wide crown is a broadleaf
    assert all(t["tone"] is None or t["tone"][1] >= t["tone"][0] for t in out["trees"])     # tone is the green crown, not the red roof
