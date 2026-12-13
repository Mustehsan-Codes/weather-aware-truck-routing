import json

import pytest
import requests
import responses

from tests.conftest import load_fixture
from trips.domain.types import LatLng
from trips.errors import NoRouteFound, RoutingUnavailable, UpstreamTimeout
from trips.providers.routing.valhalla import ValhallaRoutingProvider

URL = "https://valhalla.test/route"
DALLAS, HOUSTON = LatLng(32.7767, -96.7970), LatLng(29.7604, -95.3698)


@pytest.fixture
def provider(http_client, no_wait_limiter):
    return ValhallaRoutingProvider(http_client, URL, no_wait_limiter)


def test_request_body_carries_truck_weight_without_adding_tare_again():
    body = ValhallaRoutingProvider.build_request(DALLAS, HOUSTON, vehicle_weight_tonnes=34.02, alternates=2, via=None)
    assert body["costing"] == "truck"
    assert body["costing_options"]["truck"]["weight"] == 34.02
    assert body["alternates"] == 2
    assert body["units"] == "miles"


def test_via_point_is_a_through_location_and_disables_alternates():
    via = LatLng(31.0, -96.5)
    body = ValhallaRoutingProvider.build_request(DALLAS, HOUSTON, vehicle_weight_tonnes=30, alternates=2, via=via)
    assert body["locations"][1] == {"lat": 31.0, "lon": -96.5, "type": "through"}
    assert "alternates" not in body


@pytest.mark.parametrize(
    ("fixture", "expected_routes"),
    [
        ("valhalla_dallas_houston.json", 1),
        ("valhalla_chicago_denver.json", 2),
        ("valhalla_losangeles_sanfrancisco.json", 3),
    ],
)
@responses.activate
def test_parses_recorded_real_responses(provider, fixture, expected_routes):
    responses.post(URL, json=load_fixture(fixture))
    routes = provider.routes(DALLAS, HOUSTON, vehicle_weight_tonnes=29.48, alternates=2)
    assert len(routes) == expected_routes
    for route in routes:
        assert len(route.points) > 100
        assert route.distance_miles > 0 and route.duration_seconds > 0
        assert route.maneuvers and route.maneuvers[-1].end_shape_index == len(route.points) - 1
        assert route.road_names
    sent = json.loads(responses.calls[0].request.body)
    assert sent["costing_options"]["truck"]["weight"] == 29.48


@responses.activate
def test_no_path_error_maps_to_no_route_found(provider):
    responses.post(URL, status=400, json={"error_code": 442, "error": "No path could be found for input"})
    with pytest.raises(NoRouteFound):
        provider.routes(DALLAS, HOUSTON, vehicle_weight_tonnes=30)


@responses.activate
def test_other_client_errors_are_not_reported_as_no_route(provider):
    responses.post(URL, status=400, json={"error_code": 100, "error": "Failed to parse json request"})
    with pytest.raises(RoutingUnavailable):
        provider.routes(DALLAS, HOUSTON, vehicle_weight_tonnes=30)


@responses.activate
def test_timeout_maps_to_upstream_timeout(provider):
    responses.post(URL, body=requests.Timeout("read timed out"))
    with pytest.raises(UpstreamTimeout):
        provider.routes(DALLAS, HOUSTON, vehicle_weight_tonnes=30)


@responses.activate
def test_malformed_payload_is_rejected(provider):
    responses.post(URL, json={"trip": {"legs": [{"shape": ""}]}})
    with pytest.raises(RoutingUnavailable):
        provider.routes(DALLAS, HOUSTON, vehicle_weight_tonnes=30)


@responses.activate
def test_invalid_json_is_rejected(provider):
    responses.post(URL, body="<html>busy</html>", content_type="text/html")
    with pytest.raises(RoutingUnavailable):
        provider.routes(DALLAS, HOUSTON, vehicle_weight_tonnes=30)
