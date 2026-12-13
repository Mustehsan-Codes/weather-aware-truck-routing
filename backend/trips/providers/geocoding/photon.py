"""Place search for the origin/destination autocomplete (Photon by komoot, OSM data)."""

from __future__ import annotations

import hashlib
import logging
from dataclasses import dataclass
from typing import Any

from trips.errors import GeocodingUnavailable
from trips.providers.http import HttpClient, UpstreamHttpError
from trips.providers.rate_limit import SlotRateLimiter
from trips.providers.weather.open_meteo import Cache

logger = logging.getLogger(__name__)

CACHE_TTL_SECONDS = 24 * 60 * 60
MAX_RESULTS = 5


@dataclass(frozen=True, slots=True)
class Place:
    label: str
    lat: float
    lon: float


def _label(properties: dict[str, Any]) -> str:
    parts: list[str] = []
    for key in ("name", "city", "state", "country"):
        value = properties.get(key)
        if isinstance(value, str) and value and value not in parts:
            parts.append(value)
    return ", ".join(parts)


class PhotonGeocoder:
    def __init__(self, http: HttpClient, url: str, cache: Cache, limiter: SlotRateLimiter) -> None:
        self.http = http
        self.url = url
        self.cache = cache
        self.limiter = limiter

    def search(self, query: str) -> list[Place]:
        normalized = " ".join(query.split()).lower()
        # Hashed: user text may contain spaces or symbols that some cache backends reject.
        key = "photon:" + hashlib.sha256(normalized.encode()).hexdigest()
        cached = self.cache.get(key)
        if cached is not None:
            return list(cached)

        self.limiter.acquire()
        try:
            data = self.http.request_json(
                "GET",
                self.url,
                service="place search",
                unavailable_error=GeocodingUnavailable,
                params={"q": normalized, "limit": MAX_RESULTS * 2, "lang": "en"},
            )
        except UpstreamHttpError as exc:
            raise GeocodingUnavailable("Place search is unavailable right now.") from exc

        places: list[Place] = []
        seen: set[str] = set()
        for feature in data.get("features", []) if isinstance(data, dict) else []:
            try:
                lon, lat = feature["geometry"]["coordinates"][:2]
                label = _label(feature.get("properties") or {})
            except (KeyError, TypeError, ValueError):
                continue
            if not label or label in seen:
                continue
            seen.add(label)
            places.append(Place(label=label, lat=float(lat), lon=float(lon)))
            if len(places) == MAX_RESULTS:
                break

        self.cache.set(key, tuple(places), CACHE_TTL_SECONDS)
        return places
