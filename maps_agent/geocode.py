"""Google Geocoding: normalise the address -> lat/lng, postcode, municipality. Fills no item, it is the basis for all modules."""
import math
from dataclasses import dataclass

from . import config

URL = "https://maps.googleapis.com/maps/api/geocode/json"
LICENSE = "Geocoding: Google Maps Platform, Nutzungsbedingungen von Google"


@dataclass(frozen=True)
class Geo:
    lat: float
    lng: float
    formatted: str
    plz: str
    city: str
    state: str
    street: str
    number: str
    precise: bool  # ROOFTOP = building hit; otherwise a neighbouring building may be meant
    hint: tuple = None  # (south, west, north, east) of the roof per Solar API: the building that was actually analysed

    def view_bbox(self, margin_m=8, min_m=36):
        """Image extent (south, west, north, east) around the building, for the aerial image and the map."""
        kx, ky = 111320 * math.cos(math.radians(self.lat)), 110540
        s, w, n, e = self.hint or (self.lat, self.lng, self.lat, self.lng)
        cy, cx = (s + n) / 2, (w + e) / 2
        hy = max((n - s) * ky / 2 + margin_m, min_m / 2)
        hx = max((e - w) * kx / 2 + margin_m, min_m / 2)
        return (cy - hy / ky, cx - hx / kx, cy + hy / ky, cx + hx / kx)

    @property
    def in_bavaria(self):
        return self.state == "Bayern"


async def fetch(client, address):
    key = config.require_key("GOOGLE_MAPS_API_KEY")
    r = await client.get(URL, params={"address": address, "region": "de", "language": "de",
                                      "components": "country:DE", "key": key})
    d = r.json()
    if d["status"] == "ZERO_RESULTS":
        return None
    if d["status"] != "OK":
        raise RuntimeError(f"Geocoding {d['status']}: {d.get('error_message', '')}")
    return d["results"][0]


def parse(res):
    comp = {t: c["long_name"] for c in res["address_components"] for t in c["types"]}
    loc = res["geometry"]["location"]
    return Geo(
        lat=loc["lat"], lng=loc["lng"], formatted=res["formatted_address"],
        plz=comp.get("postal_code", ""),
        city=comp.get("locality") or comp.get("postal_town") or comp.get("administrative_area_level_3", ""),
        state=comp.get("administrative_area_level_1", ""),
        street=comp.get("route", ""), number=comp.get("street_number", ""),
        precise=res["geometry"].get("location_type") == "ROOFTOP" and not res.get("partial_match"),
    )
