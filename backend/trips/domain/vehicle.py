"""Truck weight handling.

The user enters cargo (payload) weight. The assessment's load rules apply to
that payload directly. Only the routing engine needs the total vehicle weight
(to avoid weight-restricted roads), so the tare is added here and nowhere else.
"""

from __future__ import annotations

# Assumption: typical tractor + empty 53 ft dry van is 28,000-35,000 lb.
# The upper bound is used so weight-restricted roads are avoided conservatively.
ASSUMED_TARE_WEIGHT_LB = 35_000
LB_PER_METRIC_TONNE = 2204.62262


def gross_vehicle_weight_lb(payload_lb: float) -> float:
    return payload_lb + ASSUMED_TARE_WEIGHT_LB


def gross_vehicle_weight_tonnes(payload_lb: float) -> float:
    """Total vehicle weight in metric tonnes, the unit of Valhalla's truck `weight` option."""
    return round(gross_vehicle_weight_lb(payload_lb) / LB_PER_METRIC_TONNE, 2)
