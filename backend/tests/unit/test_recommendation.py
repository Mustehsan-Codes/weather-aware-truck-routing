from trips.domain.recommendation import (
    CheckpointRisk,
    RecommendationStatus,
    RouteCandidate,
    analysis_status,
    compute_metrics,
    recommend,
)
from trips.domain.types import AnalysisStatus, RiskLevel

L, M, H, S, X = RiskLevel.LOW, RiskLevel.MODERATE, RiskLevel.HIGH, RiskLevel.SEVERE, RiskLevel.NO_TRAVEL


def route(route_id: str, risks, *, duration_min: float = 60, miles_each: float = 10) -> RouteCandidate:
    checkpoints = [CheckpointRisk(miles_each, r) for r in risks]
    return RouteCandidate(route_id, f"Route {route_id}", duration_min * 60, compute_metrics(checkpoints))


def test_metrics_use_represented_miles_and_distance_weighted_average():
    metrics = compute_metrics(
        [CheckpointRisk(5, L), CheckpointRisk(20, S), CheckpointRisk(15, H), CheckpointRisk(10, None)]
    )
    assert metrics.severe_miles == 20
    assert metrics.high_miles == 15
    assert metrics.unknown_miles == 10
    assert metrics.known_miles == 40
    assert metrics.average_risk == (5 * 0 + 20 * 3 + 15 * 2) / 40


def test_status_rules_in_order():
    assert analysis_status(compute_metrics([CheckpointRisk(10, L)] * 4)).value == "complete"
    # 1 of 4 equal stretches unknown = 25% -> partial
    assert (
        analysis_status(compute_metrics([CheckpointRisk(10, L)] * 3 + [CheckpointRisk(10, None)]))
        is AnalysisStatus.PARTIAL
    )
    # just over 25% unknown -> insufficient
    assert (
        analysis_status(compute_metrics([CheckpointRisk(10, L)] * 3 + [CheckpointRisk(10.1, None)]))
        is AnalysisStatus.INSUFFICIENT
    )
    # every checkpoint unknown -> insufficient, never partial
    assert analysis_status(compute_metrics([CheckpointRisk(10, None)] * 4)) is AnalysisStatus.INSUFFICIENT
    # a known No Travel stretch blocks the route even with unknown parts
    assert (
        analysis_status(compute_metrics([CheckpointRisk(10, X)] + [CheckpointRisk(10, None)] * 3))
        is AnalysisStatus.BLOCKED
    )


def test_fewest_severe_miles_wins_even_if_slower():
    a = route("A", [L, S, S, L], duration_min=50)
    b = route("B", [L, S, H, H], duration_min=80)
    result = recommend([a, b])
    assert result.status is RecommendationStatus.RECOMMENDED
    assert result.route_id == "B"
    assert "fewest Severe-risk miles" in result.explanation
    assert "longer than Route A" in result.explanation


def test_high_miles_break_severe_tie():
    a = route("A", [S, H, H, L])
    b = route("B", [S, H, M, M])
    assert recommend([a, b]).route_id == "B"


def test_average_risk_breaks_severe_and_high_tie():
    a = route("A", [H, M, M, L])
    b = route("B", [H, L, L, L])
    assert recommend([a, b]).route_id == "B"


def test_duration_breaks_full_weather_tie():
    a = route("A", [L, M], duration_min=70)
    b = route("B", [L, M], duration_min=65)
    result = recommend([a, b])
    assert result.route_id == "B"
    assert "faster" in result.explanation


def test_complete_route_beats_partial_route_with_better_metrics():
    complete = route("A", [M, H, M, M])
    partial = route("B", [L, L, L, None])
    assert recommend([complete, partial]).route_id == "A"


def test_provisional_when_only_partial_routes():
    result = recommend([route("A", [L, L, L, None]), route("B", [L, H, L, None])])
    assert result.status is RecommendationStatus.PROVISIONAL
    assert result.route_id == "A"
    assert result.explanation.startswith("Provisional")


def test_blocked_and_insufficient_are_never_recommended():
    blocked = route("A", [X, L, L, L], duration_min=10)
    insufficient = route("B", [None, None, L, L], duration_min=10)
    eligible = route("C", [S, S, S, S], duration_min=500)
    result = recommend([blocked, insufficient, eligible])
    assert result.route_id == "C"
    ranking = {e.route_id: e for e in result.ranking}
    assert not ranking["A"].eligible and ranking["A"].tier == 2
    assert not ranking["B"].eligible and ranking["B"].tier == 3
    assert ranking["C"].eligible and ranking["C"].tier == 0
    assert [e.route_id for e in result.ranking] == ["C", "A", "B"]
    assert "Route A excluded" in result.explanation
    assert "Route B excluded" in result.explanation


def test_no_safe_route_when_all_blocked():
    result = recommend([route("A", [X, L]), route("B", [L, X])])
    assert result.status is RecommendationStatus.NO_SAFE_ROUTE
    assert result.route_id is None


def test_insufficient_data_when_nothing_eligible_and_not_all_blocked():
    result = recommend([route("A", [X, L]), route("B", [None, None])])
    assert result.status is RecommendationStatus.INSUFFICIENT_DATA
    assert result.route_id is None
    assert recommend([route("A", [None, None])]).status is RecommendationStatus.INSUFFICIENT_DATA


def test_single_eligible_route():
    result = recommend([route("A", [L, M])])
    assert result.route_id == "A"
    assert "only eligible route" in result.explanation
