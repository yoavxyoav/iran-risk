#!/usr/bin/env python3
"""Validate, append, and publish a daily public report from this checkout."""
import argparse
import fcntl
import json
import os
import subprocess
import tempfile
from datetime import date, datetime, timedelta
from pathlib import Path
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo

from jsonschema import Draft202012Validator, FormatChecker

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "docs" / "iran-risk-data.json"
SCHEMA = DATA.with_name("iran-risk-data.schema.json")
PROMPT = ROOT / "scripts" / "research.md"
ZONE = ZoneInfo("Asia/Jerusalem")
RESPONSE_SCHEMA = {
    "type": "object",
    "properties": {"updateJson": {"type": "string"}},
    "required": ["updateJson"],
    "additionalProperties": False,
}


def git(*args):
    return subprocess.check_output(["git", "-C", str(ROOT), *args], text=True).strip()


def validate_urls(payload):
    report = payload["report"]
    summary = report["summary"]
    urls = list(summary["sourceUrls"])
    for item in summary.get("items", []):
        urls.extend(item["sourceUrls"])
    for observation in payload["marketObservations"]:
        urls.append(observation["contractUrl"])
    if not summary["sourceUrls"]:
        raise ValueError("The update has no attributable research sources")
    for url in urls:
        if not url:
            raise ValueError("A market observation is missing its contract URL")
        parsed = urlsplit(url)
        host = parsed.hostname or ""
        if (
            parsed.scheme not in ("https", "http")
            or "." not in host
            or host.endswith((".local", ".internal"))
            or parsed.username
            or parsed.password
        ):
            raise ValueError("The update contains a non-public source URL")


def add_report(data, schema, payload, now):
    if set(payload) != {"report", "marketObservations"}:
        raise ValueError("Unexpected update fields")
    today = now.date()
    key = today.isoformat()
    if key in data["reports"]:
        raise ValueError(f"A report already exists for {key}")
    report = payload["report"]
    report["publishedAt"] = now.isoformat(timespec="seconds")
    last_day = today + timedelta(days=(5 - today.weekday()) % 7)
    dates = [(today + timedelta(days=i)).isoformat() for i in range((last_day - today).days + 1)]
    if report.get("weekEndsOn") != last_day.isoformat():
        raise ValueError("The report must end on the current local Saturday")
    if [point["targetDate"] for point in report["forecast"]] != dates:
        raise ValueError("Forecast must list every remaining local date in order")

    data["reports"][key] = report
    data["marketObservations"][key] = payload["marketObservations"]
    for sample in payload["marketObservations"]:
        observed = datetime.fromisoformat(sample["observedAt"]).astimezone(ZONE)
        deadline = datetime.fromisoformat(sample["eventWindowEndsAt"]).astimezone(ZONE)
        if (
            observed.date() != today
            or observed > now + timedelta(minutes=2)
            or not observed < deadline
            or deadline.date() > last_day
            or sample["targetDate"] not in dates
            or not sample["withinReportWeek"]
        ):
            raise ValueError("Market deadline or sampling date is outside the current local week")
        if sample.get("bidCents", 0) > sample.get("askCents", 100):
            raise ValueError("Market order book is crossed")

    complete = True
    totals = {}
    for scenario in data["scenarios"]:
        estimates = [point["estimates"][scenario] for point in report["forecast"]]
        for estimate in estimates:
            if estimate is not None and not 0 <= estimate["minPct"] <= estimate["maxPct"] <= 100:
                raise ValueError("Daily probability bounds are invalid")
        if any(estimate is None for estimate in estimates):
            complete = False
            totals[scenario] = None
            continue
        totals[scenario] = {
            bound: round(sum(estimate[bound] for estimate in estimates), 4)
            for bound in ("minPct", "maxPct")
        }
    report["cumulativeThroughEndOfWeek"] = totals
    report["coverage"] = "all_daily_targets" if complete else "partial"
    data["noPublishedUpdateDates"] = [day for day in data["noPublishedUpdateDates"] if day != key]
    Draft202012Validator(schema, format_checker=FormatChecker()).validate(data)
    validate_urls(payload)
    return data


def research(schema, started):
    week_end = started.date() + timedelta(days=(5 - started.weekday()) % 7)
    with tempfile.TemporaryDirectory(prefix="iran-risk-research-") as temporary:
        work = Path(temporary)
        output_schema = work / "response.schema.json"
        output_schema.write_text(json.dumps(RESPONSE_SCHEMA), encoding="utf-8")
        response = work / "response.json"
        prompt = (
            PROMPT.read_text(encoding="utf-8")
            + f"\nמועד הבדיקה בשעון ישראל: {started.isoformat(timespec='seconds')}. "
            + f"שבת האחרונה בחלון: {week_end.isoformat()}.\n"
            + json.dumps(schema, ensure_ascii=False)
        )
        subprocess.run(
            ["codex", "-a", "never", "exec", "-C", temporary, "--skip-git-repo-check",
             "--sandbox", "read-only", "--ignore-user-config", "--ephemeral",
             "-c", 'web_search="live"', "--output-schema", str(output_schema),
             "--output-last-message", str(response), "-"],
            input=prompt, text=True, stdout=subprocess.DEVNULL, check=True, timeout=1200,
        )
        return json.loads(json.loads(response.read_text(encoding="utf-8"))["updateJson"])


def write_data(data):
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=DATA.parent, delete=False) as stream:
        path = Path(stream.name)
        json.dump(data, stream, ensure_ascii=False, indent=2)
        stream.write("\n")
    path.chmod(DATA.stat().st_mode & 0o777)
    os.replace(path, DATA)


def run(args):
    if not args.check_only:
        if git("branch", "--show-current") != "main" or git("status", "--porcelain"):
            raise RuntimeError("Publish from a clean, dedicated main checkout")
        git("fetch", "origin", "main")
        git("merge", "--ff-only", "origin/main")
    schema = json.loads(SCHEMA.read_text(encoding="utf-8"))
    data = json.loads(DATA.read_text(encoding="utf-8"))
    started = datetime.now(ZONE)
    if args.check_only and not args.input:
        Draft202012Validator(schema, format_checker=FormatChecker()).validate(data)
        print(f"Validated archive: {len(data['reports'])} reports")
        return
    key = started.date().isoformat()
    if key in data["reports"] and not args.check_only:
        git("push", "origin", "main")
        print(f"Report for {key} already available")
        return
    payload = json.loads(args.input.read_text(encoding="utf-8")) if args.input else research(schema, started)
    now = datetime.now(ZONE)
    if now.date() != started.date():
        raise RuntimeError("The forecast crossed local midnight and must be rerun")
    updated = add_report(data, schema, payload, now)
    if args.check_only:
        print(f"Validated candidate for {key}")
        return
    write_data(updated)
    git("add", "--", str(DATA))
    git("-c", "user.name=Iran Risk Reports", "-c", "user.email=iran-risk-updater@users.noreply.github.com",
        "commit", "-m", f"Publish Iran risk report for {key}")
    git("push", "origin", "main")
    print(f"Published {key}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, help="Validate or publish a researched update from a JSON file")
    parser.add_argument("--check-only", action="store_true", help="Validate without writing or publishing")
    args = parser.parse_args()
    if args.check_only:
        run(args)
        return
    lockfile = Path(git("rev-parse", "--absolute-git-dir")) / "iran-risk-update.lock"
    with lockfile.open("w", encoding="utf-8") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        run(args)


if __name__ == "__main__":
    main()
