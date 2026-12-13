"""Weather lookup locations: snapping to a grid and the heatmap corridor.

Checkpoints are snapped to a 0.1-degree grid (about 7 miles) before weather is
requested. Forecast models are no finer than a few kilometres, nearby
checkpoints on overlapping routes then share one lookup, and the provider is
asked for far fewer locations.
"""

from __future__ import annotations

from collections.abc import Iterable, Sequence

from trips.domain.geo import cumulative_distances, destination_point, initial_bearing_degrees, sample_along
from trips.domain.types import LatLng

GRID_DEGREES = 0.1
CORRIDOR_OFFSET_MILES = 25.0
MIN_CORRIDOR_SPACING_MILES = 25.0
CORRIDOR_SAMPLES_PER_ROUTE = 12
MAX_CORRIDOR_CELLS = 120


def snap_to_grid(point: LatLng) -> LatLng:
    return LatLng(
        round(round(point.lat / GRID_DEGREES) * GRID_DEGREES, 1),
        round(round(point.lon / GRID_DEGREES) * GRID_DEGREES, 1),
    )


def unique_cells(points: Iterable[LatLng]) -> list[LatLng]:
    return list(dict.fromkeys(snap_to_grid(p) for p in points))


def _corridor_at_spacing(routes: Sequence[Sequence[LatLng]], spacing: float, exclude: set[LatLng]) -> list[LatLng]:
    cells: dict[LatLng, None] = {}
    for points in routes:
        samples = sample_along(points, cumulative_distances(points), spacing)
        for i, sample in enumerate(samples):
            neighbour = samples[i + 1] if i + 1 < len(samples) else samples[i - 1]
            heading = initial_bearing_degrees(sample, neighbour)
            for side in (90, -90):
                cell = snap_to_grid(destination_point(sample, heading + side, CORRIDOR_OFFSET_MILES))
                if cell not in exclude:
                    cells[cell] = None
    return list(cells)


def corridor_cells(
    routes: Sequence[Sequence[LatLng]], exclude: set[LatLng], budget: int
) -> tuple[list[LatLng], float | None]:
    """Extra grid cells either side of the routes for the heatmap, within `budget`.

    Spacing starts at max(25 mi, longest route / 12) and widens until the cells
    fit; only heatmap density adapts, never checkpoint coverage.
    """
    budget = min(budget, MAX_CORRIDOR_CELLS)
    if budget <= 0 or not routes:
        return [], None
    longest = max(cumulative_distances(points)[-1] for points in routes)
    spacing = max(MIN_CORRIDOR_SPACING_MILES, longest / CORRIDOR_SAMPLES_PER_ROUTE)
    while True:
        cells = _corridor_at_spacing(routes, spacing, exclude)
        if len(cells) <= budget:
            return cells, spacing
        if spacing >= longest:  # already only the route ends; keep what fits
            return cells[:budget], spacing
        spacing *= 1.5
