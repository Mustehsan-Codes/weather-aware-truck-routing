from datetime import datetime, timedelta, timezone
from itertools import pairwise

import pytest

from trips.domain.checkpoints import build_checkpoints, checkpoint_distances, represented_miles
from trips.domain.eta import ManeuverTiming, arrival_time, build_timing_profile
from trips.domain.geo import cumulative_distances, destination_point, haversine_miles
from trips.domain.types import LatLng


@pytest.mark.parametrize("interval", [10, 25, 50])
def test_checkpoints_every_interval_plus_origin_and_destination(interval):
    marks = checkpoint_distances(237.4, interval)
    assert marks[0] == 0
    assert marks[-1] == 237.4
    assert all(b - a <= interval + 1e-9 for a, b in pairwise(marks))
    assert marks[1:-1] == [interval * i for i in range(1, len(marks) - 1)]


def test_destination_close_to_last_mark_is_merged_not_duplicated():
    assert checkpoint_distances(50.3, 25) == [0, 25, 50.3]
    assert checkpoint_distances(50.6, 25) == [0, 25, 50, 50.6]


def test_route_shorter_than_interval_has_origin_and_destination():
    assert checkpoint_distances(7.2, 10) == [0, 7.2]


def test_represented_miles_sum_to_route_length():
    marks = checkpoint_distances(237.4, 25)
    shares = represented_miles(marks)
    assert sum(shares) == pytest.approx(237.4)
    assert shares[0] == pytest.approx(12.5)
    assert shares[1] == pytest.approx(25)


def test_build_checkpoints_places_points_at_true_distances():
    start = LatLng(35.0, -100.0)
    points = [start, destination_point(start, 90, 3), destination_point(start, 90, 60)]
    cumulative = cumulative_distances(points)
    checkpoints = build_checkpoints(points, cumulative, 25)
    assert [c.seq for c in checkpoints] == list(range(len(checkpoints)))
    for checkpoint in checkpoints:
        assert haversine_miles(start, checkpoint.point) == pytest.approx(checkpoint.distance_miles, rel=1e-3)


def test_eta_follows_maneuver_speeds():
    # 10 miles of slow city driving (30 min) then 60 miles of highway (60 min).
    cumulative = [0.0, 10.0, 70.0]
    maneuvers = [ManeuverTiming(0, 1, 1800), ManeuverTiming(1, 2, 3600)]
    profile = build_timing_profile(maneuvers, cumulative, total_duration_seconds=5400)
    assert profile.method == "maneuver"
    assert profile.seconds_at(5) == pytest.approx(900)
    assert profile.seconds_at(10) == pytest.approx(1800)
    assert profile.seconds_at(40) == pytest.approx(3600)
    assert profile.seconds_at(70) == pytest.approx(5400)


def test_eta_falls_back_to_labelled_average_speed():
    profile = build_timing_profile([], [0.0, 100.0], total_duration_seconds=7200)
    assert profile.method == "average_speed"
    assert profile.seconds_at(50) == pytest.approx(3600)


def test_arrival_time_is_timezone_aware_and_crosses_midnight():
    departure = datetime(2026, 12, 14, 23, 30, tzinfo=timezone(timedelta(hours=-6)))
    profile = build_timing_profile([], [0.0, 120.0], total_duration_seconds=7200)
    arrival = arrival_time(departure, profile, 120)
    assert arrival == departure + timedelta(hours=2)
    assert arrival.astimezone(timezone.utc).day == 15


def test_arrival_time_rejects_naive_departure():
    profile = build_timing_profile([], [0.0, 1.0], total_duration_seconds=60)
    with pytest.raises(ValueError):
        arrival_time(datetime(2026, 12, 14, 8), profile, 0.5)


def test_eta_monotonic_along_route():
    cumulative = [0.0, 5.0, 30.0, 31.0, 90.0]
    maneuvers = [ManeuverTiming(0, 1, 600), ManeuverTiming(1, 3, 1700), ManeuverTiming(3, 4, 3300)]
    profile = build_timing_profile(maneuvers, cumulative, 5600)
    times = [profile.seconds_at(d) for d in range(0, 91, 10)]
    assert times == sorted(times)
