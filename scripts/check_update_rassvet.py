"""Offline checks for update_rassvet.py: run before the updater touches the published data.

    python scripts/check_update_rassvet.py

Exits non-zero on the first failed check. Needs only the updater's own requirements.
"""

import json
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import update_rassvet as u  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]


def check_selection():
    base = [{"NORAD_CAT_ID": str(i), "OBJECT_NAME": "X"} for i in sorted(u.IDS)]
    tracked, decayed, excluded = u.select_tracked(base, None)
    assert len(tracked) == len(u.IDS) and not decayed and not excluded, "complete input"
    gone = [r for r in base if r["NORAD_CAT_ID"] != "68373"]
    tracked, decayed, _ = u.select_tracked(gone, lambda i: "2026-12-20" if i == 68373 else None)
    assert len(tracked) == len(u.IDS) - 1 and decayed == [{"id": 68373, "decayDate": "2026-12-20"}], "decayed"
    for lookup in (lambda i: None, None):
        try:
            u.select_tracked(gone, lookup)
        except RuntimeError:
            pass
        else:
            raise AssertionError("a gap with no decay date must refuse the run")
    rb = [dict(r, OBJECT_NAME="FREGAT R/B") if r["NORAD_CAT_ID"] == "101574" else r for r in base]
    tracked, _, excluded = u.select_tracked(rb, None)
    assert excluded == [{"id": 101574, "name": "FREGAT R/B"}], "rocket body excluded"
    assert set(u.LAUNCH_LABELS) == set(u.LAUNCHES), "every launch has a label"


def rows_from_snapshot(path):
    """Rebuild API-shaped rows from the published alerts.json (the real 2026-11-23 snapshot)."""
    snapshot = json.loads(path.read_text(encoding="utf-8"))
    regions = {r["uid"]: r for r in snapshot["regions"]}
    rows = []
    for a in snapshot["alerts"]:
        region = regions[a["uid"]]
        rows.append({
            "id": a["id"], "location_uid": a["uid"], "location_title": region["title"],
            "location_oblast": region["oblast"], "started_at": a["startedAt"], "finished_at": a["finishedAt"],
            "alert_type": "air_raid", "alert_level": a["level"],
            "threats": [{"threat_type": t} for t in a["threats"]],
            "alert_level_history": [{"level": h["level"], "started_at": h["startedAt"],
                                     "finished_at": h["finishedAt"]} for h in a["levelHistory"]],
        })
    return rows


def check_alert_rows():
    rows = rows_from_snapshot(ROOT / "rassvet" / "data" / "alerts.json")
    now = datetime.now(timezone.utc)
    for row in rows:
        u.check_alert_row(row, now)
    sample = rows[0] if rows else {"id": 1, "location_uid": "31", "location_title": "м. Київ",
                                   "started_at": "2026-11-23T12:00:00Z", "finished_at": None}
    bad = {
        "title too long": dict(sample, location_title="X" * 500),
        "huge id": dict(sample, id="9" * 80),
        "future start": dict(sample, started_at="2999-01-01T00:00:00Z"),
        "end before start": dict(sample, finished_at="2000-01-01T00:00:00Z"),
        "uid not digits": dict(sample, location_uid="<img>"),
        "threats not a list": dict(sample, threats="x"),
        "garbage timestamp": dict(sample, started_at="tomorrow"),
        "row not an object": "hello",
    }
    for name, row in bad.items():
        try:
            u.check_alert_row(row, now)
        except (ValueError, TypeError, AttributeError):
            continue
        raise AssertionError(f"malformed alert row passed: {name}")
    return len(rows)


if __name__ == "__main__":
    check_selection()
    count = check_alert_rows()
    print(f"update_rassvet checks: selection ok, {count} snapshot alert rows pass, 8 malformed rows refused")
