"""Finding up to three genuinely different truck routes.

The routing engine is asked for alternates first. It often returns fewer than
requested (one route is common on corridors with a single sensible highway).
In that case we ask for real routes forced through a point offset to either
side of the main route. Each candidate is still a route computed by the
engine; it is kept only if it is clearly different from the routes we already
have, not an absurd detour, and doesn't double back on itself. If three
distinct routes don't exist, we return what we found and say so.
"""

from __future__ import annotations

import logging
from collections.abc import Iterator
from dataclasses import dataclass, field
from itertools import islice
from typing import Literal

from trips.domain.geo import (
    ProximityIndex,
    backtrack_share,
    cumulative_distances,
    destination_point,
    initial_bearing_degrees,
    interpolate_at_distance,
    overlap_ratio,
)
from trips.domain.types import LatLng
from trips.errors import NoRouteFound, ProviderError
from trips.providers.routing.base import ProviderRoute, RoutingProvider

logger = logging.getLogger(__name__)

TARGET_ROUTE_COUNT = 3
PROVIDER_ALTERNATES = TARGET_ROUTE_COUNT - 1

# A candidate sharing at least this much of its length with an accepted route
# (within OVERLAP_TOLERANCE_MILES) counts as a duplicate.
MAX_OVERLAP = 0.80
OVERLAP_TOLERANCE_MILES = 0.25

# Detour plausibility relative to the primary route. A detour may be much
# slower (e.g. a mountain road instead of the interstate): the ranking puts
# weather first, so a slower but drier route is a legitimate option.
MAX_DURATION_RATIO = 1.8
MAX_DISTANCE_RATIO = 1.8

# Forcing a route through a via point next to the main road can produce an
# out-and-back spur; a detour that retraces more than this share is rejected.
MAX_BACKTRACK_SHARE = 0.02

# Via points sit perpendicular to the route, at a fraction of its length and
# on alternating sides. Near offsets are tried first; on many corridors they
# rejoin the main road too soon to count as different, so a wider ring follows.
# Each ring is (share of route length, min miles, max miles). Long trips cap
# the offset because the public server limits via routes to 1,500 km.
DETOUR_CANDIDATES = ((0.5, 90), (0.5, -90), (0.3, -90), (0.7, 90), (0.3, 90), (0.7, -90))
DETOUR_OFFSET_RINGS = ((0.15, 10.0, 80.0), (0.30, 20.0, 120.0))
# Each attempt is one routing request (at most 1/s on the public server).
MAX_DETOUR_ATTEMPTS = 8

RouteSource = Literal["provider", "detour"]


@dataclass(frozen=True)
class FoundRoute:
    route: ProviderRoute
    source: RouteSource


@dataclass
class RouteSearchResult:
    routes: list[FoundRoute]
    notices: list[str] = field(default_factory=list)


def detour_via_points(primary: ProviderRoute) -> Iterator[LatLng]:
    """Via points ring by ring, alternating sides, so early candidates differ the most."""
    points = primary.points
    cumulative = cumulative_distances(points)
    total = cumulative[-1]
    for share, min_miles, max_miles in DETOUR_OFFSET_RINGS:
        offset = min(max_miles, max(min_miles, total * share))
        for fraction, turn in DETOUR_CANDIDATES:
            anchor = interpolate_at_distance(points, cumulative, total * fraction)
            ahead = interpolate_at_distance(points, cumulative, min(total, total * fraction + 1.0))
            heading = initial_bearing_degrees(anchor, ahead)
            yield destination_point(anchor, heading + turn, offset)


def find_routes(
    provider: RoutingProvider,
    origin: LatLng,
    destination: LatLng,
    vehicle_weight_tonnes: float,
) -> RouteSearchResult:
    """Raises NoRouteFound if no route exists, or a ProviderError if the primary request fails."""
    candidates = provider.routes(
        origin, destination, vehicle_weight_tonnes=vehicle_weight_tonnes, alternates=PROVIDER_ALTERNATES
    )
    if not candidates:
        raise NoRouteFound("No drivable truck route was found between these locations.")

    result = RouteSearchResult(routes=[])
    index = ProximityIndex(OVERLAP_TOLERANCE_MILES)

    def accept(route: ProviderRoute, source: RouteSource) -> bool:
        if result.routes and overlap_ratio(route.points, index) >= MAX_OVERLAP:
            return False
        result.routes.append(FoundRoute(route, source))
        index.add_line(route.points)
        return True

    for route in candidates[:TARGET_ROUTE_COUNT]:
        accept(route, "provider")

    primary = result.routes[0].route
    for via in islice(detour_via_points(primary), MAX_DETOUR_ATTEMPTS):
        if len(result.routes) >= TARGET_ROUTE_COUNT:
            break
        try:
            detours = provider.routes(origin, destination, vehicle_weight_tonnes=vehicle_weight_tonnes, via=via)
        except NoRouteFound:
            continue  # e.g. the via point fell in a lake or a roadless area
        except ProviderError as exc:
            logger.info("Stopped searching for detour alternatives: %s", exc.message)
            result.notices.append(
                "Some alternative routes could not be generated because the routing service was busy."
            )
            break
        if not detours:
            continue
        detour = detours[0]
        too_slow = detour.duration_seconds > primary.duration_seconds * MAX_DURATION_RATIO
        too_long = detour.distance_miles > primary.distance_miles * MAX_DISTANCE_RATIO
        if too_slow or too_long or backtrack_share(detour.points) > MAX_BACKTRACK_SHARE:
            continue
        accept(detour, "detour")

    if len(result.routes) < TARGET_ROUTE_COUNT:
        count = len(result.routes)
        result.notices.append(
            f"Only {count} distinct truck route{'s' if count != 1 else ''} found between these locations; "
            "no other reasonable alternatives exist."
        )
    return result
