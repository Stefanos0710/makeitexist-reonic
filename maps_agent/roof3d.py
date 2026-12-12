"""Roof objects for the 3D view: exact LoD2 faces + what LoD2 does not model, measured from the Solar data layers.

Inputs: raw["model3d"] (DSM 25 cm, building mask, aerial RGB 10 cm) and raw["lod2_3d"] (exact LoD2 solids). Not a checklist item.
Frame = the viewer's: x east, z south (= -north), y up, metres; origin = model3d centre, y = 0 at the LoD2 ground of the target.

- shift: the aerial image / DSM sit up to ~2 m off LoD2; found by matching measured heights against the LoD2 roof.
- obstacles: chimneys, vents, dormers (raised in the DSM, half-maximum footprint) and skylights / existing panels (flush, only visible
  in the photo), each an oriented rectangle snapped to its roof face's axes, with true in-plane width x length.
- openings: roof terraces cut into the roof (clearly lower than the LoD2 plane, roof on every side).
- trees: canopy peaks of the DSM outside buildings (position, height, crown radius), they shade the roof.
- panels: a PV layout per usable face (setback from the edges, clearance around every obstacle).
- dims: footprint edges, eave and ridge height, per face eave length and rafter length.
Everything measured stays measured; nothing is invented when the data is missing (empty lists).
"""
import base64
import io
import math

import numpy as np
from PIL import Image
from scipy import ndimage
from scipy.spatial import cKDTree
from shapely import contains_xy
from shapely.affinity import affine_transform
from shapely.geometry import Polygon, box
from shapely.ops import unary_union

PANEL_W, PANEL_H, PANEL_GAP = 1.134, 1.762, 0.02   # typical 430 Wp module, portrait
SETBACK, CLEAR = 0.4, 0.3                          # edge setback and clearance around obstacles (m)
RAD = math.pi / 180


def _b64(s, dt):
    return np.frombuffer(base64.b64decode(s), dtype=dt)


def _frame(center):
    return math.cos(center[0] * RAD) * 111320, 110540


def faces_of(L, center):
    """Target roof surfaces -> [{si, ring (n,3), poly (x,z), plane (a,b,c) with y = a x + b z + c, pitch, az, D, U}]."""
    kx, ky = _frame(center)
    gz = L["ground_z"]
    tb = next(b for b in L["buildings"] if b["id"] == L["target_id"])
    out = []
    for si, s in enumerate(tb["surfaces"]):
        if s["t"] != "roof" or len(s["rings"][0]) < 4:
            continue
        rings = [np.array([[(p[0] - center[1]) * kx, p[2] - gz, -(p[1] - center[0]) * ky] for p in r]) for r in s["rings"]]
        r = rings[0]
        poly = Polygon(r[:, [0, 2]], [q[:, [0, 2]] for q in rings[1:]]).buffer(0)
        if poly.area < 1.0:
            continue
        a, b, c = np.linalg.lstsq(np.c_[r[:, 0], r[:, 2], np.ones(len(r))], r[:, 1], rcond=None)[0]
        g = math.hypot(a, b)
        pitch = math.degrees(math.atan(g))
        if pitch < 5:   # ponytail: flat faces get a south-facing frame; rows run east-west
            D, az = np.array([0.0, 1.0]), None
        else:
            D = -np.array([a, b]) / g                  # horizontal downslope direction
            az = (math.degrees(math.atan2(D[0], -D[1])) + 360) % 360
        out.append({"si": si, "ring": r, "poly": poly, "plane": (a, b, c), "pitch": pitch, "az": az, "D": D, "U": np.array([-D[1], D[0]])})
    return tb, out


def _grid(W, H, px):
    X = (np.arange(W) - (W - 1) / 2) * px
    Z = (np.arange(H) - (H - 1) / 2) * px
    return np.meshgrid(X, Z)


def _raster(faces, gx, gz):
    """LoD2 roof height and face index per pixel (topmost face wins), NaN / -1 outside."""
    lod, fidx = np.full(gx.shape, np.nan), np.full(gx.shape, -1)
    for k, f in enumerate(faces):
        x0, z0, x1, z1 = f["poly"].bounds
        sel = (gx >= x0 - 0.2) & (gx <= x1 + 0.2) & (gz >= z0 - 0.2) & (gz <= z1 + 0.2)
        ins = np.zeros_like(sel)
        ins[sel] = contains_xy(f["poly"], gx[sel], gz[sel])
        a, b, c = f["plane"]
        y = a * gx + b * gz + c
        up = ins & ~(lod >= y)
        lod[up], fidx[up] = y[up], k
    return lod, fidx


def align(hts, mask, lod0, px, R=8):
    """Integer-pixel shift (dx, dy) of the LoD2 raster that best matches the measured roof heights; -> (dx, dy, bias)."""
    best = (1e18, 0, 0, 0.0)
    for dy in range(-R, R + 1):
        for dx in range(-R, R + 1):
            sh = np.roll(np.roll(lod0, dy, 0), dx, 1)
            ok = np.isfinite(sh) & (mask > 0)
            n = int(ok.sum())
            if n < 60:
                continue
            res = hts[ok] - sh[ok]
            med = float(np.median(res))
            # spread of the residual + share of LoD2 roof the mask does not confirm
            score = float(np.mean(np.minimum(np.abs(res - med), 2.0))) + 1.5 * (1 - n / max(1, int(np.isfinite(sh).sum())))
            if score < best[0] or (score == best[0] and abs(dx) + abs(dy) < abs(best[1]) + abs(best[2])):
                best = (score, dx, dy, med)
    return best[1], best[2], best[3]


def _rect(xs, zs, f, half):
    """Oriented rectangle around points, axes of face f (eave U, downslope D). -> corners (4,2), width along eave, length in the roof plane."""
    U, D = f["U"], f["D"]
    u, w = xs * U[0] + zs * U[1], xs * D[0] + zs * D[1]
    u0, u1, w0, w1 = u.min() - half, u.max() + half, w.min() - half, w.max() + half
    C = np.array([[uu * U[0] + ww * D[0], uu * U[1] + ww * D[1]] for uu, ww in ((u0, w0), (u1, w0), (u1, w1), (u0, w1))])
    return C, u1 - u0, (w1 - w0) / math.cos(f["pitch"] * RAD)


def _plane_y(f, x, z):
    a, b, c = f["plane"]
    return a * x + b * z + c


def _major(vals):
    v, n = np.unique(vals[vals >= 0], return_counts=True)
    return int(v[np.argmax(n)]) if len(v) else -1


def raised(res, lod, fidx, interior, gx, gz, faces, px, SX, SZ, hts_lod, mask):
    """Chimneys, vents, dormers: compact bumps clearly above the LoD2 plane, inside the roof outline."""
    roof = np.isfinite(lod)
    r0 = np.where(roof, res, -9)
    # one object per local height peak: smoothing merges neighbouring chimneys into one blob, the peaks stay apart
    pk = (r0 >= ndimage.maximum_filter(r0, size=max(3, int(round(1.0 / px))))) & (r0 >= 0.55) & (r0 <= 4.5)   # > 4.5 m over the roof = tree canopy, not a chimney
    pys, pxs = np.nonzero(pk)
    if not len(pys):
        return []
    keep = []                                               # a flat chimney top gives several maxima: drop a peak with a higher one close by and no saddle between
    for k in np.argsort(-r0[pys, pxs]):
        y, x = pys[k], pxs[k]
        if any(math.hypot(y - y2, x - x2) * px < 1.5 and min(r0[int(round(y + (y2 - y) * t)), int(round(x + (x2 - x) * t))] for t in np.linspace(0, 1, 9)) >= 0.8 * r0[y, x]
               for y2, x2 in keep):
            continue
        keep.append((y, x))
    pys, pxs = np.array([k[0] for k in keep]), np.array([k[1] for k in keep])
    cand = roof & (r0 >= 0.25)
    cy, cx = np.nonzero(cand)
    dist, owner = cKDTree(np.c_[pys, pxs]).query(np.c_[cy, cx], distance_upper_bound=2.5 / px)
    own = np.full(res.shape, -1)
    own[cy[np.isfinite(dist)], cx[np.isfinite(dist)]] = owner[np.isfinite(dist)]
    noise = {}                                              # robust residual spread per face: a rough, tree-shaded roof needs a clearer bump
    for k in range(len(faces)):
        r = res[(fidx == k) & interior]
        noise[k] = float(np.median(np.abs(r - np.median(r)))) if r.size > 20 else 0.1
    out = []
    for i, (py, pxx) in enumerate(zip(pys, pxs)):
        peak = float(r0[py, pxx])
        if peak < 3.5 * noise.get(int(fidx[py, pxx]), 0.1):
            continue
        lab, _ = ndimage.label((own == i) & (r0 >= 0.5 * peak))   # half maximum: the DSM is smoothed, this recovers the real footprint
        core = lab == lab[py, pxx]
        if core.sum() < 2 or core.sum() * px * px > 25 or interior[core].mean() < 0.6:
            continue
        ring = ndimage.binary_dilation(core, iterations=max(2, int(round(1.2 / px)))) & ~roof & (mask == 0)
        if ring.any() and float(hts_lod[ring].max()) > np.nanmin(lod[core]) - 1.0:
            continue                                        # high non-building pixels next to it: a tree crown over the eaves
        fi = _major(fidx[core])
        if fi < 0:
            continue
        f = faces[fi]
        C, wid, ln = _rect(gx[core] - SX, gz[core] - SZ, f, px / 2)
        a2 = wid * ln * math.cos(f["pitch"] * RAD)
        fill = core.sum() * px * px / max(a2, 1e-6)
        if fill < 0.45 or min(wid, ln) < 0.45 or max(wid, ln) > 3.5 * min(wid, ln):   # thin strips along roof joints are LoD2 misfits, not objects
            continue
        kind = "vent" if a2 < 0.3 and peak < 1.0 else "chimney" if a2 < 2.5 else "dormer"
        if kind == "chimney" and peak > 3.2:                # taller than any chimney over its roof: overhanging canopy
            continue
        top = float(hts_lod[core].max())
        out.append({"kind": kind, "si": f["si"], "corners": C.round(3).tolist(), "base": [round(float(_plane_y(f, x, z)), 3) for x, z in C],
                    "top": round(top, 2), "w": round(wid, 2), "l": round(ln, 2), "h": round(peak, 2), "m2": round(a2, 2), "src": "dsm"})
    return out


def openings(res, lod, fidx, interior, gx, gz, faces, px, SX, SZ, hts_lod):
    """Roof terraces / loggias cut into the roof: clearly lower than the plane, flat floor, roof on every side."""
    lab, k = ndimage.label((res < -0.8) & np.isfinite(lod))
    out = []
    for i in range(1, k + 1):
        comp = lab == i
        area = comp.sum() * px * px
        if area < 2.5 or interior[comp].mean() < 0.98 or float(np.std(hts_lod[comp])) > 0.6:
            continue
        fi = _major(fidx[comp])
        f = faces[fi]
        C, wid, ln = _rect(gx[comp] - SX, gz[comp] - SZ, f, px / 2)
        if comp.sum() * px * px / (wid * ln * math.cos(f["pitch"] * RAD)) < 0.7 or min(wid, ln) < 1.2:
            continue
        out.append({"kind": "opening", "si": f["si"], "corners": C.round(3).tolist(), "base": [round(float(_plane_y(f, x, z)), 3) for x, z in C],
                    "floor": round(float(np.median(hts_lod[comp])), 2), "w": round(wid, 2), "l": round(ln, 2), "m2": round(area, 2), "src": "dsm"})
    return out


def flush(rgb, faces, ew, eh, SX, SZ, taken, res=None, dgrid=None):
    """Skylights and existing panels: flat in the roof, so only the photo shows them. Per face: pixels that differ clearly
    from the face's own covering colour, rectangular blobs of window size."""
    a = np.asarray(rgb, dtype=np.float32)
    rh, rw = a.shape[:2]
    rpx = ew / rw
    gx, gz = np.meshgrid((np.arange(rw) + 0.5) * rpx - ew / 2, (np.arange(rh) + 0.5) * (eh / rh) - eh / 2)
    lab = _lab(a)
    L, A, B = lab[..., 0], lab[..., 1], lab[..., 2]
    out = []
    for f in faces:
        inner = f["poly"].buffer(-0.3)
        if inner.is_empty or inner.area < 3:
            continue
        x0, z0, x1, z1 = inner.bounds
        sel = (gx - SX >= x0) & (gx - SX <= x1) & (gz - SZ >= z0) & (gz - SZ <= z1)
        ins = np.zeros(lab.shape[:2], bool)
        ins[sel] = contains_xy(inner, gx[sel] - SX, gz[sel] - SZ)
        if ins.sum() < 200:
            continue
        L0, A0, B0 = (float(np.median(c[ins])) for c in (L, A, B))
        dC = np.hypot(A - A0, B - B0)                                        # hue / saturation change against the face's own covering
        bright = ins & ((L > L0 + 22) | ((dC > 16) & (L > L0 - 8))) & (A > -7)   # glazing, flashing, grey collectors; green = overhanging canopy
        panel = ins & (L < L0 - 12) & (B < B0 - 6)                           # blue-black modules; shadows on tiles keep the tile hue
        for kind, m in (("skylight", bright), ("panel", panel)):
            m = ndimage.binary_opening(m, iterations=1)
            lb, k = ndimage.label(m)
            for i in range(1, k + 1):
                comp = lb == i
                area = comp.sum() * rpx * rpx
                if area < 0.35 or area > (40 if kind == "panel" else 8) or (kind == "panel" and area < 1.5):
                    continue
                C, wid, ln = _rect(gx[comp] - SX, gz[comp] - SZ, f, rpx / 2)
                a2 = wid * ln * math.cos(f["pitch"] * RAD)
                if area / a2 < 0.6 or min(wid, ln) < 0.4:
                    continue
                if any(Polygon(t).buffer(0.2).contains(Polygon(C).centroid) for t in taken):
                    continue                                                  # bright chimney cap or dormer top, already a raised object
                if res is not None:
                    inn = contains_xy(Polygon(C), dgrid[0] - SX, dgrid[1] - SZ) & np.isfinite(res)
                    if inn.sum() >= 3 and float(np.median(res[inn])) > 0.5:
                        continue                                              # not flush: a crown over the roof seen from above
                kd = "object" if kind == "panel" and f["az"] is None else kind   # dark block on a flat roof: terrace furniture as likely as a module
                out.append({"kind": kd, "si": f["si"], "corners": C.round(3).tolist(), "base": [round(float(_plane_y(f, x, z)), 3) for x, z in C],
                            "w": round(wid, 2), "l": round(ln, 2), "m2": round(a2, 2), "src": "photo"})
    return out


def outer_edges(faces):
    """Roof edges not shared by two target faces (eaves, verges, steps), with the outward horizontal normal of their face."""
    cnt, out = {}, []
    for f in faces:
        r = f["ring"]
        for i in range(len(r) - 1):
            k = tuple(sorted([(round(r[i, 0], 1), round(r[i, 2], 1)), (round(r[i + 1, 0], 1), round(r[i + 1, 2], 1))]))
            cnt[k] = cnt.get(k, 0) + 1
    for f in faces:
        r, lo = f["ring"], f["ring"][:, 1].min()
        cx, cz = f["poly"].centroid.x, f["poly"].centroid.y
        for i in range(len(r) - 1):
            a, b = r[i], r[i + 1]
            k = tuple(sorted([(round(a[0], 1), round(a[2], 1)), (round(b[0], 1), round(b[2], 1))]))
            ln = math.hypot(b[0] - a[0], b[2] - a[2])
            if cnt[k] > 1 or ln < 0.5:
                continue
            n = np.array([-(b[2] - a[2]), b[0] - a[0]]) / ln
            if (cx - (a[0] + b[0]) / 2) * n[0] + (cz - (a[2] + b[2]) / 2) * n[1] > 0:
                n = -n
            out.append({"si": f["si"], "a": a, "b": b, "n": n, "len": ln, "plane": f["plane"], "eave": bool(abs(a[1] - b[1]) < 0.3 and (a[1] + b[1]) / 2 < lo + 0.5)})
    return out


def edge_overhang(e, mask, hts_lod, px, SX, SZ, W, H, reach=1.5):
    """How far the measured roof (building mask, height following the extended roof plane) reaches past a LoD2 roof edge, metres.
    LoD2 roofs end at the wall line (cadastral footprint); real eaves and verges overhang it."""
    a, b, n = e["a"], e["b"], e["n"]
    A, B, C = e["plane"]
    k = max(3, int(e["len"] / 0.4))
    ds, hidden = [], 0
    for t in np.linspace(0.12, 0.88, k):
        x0, z0 = a[0] + (b[0] - a[0]) * t, a[2] + (b[2] - a[2]) * t
        d = 0.0
        for s in np.arange(px / 2, reach + 1e-9, px / 2):
            x, z = x0 + n[0] * s, z0 + n[1] * s
            i, j = int(round((x + SX) / px + (W - 1) / 2)), int(round((z + SZ) / px + (H - 1) / 2))
            if not (0 <= i < W and 0 <= j < H):
                break
            y = A * x + B * z + C
            if not mask[j, i]:
                hidden += s <= px and hts_lod[j, i] > y - 1.0     # right past the edge something tall that is no building: a crown hides the eave
                break
            if not (y - 1.5 < hts_lod[j, i] < y + 1.0):       # higher = a wall going up (step edge), far lower = ground
                break
            d = s
        ds.append(d)
    if hidden > k / 2:
        return None
    return round(float(np.clip(np.percentile(ds, 40), 0, 1.0)) / 0.05) * 0.05


def overhangs(faces, mask, hts_lod, px, SX, SZ, W, H):
    """Roof overhang strips. Real houses have one consistent eave overhang and one verge overhang, so each is the median of the
    edges where it is measurable (trees hide the rest); an edge measured with none (roof meets a higher wall) keeps none.
    Adjacent strips are mitred: their outer corners are the intersection of the two offset edges, so hips run straight to the tip."""
    by_si = {f["si"]: f for f in faces}
    E = [e for e in outer_edges(faces) if by_si[e["si"]]["az"] is not None]   # flat roofs: parapets, no overhang
    for e in E:
        e["m"] = edge_overhang(e, mask, hts_lod, px, SX, SZ, W, H)
    def typical(kind, default, lo, hi):
        v = [e["m"] for e in E if e["eave"] == kind and e["m"] is not None and e["m"] >= 0.1]
        return (float(np.clip(np.median(v), lo, hi)), True) if v else (default, False)
    (de, me), (dv, mv) = typical(True, 0.45, 0.2, 0.9), typical(False, 0.3, 0.1, 0.6)
    def wall_behind(e):                                        # a higher part of the building right past the edge: the roof meets a wall there
        hs = []
        for t in (0.25, 0.5, 0.75):
            x, z = e["a"][0] + (e["b"][0] - e["a"][0]) * t + e["n"][0] * 0.5, e["a"][2] + (e["b"][2] - e["a"][2]) * t + e["n"][1] * 0.5
            i, j = int(round((x + SX) / px + (W - 1) / 2)), int(round((z + SZ) / px + (H - 1) / 2))
            if 0 <= i < W and 0 <= j < H and mask[j, i]:
                hs.append(hts_lod[j, i] - max(e["a"][1], e["b"][1]))
        return len(hs) >= 2 and np.median(hs) > 1.0
    roofs = unary_union([f["poly"] for f in faces])
    def clear_depth(e, d):                                     # largest depth (<= d) at which the strip does not lie on another roof part
        a, b, n = e["a"][[0, 2]], e["b"][[0, 2]], e["n"]
        for k in (1.0, 0.75, 0.5, 0.3):
            q = Polygon([a, b, b + n * d * k, a + n * d * k])
            if q.area > 1e-6 and q.intersection(roofs).area < 0.06 * q.area:
                return d * k
        return 0.0                                             # edge really abuts another roof part: no overhang there
    for e in E:
        e["d"] = 0.0 if wall_behind(e) else clear_depth(e, de if e["eave"] else dv)
    E = [e for e in E if e["d"] > 0.05]
    ends = [(e, end) for e in E for end in ("a", "b")]

    def corner(e, end):
        p = e[end]
        q = p[[0, 2]] + e["n"] * e["d"]
        # LoD2 leaves small gaps between roof edges that meet in reality: join strip ends within 0.5 m (nearest neighbour only)
        near = sorted(((float(np.hypot(*(o[oe][[0, 2]] - p[[0, 2]]))), id(o), o) for o, oe in ends if o is not e and abs(o[oe][1] - p[1]) < 1.0), key=lambda t: t[:2])
        others = [t[2] for t in near[:1] if t[0] < 0.5]
        if len(others) == 1:                                   # mitre with the neighbouring strip: intersect the two offset lines
            o = others[0]
            u, v = e["b"][[0, 2]] - e["a"][[0, 2]], o["b"][[0, 2]] - o["a"][[0, 2]]
            den = u[0] * v[1] - u[1] * v[0]
            if abs(den) > 0.3 * np.linalg.norm(u) * np.linalg.norm(v):   # near-parallel strips (a gable apex): no mitre, the intersection is unstable
                p1, p2 = e["a"][[0, 2]] + e["n"] * e["d"], o["a"][[0, 2]] + o["n"] * o["d"]
                t = ((p2[0] - p1[0]) * v[1] - (p2[1] - p1[1]) * v[0]) / den
                m = p1 + u * t
                if np.linalg.norm(m - p[[0, 2]]) < 3 * max(e["d"], o["d"]):
                    q = m
        A, B, C = e["plane"]
        y = A * q[0] + B * q[1] + C
        if len(others) == 1:                                   # joined strips share one tip height: planes that differ by a few cm would step the fascia
            Ao, Bo, Co = others[0]["plane"]
            y = (y + Ao * q[0] + Bo * q[1] + Co) / 2 if abs(y - (Ao * q[0] + Bo * q[1] + Co)) < 0.5 else y
        return [round(float(q[0]), 3), round(float(y), 3), round(float(q[1]), 3)]
    return [{"si": e["si"], "a": e["a"].round(3).tolist(), "b": e["b"].round(3).tolist(), "a2": corner(e, "a"), "b2": corner(e, "b"),
             "n": e["n"].round(3).tolist(), "d": round(e["d"], 2), "measured": me if e["eave"] else mv, "eave": e["eave"]} for e in E]


def _lab(a):
    """sRGB 0..255 (h, w, 3) -> CIE Lab (D65)."""
    c = a / 255.0
    c = np.where(c > 0.04045, ((c + 0.055) / 1.055) ** 2.4, c / 12.92)
    xyz = c @ np.array([[0.4124, 0.2126, 0.0193], [0.3576, 0.7152, 0.1192], [0.1805, 0.0722, 0.9505]], np.float32) / np.array([0.9505, 1.0, 1.089], np.float32)
    f = np.where(xyz > 0.008856, np.cbrt(xyz), 7.787 * xyz + 16 / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)


def trees(hts_lod, mask, gx, gz, SX, SZ, foot, px, reach=35, limit=50):
    """Tree crowns: local height maxima > 3 m outside buildings; crown radius from the canopy pixels nearest to each peak."""
    canopy = (mask == 0) & (hts_lod > 2.5)
    near_bld = ndimage.binary_dilation(mask > 0, iterations=max(1, int(round(1.0 / px))))
    canopy &= ~near_bld
    mx = ndimage.maximum_filter(np.where(canopy, hts_lod, 0), size=max(3, int(round(3.0 / px))))
    pk = canopy & (hts_lod >= mx) & (hts_lod > 3.0)
    ys, xs = np.nonzero(pk)
    if not len(ys):
        return []
    P = np.c_[gx[ys, xs] - SX, gz[ys, xs] - SZ]
    keep = np.hypot(P[:, 0], P[:, 1]) < reach
    if foot is not None:
        keep &= ~contains_xy(foot.buffer(1.0), P[:, 0], P[:, 1])
    ys, xs, P = ys[keep], xs[keep], P[keep]
    order = np.argsort(-hts_lod[ys, xs])[:limit]
    ys, xs, P = ys[order], xs[order], P[order]
    if not len(P):
        return []
    cy, cx = np.nonzero(canopy)
    C = np.c_[gx[cy, cx] - SX, gz[cy, cx] - SZ]
    d, owner = cKDTree(P).query(C, distance_upper_bound=7.0)
    cnt = np.bincount(owner[np.isfinite(d)], minlength=len(P))
    out = []
    for t in range(len(P)):
        r = float(np.clip(math.sqrt(cnt[t] * px * px / math.pi), 1.0, 6.5))
        out.append({"x": round(float(P[t, 0]), 2), "z": round(float(P[t, 1]), 2), "h": round(float(hts_lod[ys[t], xs[t]]), 1), "r": round(r, 1)})
    return out


def panels(faces, obstacles, setback=SETBACK, clear=CLEAR):
    """PV layout per usable face (not north-facing, pitch < 60°, >= 6 m²): portrait or landscape, whichever fits more.
    -> {si: {"n": count, "orient": .., "quads": [[[x,y,z] x4], ...]}}; quads lifted 0.12 m off the roof plane."""
    out = {}
    for f in faces:
        if f["pitch"] >= 60 or (f["az"] is not None and math.cos((f["az"] - 180) * RAD) < -0.17):
            continue
        cosp = math.cos(f["pitch"] * RAD)
        U, D = f["U"], f["D"]
        M = [U[0], U[1], -D[0] / cosp, -D[1] / cosp, 0, 0]       # (x, z) -> (u along the eave, s upslope in the roof plane)
        free = affine_transform(f["poly"], M).buffer(-setback, join_style=2)
        if free.is_empty or free.area < 6:
            continue
        blocks = [affine_transform(Polygon(o["corners"]), M).buffer(clear, join_style=2) for o in obstacles if o["si"] == f["si"]]
        if blocks:
            free = free.difference(unary_union(blocks))
        best = []
        for pw, ph, orient in ((PANEL_W, PANEL_H, "portrait"), (PANEL_H, PANEL_W, "landscape")):
            u0, s0, u1, s1 = free.bounds
            got, s = [], s0                                  # rows from the eave up; in each row pack greedily in 5 cm steps
            while s + ph <= s1 + 1e-9:
                u = u0
                while u + pw <= u1 + 1e-9:
                    if free.covers(box(u, s, u + pw, s + ph)):
                        got.append((u, s, pw, ph))
                        u += pw + PANEL_GAP
                    else:
                        u += 0.05
                s += ph + PANEL_GAP
            if len(got) > len(best[0] if best else []):
                best = (got, orient)
        if not best or not best[0]:
            continue
        a, b, c = f["plane"]
        n = np.array([-a, 1.0, -b])
        n /= np.linalg.norm(n)

        def P(u, s):
            h = -s * cosp
            x, z = u * U[0] + h * D[0], u * U[1] + h * D[1]
            return [round(x + n[0] * 0.12, 3), round(a * x + b * z + c + n[1] * 0.12, 3), round(z + n[2] * 0.12, 3)]
        out[f["si"]] = {"n": len(best[0]), "orient": best[1], "quads": [[P(u, s), P(u + pw, s), P(u + pw, s + ph), P(u, s + ph)] for u, s, pw, ph in best[0]]}
    return out


def dims(tb, faces, center, L):
    """Footprint edges (>= 1.5 m) with length, eave and ridge height, per face eave length and rafter length."""
    kx, ky = _frame(center)
    gz = L["ground_z"]
    gr = [s for s in tb["surfaces"] if s["t"] == "ground"]
    edges = []
    foot = None
    if gr:
        polys = [Polygon([((p[0] - center[1]) * kx, -(p[1] - center[0]) * ky) for p in s["rings"][0]]).buffer(0) for s in gr]
        foot = unary_union(polys)
        if foot.geom_type == "MultiPolygon":
            foot = max(foot.geoms, key=lambda g: g.area)
        ring = list(foot.simplify(0.05).exterior.coords)
        for (x0, z0), (x1, z1) in zip(ring, ring[1:]):
            d = math.hypot(x1 - x0, z1 - z0)
            if d >= 1.5:
                edges.append({"a": [round(x0, 3), round(z0, 3)], "b": [round(x1, 3), round(z1, 3)], "m": round(d, 2)})
    ys = np.concatenate([f["ring"][:, 1] for f in faces]) if faces else np.array([0.0])
    pitched = [f["ring"][:, 1].min() for f in faces if f["az"] is not None]
    eave_y = min(pitched) if pitched else float(ys.min())       # eave of the pitched roof, not of a low flat annex
    per = {}
    for f in faces:
        r, cosp = f["ring"], math.cos(f["pitch"] * RAD)
        lo = r[:, 1].min()
        eave = sum(math.hypot(*(r[i + 1, [0, 2]] - r[i, [0, 2]])) for i in range(len(r) - 1) if r[i, 1] < lo + 0.15 and r[i + 1, 1] < lo + 0.15)
        w = r[:, [0, 2]] @ f["D"]
        per[f["si"]] = {"eave_m": round(eave, 2) if f["az"] is not None and eave > 0 else None, "rafter_m": round((w.max() - w.min()) / cosp, 2) if f["az"] is not None else None}
    return {"edges": edges, "eave_y": round(float(eave_y), 2), "ridge_y": round(float(ys.max()), 2), "faces": per}, foot


def landcover(rgb, hts, mask, px, W, H):
    """What the ground looks like around the house, for the clean 3D model: smooth weights of paved / soil+gravel / water (lawn = the rest) from the aerial
    colours, plus the median colour of paving and soil (measured palette, stylised surface; lawn stays a clean green, the aerial image is blue in shade).
    Tree crowns count as lawn: the trees are drawn as objects. -> {"w", "h", "png" (RGBA = paved, soil, water weights, 255 opaque), "paved": [r,g,b], "soil": ..}."""
    a = np.asarray(rgb.resize((W, H), Image.BOX), dtype=np.float32)
    lab = _lab(a)
    L, A, B = lab[..., 0], lab[..., 1], lab[..., 2]
    chroma = np.hypot(A, B)
    veg = (A < -5) | ((a[..., 1] > a[..., 0] * 1.04) & (a[..., 1] > a[..., 2] * 1.12))      # green
    canopy = (mask == 0) & (hts > 2.0)
    water = (B < -18) & (chroma > 20) & (L > 45) & ~veg                                     # pools and ponds are bright cyan, shaded asphalt is only dull blue
    paved = ~veg & ~water & (chroma < 9) & (L > 30)                                         # grey: asphalt, concrete, paving
    soil = ~veg & ~water & ~paved & (B > 8) & (L > 25)                                      # brown / beige: gravel, soil, sand
    ok = (mask == 0) & ~canopy                                                              # only open ground tells the palette
    cls = np.zeros(L.shape, np.uint8)
    cls[paved], cls[soil], cls[water] = 1, 2, 3
    cls[canopy | (mask > 0)] = 0
    cls = ndimage.median_filter(cls, size=3)
    w = [ndimage.gaussian_filter((cls == k).astype(np.float32), 0.9) for k in (1, 2, 3)]
    def pal(m, default):
        m = m & ok & (L > 22)
        return [int(v) for v in np.median(a[m], axis=0)] if m.sum() >= 25 else default
    rgba = np.dstack([*(np.clip(c * 255, 0, 255) for c in w), np.full(L.shape, 255.0)]).astype(np.uint8)
    buf = io.BytesIO()
    Image.fromarray(rgba, "RGBA").save(buf, "PNG", optimize=True)
    return {"w": W, "h": H, "png": "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode(),
            "paved": pal(cls == 1, [165, 163, 158]), "soil": pal(cls == 2, [150, 130, 100])}


def tree_tones(T, rgb, px, SX, SZ, W, H):
    """Per tree: crown colour from the aerial image (median around the peak) and conifer / broadleaf from crown shape and colour."""
    a = np.asarray(rgb.resize((W, H), Image.BOX))
    for t in T:
        i, j = (t["x"] + SX) / px + (W - 1) / 2, (t["z"] + SZ) / px + (H - 1) / 2
        r = max(1, int(round(t["r"] * 0.5 / px)))
        sl = a[max(0, int(j) - r):int(j) + r + 1, max(0, int(i) - r):int(i) + r + 1].reshape(-1, 3)
        t["tone"] = [int(v) for v in np.median(sl, axis=0)] if len(sl) >= 4 else None
        g = t["tone"]                                          # narrow, tall and green-dominant: spruce / fir; a purple or red crown is a broadleaf
        t["conifer"] = bool(g and t["h"] > 8 and t["r"] < 0.2 * t["h"] and g[1] > g[0] and g[1] >= g[2] - 6)
    return T


def build(m, L):
    """raw model3d + lod2_3d -> everything the viewer draws beyond the LoD2 shell (see module doc)."""
    center = m["center"]
    W, H, px = m["w"], m["h"], m["pixel_m"]
    tb, faces = faces_of(L, center)
    if not faces:
        return None
    gx, gz = _grid(W, H, px)
    hts = (_b64(m["heights_b64"], "<i2") / 100).reshape(H, W)
    mask = _b64(m["mask_b64"], np.uint8).reshape(H, W)
    lod0, fidx0 = _raster(faces, gx, gz)
    dx, dy, bias = align(hts, mask, lod0, px)
    SX, SZ = dx * px, dy * px
    lod, fidx = np.roll(np.roll(lod0, dy, 0), dx, 1), np.roll(np.roll(fidx0, dy, 0), dx, 1)
    hts_lod = hts - bias                                          # DSM heights in the LoD2 frame
    res = hts_lod - lod
    interior = ndimage.binary_erosion(np.isfinite(lod), iterations=2)   # >= 0.5 m inside the outline: edges are alignment noise
    obst = raised(res, lod, fidx, interior, gx, gz, faces, px, SX, SZ, hts_lod, mask)
    opens = openings(res, lod, fidx, interior, gx, gz, faces, px, SX, SZ, hts_lod)
    ew, eh = W * px, H * px
    rgb = Image.open(io.BytesIO(base64.b64decode(m["rgb"].split(",", 1)[1]))).convert("RGB")
    obst += flush(rgb, faces, ew, eh, SX, SZ, [o["corners"] for o in obst], res, (gx, gz))
    dm, foot = dims(tb, faces, center, L)
    ohs = overhangs(faces, mask, hts_lod, px, SX, SZ, W, H)
    pv = panels(faces, obst + opens)
    try:                                                          # looks only: a failure here never costs the measured roof objects
        ground = landcover(rgb, hts_lod, mask, px, W, H)
    except Exception:  # noqa: BLE001
        ground = None
    return {"shift": [round(SX, 2), round(SZ, 2)], "bias": round(bias, 2), "obstacles": obst, "openings": opens,
            "trees": tree_tones(trees(hts_lod, mask, gx, gz, SX, SZ, foot, px), rgb, px, SX, SZ, W, H), "panels": pv, "dims": dm, "overhangs": ohs,
            "ground": ground, "faces": {f["si"]: {"color": _face_color(rgb, f, ew, eh, SX, SZ)} for f in faces}}


def _face_color(rgb, f, ew, eh, SX, SZ):
    """Median covering colour of a face in the photo (for the clean model's roof tint)."""
    a = np.asarray(rgb)
    rh, rw = a.shape[:2]
    inner = f["poly"].buffer(-0.4)
    if inner.is_empty:
        return None
    x0, z0, x1, z1 = inner.bounds
    xs, zs = np.meshgrid(np.linspace(x0, x1, 24), np.linspace(z0, z1, 24))
    ok = contains_xy(inner, xs, zs)
    if ok.sum() < 8:
        return None
    iu = np.clip(((xs[ok] + SX) / ew + 0.5) * rw, 0, rw - 1).astype(int)
    iv = np.clip(((zs[ok] + SZ) / eh + 0.5) * rh, 0, rh - 1).astype(int)
    return [int(v) for v in np.median(a[iv, iu], axis=0)]
