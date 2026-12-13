import pytest

from tests.fakes import FakeRouting, make_route
from trips.domain.geo import haversine_miles
from trips.domain.types import LatLng
from trips.errors import NoRouteFound, RoutingUnavailable
from trips.services.alternatives import MAX_DETOUR_ATTEMPTS, detour_via_points, find_routes

A, B = LatLng(35.0, -100.0), LatLng(35.0, -97.0)  # ~170 mi east-west
NORTH, SOUTH = LatLng(35.6, -98.5), LatLng(34.4, -98.5)

direct = make_route(A, B)
north = make_route(A, NORTH, B)
south = make_route(A, SOUTH, B)


def search(routing):
    return find_routes(routing, A, B, 29.48)


def test_three_provider_routes_need_no_detour_requests():
    routing = FakeRouting([direct, north, south])
    result = search(routing)
    assert [r.source for r in result.routes] == ["provider"] * 3
    assert routing.calls == [None]
    assert result.notices == []


def test_one_provider_route_is_completed_with_real_detours():
    routing = FakeRouting([direct], detours=[north, south])
    result = search(routing)
    assert [r.source for r in result.routes] == ["provider", "detour", "detour"]
    assert len(routing.calls) == 3


def test_two_provider_routes_need_one_detour():
    routing = FakeRouting([direct, north], detours=[south])
    result = search(routing)
    assert [r.source for r in result.routes] == ["provider", "provider", "detour"]


def test_duplicate_and_implausible_detours_are_rejected_with_a_notice():
    slow_south = make_route(A, SOUTH, B, mph=25)  # > 1.8x the primary duration
    routing = FakeRouting([direct], detours=[direct, slow_south, direct, direct])
    result = search(routing)
    assert len(result.routes) == 1
    assert result.notices == [
        "Only 1 distinct truck route found between these locations; no other reasonable alternatives exist."
    ]


def test_duplicate_provider_alternate_is_dropped():
    routing = FakeRouting([direct, direct], detours=[north])
    result = search(routing)
    assert [r.route for r in result.routes] == [direct, north]


def test_unroutable_via_point_is_skipped():
    routing = FakeRouting([direct], detours=[NoRouteFound("lake"), north, south])
    result = search(routing)
    assert len(result.routes) == 3


def test_provider_failure_during_detours_keeps_found_routes_and_explains():
    routing = FakeRouting([direct], detours=[north, RoutingUnavailable("down"), south])
    result = search(routing)
    assert len(result.routes) == 2
    assert "routing service was busy" in result.notices[0]
    assert len(routing.calls) == 3  # stopped after the failure


def test_no_route_at_all_raises():
    with pytest.raises(NoRouteFound):
        search(FakeRouting([]))


def test_via_points_alternate_sides_and_widen_after_the_first_ring():
    vias = list(detour_via_points(direct))
    assert len(vias) == 12
    north_side = [v.lat > 35.0 for v in vias]  # route runs due east along lat 35
    assert north_side[0] != north_side[1]
    assert north_side[2] != north_side[3]
    assert north_side[0] != north_side[2]
    route_line_distance = [haversine_miles(v, LatLng(35.0, v.lon)) for v in vias]
    assert min(route_line_distance[6:]) > max(route_line_distance[:6])  # second ring is wider


def test_detour_attempts_are_capped():
    routing = FakeRouting([direct], detours=[direct] * 20)  # every detour is a duplicate
    result = search(routing)
    assert len(result.routes) == 1
    assert len(routing.calls) == 1 + MAX_DETOUR_ATTEMPTS


def test_much_slower_detour_is_kept_up_to_the_limit():
    ratio = north.distance_miles / direct.distance_miles
    slower = make_route(A, NORTH, B, mph=60 * ratio / 1.7)  # 1.7x the primary duration
    too_slow = make_route(A, SOUTH, B, mph=60 * ratio / 1.9)  # 1.9x
    routing = FakeRouting([direct], detours=[slower, too_slow])
    result = search(routing)
    assert [r.route for r in result.routes] == [direct, slower]


def test_detour_that_doubles_back_is_rejected():
    mid = LatLng(35.0, -98.5)
    spur = make_route(A, mid, LatLng(35.2, -98.5), mid, B)  # out-and-back to the via point
    routing = FakeRouting([direct], detours=[spur, north, south])
    result = search(routing)
    assert [r.route for r in result.routes] == [direct, north, south]
