from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol

from trips.domain.eta import ManeuverTiming
from trips.domain.types import LatLng


@dataclass(frozen=True, slots=True)
class ProviderRoute:
    """A drivable route as returned by a routing provider, in our own types."""

    points: tuple[LatLng, ...]
    distance_miles: float
    duration_seconds: float
    maneuvers: tuple[ManeuverTiming, ...]
    road_names: tuple[str, ...]  # main roads, longest first


class RoutingProvider(Protocol):
    def routes(
        self,
        origin: LatLng,
        destination: LatLng,
        *,
        vehicle_weight_tonnes: float,
        alternates: int = 0,
        via: LatLng | None = None,
    ) -> list[ProviderRoute]:
        """Routes from origin to destination, best first. Raises NoRouteFound or a ProviderError."""
        ...
