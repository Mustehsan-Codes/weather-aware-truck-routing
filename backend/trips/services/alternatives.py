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

# Detour plausibility relative to the primary route.
MAX_DURATION_RATIO = 1.5
MAX_DISTANCE_RATIO = 1.6

# Forcing a route through a via point next to the main road can produce an
# out-and-back spur; a detour that retraces more than this share is rejected.
MAX_BACKTRACK_SHARE = 0.02

# Via points: perpendicular to the route at these fractions of its length,
# offset by a share of the route length (clamped).
DETOUR_POSITIONS = (0.4, 0.6)
DETOUR_OFFSET_SHARE = 0.15
DETOUR_OFFSET_MIN_MILES = 10.0
DETOUR_OFFSET_MAX_MILES = 80.0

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
    """Via points alternating sides of the route, so early candidates differ the most."""
    points = primary.points
    cumulative = cumulative_distances(points)
    total = cumulative[-1]
    offset = min(DETOUR_OFFSET_MAX_MILES, max(DETOUR_OFFSET_MIN_MILES, total * DETOUR_OFFSET_SHARE))
    sides = (
        (DETOUR_POSITIONS[0], 90),
        (DETOUR_POSITIONS[1], -90),
        (DETOUR_POSITIONS[0], -90),
        (DETOUR_POSITIONS[1], 90),
    )
    for fraction, turn in sides:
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
    for via in detour_via_points(primary):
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
