from tests.fakes import line_through
from trips.domain.geo import destination_point, simplify_line
from trips.domain.types import LatLng
from trips.services.weather_grid import MAX_CORRIDOR_CELLS, corridor_cells, snap_to_grid, unique_cells

START = LatLng(30.0, -95.0)


def test_snap_to_grid_rounds_to_tenths():
    assert snap_to_grid(LatLng(32.7767, -96.7970)) == LatLng(32.8, -96.8)
    assert snap_to_grid(LatLng(-0.04, 0.05)) in {LatLng(-0.0, 0.1), LatLng(0.0, 0.0), LatLng(-0.0, 0.0)}


def test_unique_cells_keeps_first_seen_order():
    cells = unique_cells([LatLng(30.01, -95.0), LatLng(30.02, -95.01), LatLng(31.0, -95.0)])
    assert cells == [LatLng(30.0, -95.0), LatLng(31.0, -95.0)]


def test_corridor_cells_respect_budget_and_exclusions():
    route = line_through(START, destination_point(START, 0, 1200))
    exclude = set(unique_cells(route))
    for budget in (0, 10, 40, 500):
        cells, spacing = corridor_cells([route], exclude, budget)
        assert len(cells) <= min(budget, MAX_CORRIDOR_CELLS)
        assert not exclude & set(cells)
        assert (spacing is None) == (budget == 0)


def test_corridor_widens_spacing_to_fit():
    route = line_through(START, destination_point(START, 0, 1200))
    _, wide = corridor_cells([route], set(), 12)
    _, dense = corridor_cells([route], set(), 120)
    assert wide is not None and dense is not None and wide > dense


def test_corridor_cells_sit_beside_the_route():
    route = line_through(START, destination_point(START, 0, 300))  # due north along lon -95
    cells, _ = corridor_cells([route], set(), 120)
    assert cells
    assert all(abs(abs(c.lon + 95.0) - 0.42) < 0.15 for c in cells)  # ~25 mi east or west


def test_simplify_line_keeps_ends_and_drops_collinear_points():
    straight = line_through(START, destination_point(START, 0, 100))
    assert simplify_line(straight, 0.001) == [straight[0], straight[-1]]


def test_simplify_line_keeps_corners_beyond_tolerance():
    corner = LatLng(31.0, -95.0)
    path = list(line_through(START, corner, LatLng(31.0, -94.0)))
    simplified = simplify_line(path, 0.001)
    assert simplified[0] == path[0] and simplified[-1] == path[-1]
    assert corner in simplified
    assert len(simplified) < len(path) / 10


def test_simplify_line_short_inputs_unchanged():
    assert simplify_line([START], 0.1) == [START]
    assert simplify_line([START, LatLng(31, -95)], 0.1) == [START, LatLng(31, -95)]
