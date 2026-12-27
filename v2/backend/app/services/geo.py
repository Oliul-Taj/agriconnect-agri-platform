from __future__ import annotations

import math

SQM_PER_DECIMAL = 40.468564224


def area_decimal(ring: list[list[float]]) -> float:
    """Area of a small lng/lat polygon in decimals (local equal-area projection)."""
    if len(ring) < 3:
        return 0.0
    r, lat0 = 6371008.8, math.radians(sum(p[1] for p in ring) / len(ring))
    lng0, la0 = ring[0]
    pts = [(math.radians(x - lng0) * r * math.cos(lat0), math.radians(y - la0) * r) for x, y in ring]
    s = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(pts, pts[1:] + pts[:1]))
    return abs(s) / 2 / SQM_PER_DECIMAL
