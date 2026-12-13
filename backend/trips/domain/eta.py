"""Arrival-time estimates along a route.

The routing engine reports a travel time per maneuver (a stretch of road
between two turns) and which slice of the route geometry it covers. That
gives a piecewise timing profile: cumulative seconds at each maneuver
boundary, keyed by cumulative distance. Within a maneuver, speed is assumed
constant, so time is interpolated linearly by distance. This follows the
engine's own speed model (motorway vs. urban segments) instead of one average
speed for the whole trip.
"""

from __future__ import annotations

from bisect import bisect_right
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta


@dataclass(frozen=True, slots=True)
class ManeuverTiming:
    begin_shape_index: int
    end_shape_index: int
    time_seconds: float


@dataclass(frozen=True, slots=True)
class TimingProfile:
    distances_miles: tuple[float, ...]
    elapsed_seconds: tuple[float, ...]
    method: str  # "maneuver" or "average_speed"

    def seconds_at(self, distance_miles: float) -> float:
        distances, seconds = self.distances_miles, self.elapsed_seconds
        if distance_miles <= distances[0]:
            return seconds[0]
        if distance_miles >= distances[-1]:
            return seconds[-1]
        i = bisect_right(distances, distance_miles)
        span = distances[i] - distances[i - 1]
        fraction = 0.0 if span == 0 else (distance_miles - distances[i - 1]) / span
        return seconds[i - 1] + (seconds[i] - seconds[i - 1]) * fraction


def build_timing_profile(
    maneuvers: Sequence[ManeuverTiming],
    cumulative_miles: Sequence[float],
    total_duration_seconds: float,
) -> TimingProfile:
    """Timing profile from maneuvers, or a labelled average-speed fallback."""
    if maneuvers:
        distances = [0.0]
        seconds = [0.0]
        for maneuver in maneuvers:
            end_index = min(maneuver.end_shape_index, len(cumulative_miles) - 1)
            distances.append(cumulative_miles[end_index])
            seconds.append(seconds[-1] + max(0.0, maneuver.time_seconds))
        if distances[-1] > 0:
            return TimingProfile(tuple(distances), tuple(seconds), "maneuver")
    return TimingProfile((0.0, cumulative_miles[-1]), (0.0, total_duration_seconds), "average_speed")


def arrival_time(departure: datetime, profile: TimingProfile, distance_miles: float) -> datetime:
    if departure.tzinfo is None:
        raise ValueError("Departure time must be timezone-aware")
    return departure + timedelta(seconds=profile.seconds_at(distance_miles))
