import pytest

from tests.fakes import FakeRouting, make_route
from trips.domain.types import LatLng
from trips.errors import NoRouteFound, RoutingUnavailable
from trips.services.alternatives import detour_via_points, find_routes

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
    slow_south = make_route(A, SOUTH, B, mph=25)  # > 1.5x the primary duration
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


def test_via_points_alternate_sides_of_the_route():
    vias = list(detour_via_points(direct))
    assert len(vias) == 4
    sides = [v.lat > 35.0 for v in vias]  # route runs due east along lat 35
    assert sides[0] != sides[1]
    assert sides[2] != sides[3]
    assert sides[0] != sides[2]  # same position as the first, other side


def test_detour_that_doubles_back_is_rejected():
    mid = LatLng(35.0, -98.5)
    spur = make_route(A, mid, LatLng(35.2, -98.5), mid, B)  # out-and-back to the via point
    routing = FakeRouting([direct], detours=[spur, north, south])
    result = search(routing)
    assert [r.route for r in result.routes] == [direct, north, south]
