"""Spherical geometry helpers. All distances are statute miles."""

from __future__ import annotations

import math
from bisect import bisect_right
from collections.abc import Sequence
from itertools import pairwise

from trips.domain.types import LatLng

EARTH_RADIUS_MILES = 3958.7613


def haversine_miles(a: LatLng, b: LatLng) -> float:
    lat1, lat2 = math.radians(a.lat), math.radians(b.lat)
    dlat = lat2 - lat1
    dlon = math.radians(b.lon - a.lon)
    h = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlon / 2) ** 2
    return 2 * EARTH_RADIUS_MILES * math.asin(min(1.0, math.sqrt(h)))


def decode_polyline(encoded: str, precision: int = 6) -> list[LatLng]:
    """Decode a Google-style encoded polyline (Valhalla uses precision 6)."""
    factor = 10**precision
    points: list[LatLng] = []
    index = lat = lon = 0
    while index < len(encoded):
        deltas = []
        for _ in range(2):
            shift = result = 0
            while True:
                byte = ord(encoded[index]) - 63
                index += 1
                result |= (byte & 0x1F) << shift
                shift += 5
                if byte < 0x20:
                    break
            deltas.append(~(result >> 1) if result & 1 else result >> 1)
        lat += deltas[0]
        lon += deltas[1]
        points.append(LatLng(lat / factor, lon / factor))
    return points


def cumulative_distances(points: Sequence[LatLng]) -> list[float]:
    """Distance from the first point to each point along the line."""
    if not points:
        return []
    totals = [0.0]
    for previous, current in pairwise(points):
        totals.append(totals[-1] + haversine_miles(previous, current))
    return totals


def interpolate_at_distance(points: Sequence[LatLng], cumulative: Sequence[float], distance: float) -> LatLng:
    """Point at `distance` miles along the line, interpolated within its segment.

    Linear interpolation of lat/lon is accurate enough here because route
    segments are short (well under a mile between vertices in practice).
    """
    if distance <= 0:
        return points[0]
    if distance >= cumulative[-1]:
        return points[-1]
    segment_end = bisect_right(cumulative, distance)
    start, end = points[segment_end - 1], points[segment_end]
    segment_length = cumulative[segment_end] - cumulative[segment_end - 1]
    fraction = 0.0 if segment_length == 0 else (distance - cumulative[segment_end - 1]) / segment_length
    return LatLng(start.lat + (end.lat - start.lat) * fraction, start.lon + (end.lon - start.lon) * fraction)


def sample_along(points: Sequence[LatLng], cumulative: Sequence[float], spacing_miles: float) -> list[LatLng]:
    """Evenly spaced points along the line, including both ends."""
    total = cumulative[-1]
    count = max(1, math.ceil(total / spacing_miles))
    return [interpolate_at_distance(points, cumulative, total * i / count) for i in range(count + 1)]


def initial_bearing_degrees(a: LatLng, b: LatLng) -> float:
    lat1, lat2 = math.radians(a.lat), math.radians(b.lat)
    dlon = math.radians(b.lon - a.lon)
    x = math.sin(dlon) * math.cos(lat2)
    y = math.cos(lat1) * math.sin(lat2) - math.sin(lat1) * math.cos(lat2) * math.cos(dlon)
    return (math.degrees(math.atan2(x, y)) + 360) % 360


def destination_point(origin: LatLng, bearing_degrees: float, distance_miles: float) -> LatLng:
    angular = distance_miles / EARTH_RADIUS_MILES
    bearing = math.radians(bearing_degrees)
    lat1, lon1 = math.radians(origin.lat), math.radians(origin.lon)
    lat2 = math.asin(math.sin(lat1) * math.cos(angular) + math.cos(lat1) * math.sin(angular) * math.cos(bearing))
    lon2 = lon1 + math.atan2(
        math.sin(bearing) * math.sin(angular) * math.cos(lat1),
        math.cos(angular) - math.sin(lat1) * math.sin(lat2),
    )
    return LatLng(math.degrees(lat2), (math.degrees(lon2) + 540) % 360 - 180)


class ProximityIndex:
    """Answers "is this point within `tolerance` miles of any indexed line?".

    Lines are densified so that point-to-point distance approximates
    point-to-line distance, then bucketed on a lat/lon grid so each query only
    checks nearby cells.
    """

    _CELL_DEGREES = 0.02  # ~1.4 mi of latitude; larger than any tolerance we use

    def __init__(self, tolerance_miles: float) -> None:
        self.tolerance_miles = tolerance_miles
        self._cells: dict[tuple[int, int], list[LatLng]] = {}

    def _cell(self, point: LatLng) -> tuple[int, int]:
        return (math.floor(point.lat / self._CELL_DEGREES), math.floor(point.lon / self._CELL_DEGREES))

    def add_line(self, points: Sequence[LatLng]) -> None:
        cumulative = cumulative_distances(points)
        for point in sample_along(points, cumulative, self.tolerance_miles / 4):
            self._cells.setdefault(self._cell(point), []).append(point)

    def is_near(self, point: LatLng) -> bool:
        row, col = self._cell(point)
        for d_row in (-1, 0, 1):
            for d_col in (-1, 0, 1):
                for candidate in self._cells.get((row + d_row, col + d_col), ()):
                    if haversine_miles(point, candidate) <= self.tolerance_miles:
                        return True
        return False


def overlap_ratio(
    candidate: Sequence[LatLng],
    index: ProximityIndex,
    sample_spacing_miles: float = 0.5,
) -> float:
    """Share of the candidate line lying within the index's tolerance of existing lines."""
    samples = sample_along(candidate, cumulative_distances(candidate), sample_spacing_miles)
    near = sum(1 for point in samples if index.is_near(point))
    return near / len(samples)


def backtrack_share(
    points: Sequence[LatLng],
    tolerance_miles: float = 0.25,
    min_separation_miles: float = 2.0,
    sample_spacing_miles: float = 0.25,
) -> float:
    """Share of a line that runs back over itself, e.g. an out-and-back spur.

    A sample counts when it lies within `tolerance_miles` of another part of
    the same line that is at least `min_separation_miles` further along it.
    The separation keeps short loops such as interchange ramps from counting.
    """
    cumulative = cumulative_distances(points)
    total = cumulative[-1]
    if total <= min_separation_miles:
        return 0.0
    samples = sample_along(points, cumulative, sample_spacing_miles)
    step = total / (len(samples) - 1)
    min_index_gap = min_separation_miles / step
    cell_degrees = ProximityIndex._CELL_DEGREES
    grid: dict[tuple[int, int], list[int]] = {}

    def cell(point: LatLng) -> tuple[int, int]:
        return (math.floor(point.lat / cell_degrees), math.floor(point.lon / cell_degrees))

    for i, point in enumerate(samples):
        grid.setdefault(cell(point), []).append(i)

    def doubles_back(i: int, point: LatLng) -> bool:
        row, col = cell(point)
        return any(
            abs(i - j) >= min_index_gap and haversine_miles(point, samples[j]) <= tolerance_miles
            for d_row in (-1, 0, 1)
            for d_col in (-1, 0, 1)
            for j in grid.get((row + d_row, col + d_col), ())
        )

    return sum(1 for i, point in enumerate(samples) if doubles_back(i, point)) / len(samples)


def simplify_line(points: Sequence[LatLng], tolerance_degrees: float) -> list[LatLng]:
    """Ramer-Douglas-Peucker simplification for display geometry.

    Analysis always runs on the full geometry; this only shrinks what is sent
    to the browser.
    """
    if len(points) < 3:
        return list(points)
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        start, end = stack.pop()
        a, b = points[start], points[end]
        dx, dy = b.lon - a.lon, b.lat - a.lat
        length_sq = dx * dx + dy * dy
        farthest, max_dist = -1, tolerance_degrees
        for i in range(start + 1, end):
            p = points[i]
            if length_sq == 0:
                dist = math.hypot(p.lon - a.lon, p.lat - a.lat)
            else:
                t = max(0.0, min(1.0, ((p.lon - a.lon) * dx + (p.lat - a.lat) * dy) / length_sq))
                dist = math.hypot(p.lon - (a.lon + t * dx), p.lat - (a.lat + t * dy))
            if dist > max_dist:
                farthest, max_dist = i, dist
        if farthest != -1:
            keep[farthest] = True
            stack.extend([(start, farthest), (farthest, end)])
    return [p for p, kept in zip(points, keep, strict=True) if kept]
