import pytest

from tests.fakes import line_through
from trips.domain.geo import (
    ProximityIndex,
    backtrack_share,
    cumulative_distances,
    decode_polyline,
    destination_point,
    haversine_miles,
    interpolate_at_distance,
    overlap_ratio,
)
from trips.domain.types import LatLng

DALLAS = LatLng(32.7767, -96.7970)
HOUSTON = LatLng(29.7604, -95.3698)


def test_haversine_known_distance():
    # Dallas to Houston straight-line distance is about 225 miles.
    assert haversine_miles(DALLAS, HOUSTON) == pytest.approx(225, abs=2)


def test_decode_polyline_reference_example():
    # Google's documented example (precision 5).
    points = decode_polyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@", precision=5)
    assert points == [LatLng(38.5, -120.2), LatLng(40.7, -120.95), LatLng(43.252, -126.453)]


def test_decode_polyline_precision_6_scales_coordinates():
    # The same integer deltas read at precision 6 are ten times smaller.
    points = decode_polyline("_p~iF~ps|U", precision=6)
    assert points == [LatLng(3.85, -12.02)]


def test_interpolation_uses_distance_not_vertex_index():
    # Unevenly spaced vertices: a short first segment and a long second one.
    a, b = LatLng(0, 0), LatLng(0, 0.01)
    c = destination_point(b, 90, 100)
    points = [a, b, c]
    cumulative = cumulative_distances(points)
    halfway = interpolate_at_distance(points, cumulative, cumulative[-1] / 2)
    assert haversine_miles(a, halfway) == pytest.approx(cumulative[-1] / 2, rel=1e-3)


def test_interpolation_clamps_to_ends():
    points = [DALLAS, HOUSTON]
    cumulative = cumulative_distances(points)
    assert interpolate_at_distance(points, cumulative, -5) == DALLAS
    assert interpolate_at_distance(points, cumulative, 10_000) == HOUSTON


def test_destination_point_round_trip():
    target = destination_point(DALLAS, 45, 50)
    assert haversine_miles(DALLAS, target) == pytest.approx(50, rel=1e-6)


def test_overlap_ratio_identical_and_disjoint_lines():
    line = [DALLAS, HOUSTON]
    index = ProximityIndex(tolerance_miles=0.25)
    index.add_line(line)
    assert overlap_ratio(line, index) == pytest.approx(1.0)

    parallel = [destination_point(p, 90, 20) for p in line]
    assert overlap_ratio(parallel, index) == 0.0


def test_backtrack_share_flags_out_and_back_spurs():
    a, b = LatLng(35.0, -100.0), LatLng(35.0, -98.0)  # ~113 mi
    spur_end = LatLng(35.15, -99.0)  # ~10 mi north of the midpoint
    middle = LatLng(35.0, -99.0)
    straight = line_through(a, b)
    with_spur = line_through(a, middle, spur_end, middle, b)
    assert backtrack_share(straight) == 0
    assert 0.12 < backtrack_share(with_spur) < 0.2  # ~2 x 10 mi of ~133 mi


def test_backtrack_share_ignores_short_loops_and_short_lines():
    a = LatLng(35.0, -100.0)
    tiny_loop = line_through(a, LatLng(35.005, -99.995), LatLng(35.0, -99.99), LatLng(35.0, -99.5), step_miles=0.1)
    assert backtrack_share(tiny_loop) == 0
    assert backtrack_share([a, LatLng(35.01, -100.0)]) == 0
