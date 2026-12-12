"""3D building view from free, keyless services (stand-in for Google 3D Tiles / Solar API until we have a key).

- Geocoding: OpenStreetMap Nominatim (1 request/s policy -> cached, generic User-Agent)
- 3D map: MapLibre GL JS + OpenFreeMap 'liberty' style (OSM buildings extruded in 3D), no key
- Solar yield: EU JRC PVGIS PVcalc (free), using the checklist's roof pitch / orientation / system size
The checklist drives everything: the house is highlighted in its status colour, the popup shows roof pitch, tile
type, asbestos/roof flags and the PVGIS estimate (labelled as estimate)."""
from __future__ import annotations

import functools
import html
import json
import re

import httpx

UA = {"User-Agent": "site-visit-copilot-hackathon-demo/0.1"}
ORIENTATION = {"south": [0], "east-west": [-90, 90], "east": [-90], "west": [90], "south-east": [-45],
               "south-west": [45], "north": [180]}   # PVGIS aspect: 0 = south, -90 = east, 90 = west


@functools.lru_cache(maxsize=64)
def geocode(address: str) -> tuple[float, float, str] | None:
    r = httpx.get("https://nominatim.openstreetmap.org/search", headers=UA, timeout=20,
                  params={"q": address, "format": "json", "limit": 1})
    r.raise_for_status()
    hits = r.json()
    return (float(hits[0]["lat"]), float(hits[0]["lon"]), hits[0]["display_name"]) if hits else None


def pitch_degrees(value) -> float | None:
    m = re.search(r"(\d+(?:\.\d+)?)", str(value or ""))
    return float(m.group(1)) if m else None


def kwp_from_size(value) -> float | None:
    """'10-15 kWp' -> 12.5, '< 5 kWp' -> 4, '5-7 kWp' -> 6; 'As much as possible' -> None (unknown)."""
    nums = [float(n) for n in re.findall(r"\d+(?:\.\d+)?", str(value or ""))]
    if not nums:
        return None
    return 4.0 if "<" in str(value) else sum(nums) / len(nums)


@functools.lru_cache(maxsize=64)
def pvgis_yield(lat: float, lon: float, kwp: float, tilt: float, orientation: str = "south") -> float | None:
    """Annual kWh for kwp split evenly over the orientation's roof faces (estimate, PVGIS default 14 % losses)."""
    aspects = ORIENTATION.get(orientation, [0])
    total = 0.0
    for a in aspects:
        r = httpx.get("https://re.jrc.ec.europa.eu/api/v5_3/PVcalc", timeout=60,
                      params={"lat": lat, "lon": lon, "peakpower": kwp / len(aspects), "loss": 14,
                              "angle": tilt, "aspect": a, "outputformat": "json"})
        if r.status_code != 200:
            return None
        total += r.json()["outputs"]["totals"]["fixed"]["E_y"]
    return round(total)


STATUS_COLOUR = {"filled": "#2e9e5b", "needs_human": "#e0b100", "conflict": "#e8743b", "missing": "#9aa0a6",
                 "danger": "#d93025"}


def map_html(lat: float, lon: float, title: str, facts: list[tuple[str, str]], colour: str,
             height: int = 460) -> str:
    """MapLibre 3D scene; the building under (lat, lon) is re-drawn in `colour` with a popup of facts."""
    rows = "".join(f"<tr><td>{html.escape(k)}</td><td><b>{html.escape(v)}</b></td></tr>" for k, v in facts)
    popup = f"<div style='font:12px sans-serif'><b>{html.escape(title)}</b><table>{rows}</table></div>"
    return f"""
<link href="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.css" rel="stylesheet"/>
<script src="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js"></script>
<div id="map" style="height:{height}px;border-radius:10px"></div>
<script>
const map = new maplibregl.Map({{container: 'map', style: 'https://tiles.openfreemap.org/styles/liberty',
  center: [{lon}, {lat}], zoom: 18, pitch: 62, bearing: -25, antialias: true}});
map.addControl(new maplibregl.NavigationControl());
map.on('load', () => {{
  const pt = map.project([{lon}, {lat}]);
  const hit = map.queryRenderedFeatures([[pt.x-6, pt.y-6], [pt.x+6, pt.y+6]], {{layers: ['building-3d']}})[0];
  if (hit && hit.id !== undefined) {{
    map.addLayer({{id: 'site-building', type: 'fill-extrusion', source: 'openmaptiles', 'source-layer': 'building',
      filter: ['==', ['id'], hit.id],
      paint: {{'fill-extrusion-color': '{colour}', 'fill-extrusion-opacity': 0.95,
               'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 8],
               'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0]}}}});
  }}
  new maplibregl.Marker({{color: '{colour}'}}).setLngLat([{lon}, {lat}])
    .setPopup(new maplibregl.Popup({{offset: 24, maxWidth: '320px'}}).setHTML({json.dumps(popup)}))
    .addTo(map).togglePopup();
  let b = -25; setInterval(() => {{ if (!map.isMoving()) map.rotateTo((b += 20) % 360, {{duration: 6000}}); }}, 6500);
}});
</script>"""


def house_url(facts, pitch: float | None, kwp: float | None, status: str, asbestos: bool, mode: str = "") -> str:
    """URL of the data-driven 3D house (app/static/house3d.html). facts: voice.building.BuildingFacts or None."""
    from urllib.parse import urlencode

    def val(name):
        f = getattr(facts, name, None) if facts else None
        return getattr(f, "value", None) if f is not None else None

    def flag(name):
        f = getattr(facts, name, None) if facts else None
        return 1 if f is not None and f.present else 0

    orient = getattr(facts, "roof_orientation", "unknown") if facts else "unknown"
    kwp = kwp or 10.0
    params = {"pitch": pitch or 30, "orient": "ew" if orient == "east-west" else "ns", "kwp": round(kwp, 1),
              "panels": max(2, round(kwp * 1000 / 450)), "floors": int(val("floors_above_ground") or 2),
              "dormers": flag("dormers"), "skylight": flag("skylight"), "antenna": flag("antenna"),
              "asbestos": int(asbestos), "status": status, "nd": val("neighbour_distance_m") or "",
              "door_w": val("passage_door_width_cm") or "", "door_h": val("passage_door_height_cm") or "",
              "ceiling": val("room_ceiling_height_m") or "", "tank": val("tank_required_height_m") or "", "mode": mode}
    return "/app/static/house3d.html?" + urlencode(params)


def map_url(lat: float, lon: float, title: str, facts: list[tuple[str, str]], colour: str) -> str:
    """URL of the static 3D page (app/static/map3d.html, needs server.enableStaticServing)."""
    from urllib.parse import urlencode
    return "/app/static/map3d.html?" + urlencode({"lat": lat, "lon": lon, "colour": colour, "title": title,
                                                  "facts": json.dumps(facts)})
