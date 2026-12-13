"""Valhalla truck routing (public FOSSGIS server by default)."""

from __future__ import annotations

import logging
from collections import defaultdict
from typing import Any

from trips.domain.eta import ManeuverTiming
from trips.domain.geo import decode_polyline
from trips.domain.types import LatLng
from trips.errors import NoRouteFound, RoutingUnavailable
from trips.providers.http import HttpClient, UpstreamHttpError
from trips.providers.rate_limit import SlotRateLimiter
from trips.providers.routing.base import ProviderRoute

logger = logging.getLogger(__name__)

# Valhalla error codes meaning "no route for these locations", as opposed to a
# server or request-format problem: 154 is the server's distance limit (1,500 km
# for routes through a via point), the others mean no road connects them.
NO_ROUTE_ERROR_CODES = {154, 170, 171, 172, 442, 443}
SHAPE_PRECISION = 6


class ValhallaRoutingProvider:
    def __init__(self, http: HttpClient, url: str, limiter: SlotRateLimiter) -> None:
        self.http = http
        self.url = url
        self.limiter = limiter

    @staticmethod
    def build_request(
        origin: LatLng,
        destination: LatLng,
        *,
        vehicle_weight_tonnes: float,
        alternates: int,
        via: LatLng | None,
    ) -> dict[str, Any]:
        locations: list[dict[str, Any]] = [{"lat": origin.lat, "lon": origin.lon}]
        if via is not None:
            # "through": pass this point without creating a stop or a separate leg.
            locations.append({"lat": via.lat, "lon": via.lon, "type": "through"})
        locations.append({"lat": destination.lat, "lon": destination.lon})
        body: dict[str, Any] = {
            "locations": locations,
            "costing": "truck",
            "costing_options": {"truck": {"weight": vehicle_weight_tonnes}},
            "units": "miles",
            "directions_type": "maneuvers",
            "language": "en-US",
        }
        if alternates and via is None:  # Valhalla doesn't support alternates on multi-point routes
            body["alternates"] = alternates
        return body

    def routes(
        self,
        origin: LatLng,
        destination: LatLng,
        *,
        vehicle_weight_tonnes: float,
        alternates: int = 0,
        via: LatLng | None = None,
    ) -> list[ProviderRoute]:
        body = self.build_request(
            origin, destination, vehicle_weight_tonnes=vehicle_weight_tonnes, alternates=alternates, via=via
        )
        self.limiter.acquire()
        try:
            data = self.http.request_json(
                "POST", self.url, service="routing", unavailable_error=RoutingUnavailable, json_body=body
            )
        except UpstreamHttpError as exc:
            error_code = exc.payload.get("error_code") if isinstance(exc.payload, dict) else None
            if exc.status_code == 400 and error_code in NO_ROUTE_ERROR_CODES:
                raise NoRouteFound("No drivable truck route was found between these locations.") from exc
            logger.warning("Valhalla error %s (code %s)", exc.status_code, error_code)
            raise RoutingUnavailable("The routing service is unavailable right now.") from exc

        try:
            trips = [data["trip"]] + [alternate["trip"] for alternate in data.get("alternates", [])]
            return [self._parse_trip(trip) for trip in trips]
        except (KeyError, TypeError, IndexError, ValueError) as exc:
            logger.warning("Unexpected Valhalla response shape: %s", exc)
            raise RoutingUnavailable("The routing service returned an unexpected response.") from exc

    @staticmethod
    def _parse_trip(trip: dict[str, Any]) -> ProviderRoute:
        if trip.get("units") not in (None, "miles", "mi"):
            raise ValueError(f"unexpected units {trip.get('units')!r}")
        points: list[LatLng] = []
        maneuvers: list[ManeuverTiming] = []
        names_by_length: dict[str, float] = defaultdict(float)

        for leg in trip["legs"]:
            offset = max(0, len(points) - 1)  # legs share their joining point
            leg_points = decode_polyline(leg["shape"], SHAPE_PRECISION)
            points.extend(leg_points if not points else leg_points[1:])
            for maneuver in leg.get("maneuvers", []):
                maneuvers.append(
                    ManeuverTiming(
                        begin_shape_index=offset + int(maneuver["begin_shape_index"]),
                        end_shape_index=offset + int(maneuver["end_shape_index"]),
                        time_seconds=float(maneuver["time"]),
                    )
                )
                for name in maneuver.get("street_names", [])[:1]:
                    names_by_length[name] += float(maneuver.get("length", 0))

        if len(points) < 2:
            raise ValueError("route geometry has fewer than two points")
        summary = trip["summary"]
        road_names = tuple(sorted(names_by_length, key=names_by_length.__getitem__, reverse=True)[:3])
        return ProviderRoute(
            points=tuple(points),
            distance_miles=float(summary["length"]),
            duration_seconds=float(summary["time"]),
            maneuvers=tuple(maneuvers),
            road_names=road_names,
        )
