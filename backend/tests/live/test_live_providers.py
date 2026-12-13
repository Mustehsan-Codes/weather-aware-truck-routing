"""Real calls to Valhalla, Open-Meteo and Photon. Opt-in: `pytest -m live`.

Kept out of CI so the shared public services aren't hit on every push.
"""

from datetime import datetime, timedelta, timezone

import pytest
from django.core.cache import cache

from trips.api import providers
from trips.domain.types import LatLng
from trips.services.trip_planner import PlanRequest

pytestmark = pytest.mark.live

PAIRS = [
    ("Dallas, TX", LatLng(32.7767, -96.7970), "Houston, TX", LatLng(29.7604, -95.3698)),
    ("Chicago, IL", LatLng(41.8781, -87.6298), "Denver, CO", LatLng(39.7392, -104.9903)),
    ("Los Angeles, CA", LatLng(34.0522, -118.2437), "San Francisco, CA", LatLng(37.7749, -122.4194)),
]


@pytest.mark.parametrize(("origin_label", "origin", "destination_label", "destination"), PAIRS)
def test_real_trip_plan(origin_label, origin, destination_label, destination):
    cache.clear()
    departure = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0) + timedelta(hours=2)
    request = PlanRequest(origin, origin_label, destination, destination_label, departure, 38_000, 50)
    plan = providers.get_trip_planner().plan(request)
    assert 1 <= len(plan.routes) <= 3
    for route in plan.routes:
        assert route.provider_route.distance_miles > 100
        assert route.checkpoints[0].eta == departure
        assert route.eta_method == "maneuver"
        known = [c for c in route.checkpoints if c.weather is not None]
        assert len(known) == len(route.checkpoints), [c.missing_reason for c in route.checkpoints]
    assert plan.recommendation.route_id is not None or plan.recommendation.status.value in {
        "no_safe_route",
        "insufficient_data",
    }
    print(  # shown with -s for manual verification
        origin_label,
        "->",
        destination_label,
        [(r.name, r.source, round(r.provider_route.distance_miles), r.status.value) for r in plan.routes],
        plan.recommendation.status.value,
        plan.recommendation.route_id,
        [n.code for n in plan.notices],
    )


def test_real_place_search():
    cache.clear()
    results = providers.get_geocoder().search("Oklahoma City")
    assert results and "Oklahoma" in results[0].label
