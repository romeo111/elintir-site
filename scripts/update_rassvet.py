"""Refresh the public RASSVET demo's rolling orbit and alert snapshots.

The browser reads only static files on elintir.com. The alerts token is read from
the workflow environment and is never written to the repository or a URL.
"""

import argparse
import base64
import csv
import gzip
import io
import json
import os
import re
import shutil
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

import numpy as np
from skyfield.api import EarthSatellite, load
from skyfield.framelib import itrs

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "rassvet" / "data"
KYIV = ZoneInfo("Europe/Kyiv")
IDS = {
    57170, 57179, 57183, 59779, 59780, 59781,
    68360, 68361, 68362, 68364, 68365, 68366, 68367, 68368,
    68369, 68370, 68371, 68372, 68373, 68374, 68375,
    100084, 100085, 100086, 100087, 100088, 100089, 100090,
    100091, 100092, 100093, 100094, 100095, 100096, 100097, 100098,
    # Third batch, launched 2026-12-03 (2026-275A..S). Seventeen catalogued objects on one
    # orbit; the reports say sixteen satellites. In July the Fregat stage got a separate,
    # later number (100142), but here it may be one of these: once the catalogue names an
    # object "... R/B" or "... DEB", select_tracked() drops it from the map on its own.
    # Checked 2026-12-12: 101574 (2026-275S) is "FREGAT R/B"; 101558..101573 are RASSVET-3 33..48.
    *range(101558, 101575),
}
LAUNCHES = ("2023-091", "2024-092", "2026-061", "2026-165", "2026-275")
# What the page calls each launch. The rideshare prototypes were never named in the catalogue
# ("OBJECT E"), so their label comes from here instead of from OBJECT_NAME.
LAUNCH_LABELS = {
    "2023-091": "дослідний, 2023",
    "2024-092": "дослідний, 2024",
    "2026-061": "пакет 1",
    "2026-165": "пакет 2",
    "2026-275": "пакет 3",
}
NON_SATELLITE = re.compile(r"\b(R/B|DEB)\b")
ALERT_SOURCES = (("kyiv_city", 31), ("kyiv_oblast", 14), ("lviv_oblast", 27))
TS = load.timescale(builtin=True)


def utcnow():
    return datetime.now(timezone.utc)


def iso(value):
    return value.isoformat().replace("+00:00", "Z")


def write_json(path, payload):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def request_bytes(url, token=None, modified=None):
    headers = {"User-Agent": "ELINTIR-RASSVET-Demo/1.0 (https://elintir.com/rassvet/)",
               "Accept-Encoding": "gzip"}
    if token:
        headers["Authorization"] = "Bearer " + token
    if modified:
        headers["If-Modified-Since"] = modified
    try:
        with urlopen(Request(url, headers=headers), timeout=30) as response:
            body = response.read()
            if response.headers.get("Content-Encoding") == "gzip":
                body = gzip.decompress(body)
            return body, response.headers, False
    except HTTPError as exc:
        if exc.code == 304 and modified:
            return None, {}, True
        raise RuntimeError(f"Source request failed: HTTP {exc.code} ({url})") from exc


def fetch_gp():
    records = {}
    for launch in LAUNCHES:
        url = f"https://celestrak.org/NORAD/elements/gp.php?INTDES={launch}&FORMAT=CSV"
        body, _, _ = request_bytes(url)
        text = body.decode("utf-8-sig")
        if not text.startswith("OBJECT_NAME"):
            raise RuntimeError(f"CelesTrak GP returned no table for {launch}; retaining the prior release")
        for row in csv.DictReader(io.StringIO(text)):
            if int(row["NORAD_CAT_ID"]) in IDS:
                records[int(row["NORAD_CAT_ID"])] = row
    return [records[sat_id] for sat_id in sorted(records)]


def satcat_decay_date(sat_id):
    """DECAY_DATE from the CelesTrak SATCAT, or None if the object is not known to have decayed."""
    body, _, _ = request_bytes(f"https://celestrak.org/satcat/records.php?CATNR={sat_id}&FORMAT=JSON")
    text = body.decode("utf-8-sig").strip()
    if not text.startswith("["):
        return None
    rows = json.loads(text)
    return (rows[0].get("DECAY_DATE") or None) if rows else None


def select_tracked(records, decay_lookup):
    """Split the GP input into tracked satellites and the objects that left the map, with reasons.

    An object missing from GP is dropped only when the SATCAT records its decay; any other gap
    still refuses the run, so a partial CelesTrak answer keeps the prior release as before. A
    decayed satellite used to freeze the whole tracker on stale elements, silently.
    """
    by_id = {int(r["NORAD_CAT_ID"]): r for r in records if int(r["NORAD_CAT_ID"]) in IDS}
    excluded = [{"id": i, "name": r.get("OBJECT_NAME", "")} for i, r in sorted(by_id.items())
                if NON_SATELLITE.search(r.get("OBJECT_NAME") or "")]
    for entry in excluded:
        del by_id[entry["id"]]
    decayed, unexplained = [], []
    for sat_id in sorted(IDS - by_id.keys() - {e["id"] for e in excluded}):
        when = decay_lookup(sat_id) if decay_lookup else None
        if when:
            decayed.append({"id": sat_id, "decayDate": when})
        else:
            unexplained.append(sat_id)
    if unexplained:
        raise RuntimeError(f"GP input lacks {len(unexplained)} tracked objects with no recorded decay "
                           f"({', '.join(map(str, unexplained))}); retaining the prior release")
    return [by_id[i] for i in sorted(by_id)], decayed, excluded


def parse_epoch(record):
    value = datetime.fromisoformat(record["EPOCH"].replace("Z", "+00:00"))
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


def write_day(target, records, anchor, output):
    start = datetime(target.year, target.month, target.day, tzinfo=KYIV).astimezone(timezone.utc)
    end_day = target + timedelta(days=1)
    end = datetime(end_day.year, end_day.month, end_day.day, tzinfo=KYIV).astimezone(timezone.utc)
    times = [start + timedelta(minutes=i) for i in range(round((end - start).total_seconds() / 60) + 1)]
    grid = TS.from_datetimes(times)
    blob = bytearray()
    satellites = []
    noon = datetime(target.year, target.month, target.day, 12, tzinfo=KYIV).astimezone(timezone.utc)
    for record in records:
        sat_id = int(record["NORAD_CAT_ID"])
        satellite = EarthSatellite.from_omm(TS, record)
        xyz = satellite.at(grid).frame_xyz(itrs).km
        quantized = np.rint(xyz * 10).astype(np.int32)
        delta = np.diff(quantized, axis=1)
        if np.any(np.abs(delta) > 32767):
            raise RuntimeError(f"Orbit encoding overflow for {sat_id}")
        blob.extend(quantized[:, 0].astype("<i4").tobytes())
        blob.extend(delta.T.astype("<i2").tobytes())
        name = record.get("OBJECT_NAME") or f"OBJECT {sat_id}"
        launch = (record.get("OBJECT_ID") or "")[:8]
        satellites.append({
            "id": sat_id,
            "name": name,
            # "OBJECT J" of 2024-092 becomes "Дослідний 2024-J": short enough for a phone row.
            "label": (f"Дослідний 20{launch[2:4]}-{(record.get('OBJECT_ID') or '')[8:]}"
                      if name.startswith("OBJECT") else name),
            "launch": launch,
            "launchLabel": LAUNCH_LABELS.get(launch, launch),
            "epoch": iso(parse_epoch(record)),
            "source": "CelesTrak GP",
            "ageHoursAtNoon": round(abs((parse_epoch(record) - noon).total_seconds()) / 3600, 1),
        })
    payload = {
        "date": target.isoformat(), "startUtc": iso(start), "endUtc": iso(end),
        "stepSeconds": 60, "sampleCount": len(times), "unitsPerKm": 10,
        "modelStatus": "historical" if target < anchor else "current" if target == anchor else "forecast",
        "satellites": satellites, "ecefB64": base64.b64encode(blob).decode("ascii"),
        "maxElementAgeHoursAtNoon": max(s["ageHoursAtNoon"] for s in satellites),
    }
    write_json(output / f"{target.isoformat()}.json", payload)


MAX_ALERT_ROWS_PER_SOURCE = 5000


def _parse_utc(value, field):
    if not isinstance(value, str) or len(value) > 40:
        raise ValueError(f"{field}: not a timestamp")
    parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    return parsed.replace(tzinfo=timezone.utc) if parsed.tzinfo is None else parsed


def check_alert_row(row, now):
    """Refuse a row whose shape could not come from a sane feed.

    The page shows these fields as text and nothing here is executed, so the risk of a
    compromised feed is fabricated or garbage alerts on a public page, not code. A refused
    row refuses the whole refresh: fetch_alerts() raises, main() keeps the previous snapshot
    and the run leaves a ::warning::. Plausible fabricated rows still pass - this checks
    structure, size and time, it cannot vouch for content.
    """
    if not isinstance(row, dict):
        raise ValueError("row is not an object")
    if not isinstance(row.get("id"), (int, str)) or len(str(row["id"])) > 40:
        raise ValueError("id")
    if not str(row.get("location_uid", "")).isdigit() or len(str(row["location_uid"])) > 10:
        raise ValueError("location_uid")
    for field in ("location_title", "location_oblast"):
        value = row.get(field)
        if value is not None and (not isinstance(value, str) or len(value) > 120):
            raise ValueError(field)
    if not row.get("location_title"):
        raise ValueError("location_title is empty")
    began = _parse_utc(row.get("started_at"), "started_at")
    if began > now + timedelta(hours=1):
        raise ValueError("started_at is in the future")
    if row.get("finished_at") is not None and _parse_utc(row["finished_at"], "finished_at") < began:
        raise ValueError("finished_at precedes started_at")
    threats = row.get("threats") or []
    if not isinstance(threats, list) or len(threats) > 20:
        raise ValueError("threats")
    history = row.get("alert_level_history") or []
    if not isinstance(history, list) or len(history) > 50:
        raise ValueError("alert_level_history")
    for item in history:
        _parse_utc(item.get("started_at"), "alert_level_history.started_at")


def fetch_alerts(token, output, anchor):
    first = anchor - timedelta(days=7)
    start = datetime(first.year, first.month, first.day, tzinfo=KYIV).astimezone(timezone.utc)
    sources, regions, alerts = [], {}, {}
    cache_dir = output / "alert-sources"
    for index, (label, uid) in enumerate(ALERT_SOURCES):
        if index:
            time.sleep(32)  # history endpoint: at most two requests per minute
        url = f"https://api.alerts.in.ua/v1/regions/{uid}/alerts/month_ago.json"
        cache_path = cache_dir / f"{label}.json"
        cached = json.loads(cache_path.read_text(encoding="utf-8")) if cache_path.exists() else {}
        body, headers, unchanged = request_bytes(url, token, cached.get("lastModified"))
        if unchanged:
            rows = cached["rows"]
            last_modified = cached.get("lastModified")
        else:
            response = json.loads(body)
            rows = response["alerts"] if isinstance(response, dict) else response
            last_modified = headers.get("Last-Modified")
        if not isinstance(rows, list) or len(rows) > MAX_ALERT_ROWS_PER_SOURCE:
            raise RuntimeError(f"Alert feed for {label} is not a list of at most {MAX_ALERT_ROWS_PER_SOURCE} rows")
        now = utcnow()
        for row in rows:
            try:
                check_alert_row(row, now)
            except (ValueError, TypeError, AttributeError) as exc:
                raise RuntimeError(f"Alert feed for {label} has a malformed row ({exc}); keeping the prior snapshot")
        rows = [row for row in rows if not row.get("finished_at") or
                datetime.fromisoformat(row["finished_at"].replace("Z", "+00:00")) >= start]
        fetched = iso(utcnow())
        write_json(cache_path, {"lastModified": last_modified, "rows": rows})
        sources.append({"label": label, "fetchedUtc": fetched, "url": url})
        for row in rows:
            if row.get("alert_type") != "air_raid":
                continue
            began = datetime.fromisoformat(row["started_at"].replace("Z", "+00:00"))
            finished = datetime.fromisoformat(row["finished_at"].replace("Z", "+00:00")) if row.get("finished_at") else None
            if began > utcnow() + timedelta(days=7) or (finished and finished < start):
                continue
            region_uid = str(row["location_uid"])
            regions[region_uid] = {"uid": region_uid, "title": row["location_title"],
                                   "oblast": row.get("location_oblast") or row["location_title"]}
            alerts[str(row["id"])] = {
                "id": row["id"], "uid": region_uid, "startedAt": row["started_at"],
                "finishedAt": row.get("finished_at"), "level": row.get("alert_level"),
                "threats": sorted({item.get("threat_type", "unknown") for item in row.get("threats", [])}),
                "levelHistory": [{"level": item["level"], "startedAt": item["started_at"],
                                  "finishedAt": item.get("finished_at")}
                                 for item in row.get("alert_level_history", [])],
            }
    write_json(output / "alerts.json", {"sources": sources,
        "regions": sorted(regions.values(), key=lambda row: (row["oblast"], row["title"])),
        "alerts": sorted(alerts.values(), key=lambda row: row["startedAt"])})


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path, default=DATA)
    parser.add_argument("--gp-file", type=Path, help="Offline GP fixture for verification")
    parser.add_argument("--alerts-file", type=Path, help="Offline alert fixture for verification")
    parser.add_argument("--anchor", type=date.fromisoformat, help="Offline date for verification")
    args = parser.parse_args()
    output = args.output
    output.mkdir(parents=True, exist_ok=True)
    anchor = args.anchor or datetime.now(KYIV).date()
    token = os.environ.get("ALERTS_API_TOKEN")
    if args.gp_file:
        records = json.loads(args.gp_file.read_text(encoding="utf-8"))
    else:
        records = fetch_gp()
    records, decayed, excluded = select_tracked(records, None if args.gp_file else satcat_decay_date)
    if not args.gp_file:
        write_json(output / "latest-gp.json", {"fetchedUtc": iso(utcnow()), "records": records,
                                               "decayed": decayed, "excluded": excluded})
        daily = output / "gp-daily" / f"{anchor.isoformat()}.json"
        now = utcnow()
        noon = datetime(anchor.year, anchor.month, anchor.day, 12, tzinfo=timezone.utc)
        previous = json.loads(daily.read_text(encoding="utf-8")) if daily.exists() else None
        if not previous or abs((now - noon).total_seconds()) < abs((datetime.fromisoformat(previous["fetchedUtc"].replace("Z", "+00:00")) - noon).total_seconds()):
            write_json(daily, {"fetchedUtc": iso(now), "records": records})
    for offset in range(-7, 8):
        target = anchor + timedelta(days=offset)
        path = output / f"{target.isoformat()}.json"
        daily = output / "gp-daily" / f"{target.isoformat()}.json"
        if target < anchor and not args.gp_file:
            if daily.exists():
                historical = json.loads(daily.read_text(encoding="utf-8"))["records"]
                write_day(target, historical, anchor, output)
            elif not path.exists():
                raise RuntimeError(f"Missing historical day {target}; retaining prior release")
        else:
            write_day(target, records, anchor, output)
    alerts_status = "retained"
    alerts_path = output / "alerts.json"
    if args.alerts_file:
        shutil.copyfile(args.alerts_file, output / "alerts.json")
        alerts_status = "fixture"
    elif token:
        try:
            fetch_alerts(token, output, anchor)
            alerts_status = "updated"
        except Exception as exc:
            if not alerts_path.exists():
                raise
            print(f"::warning::Alert refresh failed; retaining previous snapshot: {exc}")
            alerts_status = "failed, retained"
    elif not alerts_path.exists():
        write_json(alerts_path, {"sources": [], "regions": [], "alerts": []})
        alerts_status = "unavailable"
    if alerts_status not in ("updated", "fixture"):
        # Without ALERTS_API_TOKEN the alerts silently froze at the first manual snapshot
        # (2026-11-23) while every run reported success. Say so in the run's annotations.
        snapshot = json.loads(alerts_path.read_text(encoding="utf-8")).get("sources") or []
        newest = max((s.get("fetchedUtc", "") for s in snapshot), default="never")
        reason = "ALERTS_API_TOKEN is not set" if not token else "the refresh failed"
        print(f"::warning::Alerts not refreshed ({reason}); the published snapshot dates from {newest}")
    for stale in output.glob("20??-??-??.json"):
        if not anchor - timedelta(days=7) <= date.fromisoformat(stale.stem) <= anchor + timedelta(days=7):
            stale.unlink()
    for stale in (output / "gp-daily").glob("20??-??-??.json"):
        if date.fromisoformat(stale.stem) < anchor - timedelta(days=7):
            stale.unlink()
    write_json(output / "manifest.json", {
        "generatedUtc": iso(utcnow()), "anchorDate": anchor.isoformat(),
        "firstDate": (anchor - timedelta(days=7)).isoformat(),
        "lastDate": (anchor + timedelta(days=7)).isoformat(),
        "historicalSource": "daily public GP snapshots", "forecastSource": iso(utcnow()),
        "sampleIntervalSeconds": 60,
        "alertsStatus": alerts_status,
        "trackedObjects": len(records),
        "decayedObjects": [entry["id"] for entry in decayed],
        "excludedObjects": [entry["id"] for entry in excluded],
    })
    print(f"Updated {anchor.isoformat()}: {len(records)} tracked objects "
          f"({len(decayed)} decayed, {len(excluded)} not satellites), 15 day files, alerts {alerts_status}")


if __name__ == "__main__":
    main()
