"""Distance-based weather checkpoints along a route."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

from trips.domain.geo import interpolate_at_distance
from trips.domain.types import LatLng

# If the destination is this close to the last regular checkpoint, the two are
# merged into one checkpoint at the destination instead of sampling twice.
DESTINATION_MERGE_MILES = 0.5


@dataclass(frozen=True, slots=True)
class CheckpointPosition:
    seq: int
    point: LatLng
    distance_miles: float
    represented_miles: float


def checkpoint_distances(total_miles: float, interval_miles: float) -> list[float]:
    """Mile marks for checkpoints: origin, every `interval_miles`, and the destination."""
    if total_miles <= 0:
        raise ValueError("Route length must be positive")
    if interval_miles <= 0:
        raise ValueError("Checkpoint interval must be positive")

    marks = [0.0]
    step = 1
    while step * interval_miles < total_miles:
        marks.append(step * interval_miles)
        step += 1
    if len(marks) > 1 and total_miles - marks[-1] < DESTINATION_MERGE_MILES:
        marks[-1] = total_miles
    else:
        marks.append(total_miles)
    return marks


def represented_miles(marks: Sequence[float]) -> list[float]:
    """Length of road each checkpoint stands for.

    Each checkpoint covers the stretch from the midpoint with its previous
    neighbour to the midpoint with its next one (the origin and destination
    cover half a gap each), so the values sum to the route length and severe
    or high miles are counted on actual distance, not on checkpoint counts.
    """
    shares = []
    for i, mark in enumerate(marks):
        start = (marks[i - 1] + mark) / 2 if i > 0 else mark
        end = (mark + marks[i + 1]) / 2 if i < len(marks) - 1 else mark
        shares.append(end - start)
    return shares


def build_checkpoints(
    points: Sequence[LatLng],
    cumulative: Sequence[float],
    interval_miles: float,
) -> list[CheckpointPosition]:
    marks = checkpoint_distances(cumulative[-1], interval_miles)
    shares = represented_miles(marks)
    return [
        CheckpointPosition(
            seq=i,
            point=interpolate_at_distance(points, cumulative, mark),
            distance_miles=mark,
            represented_miles=share,
        )
        for i, (mark, share) in enumerate(zip(marks, shares, strict=True))
    ]
