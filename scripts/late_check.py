"""Late-post check (Purav, 16 Dec 2026): if a scheduled post or the Monday update hasn't gone out within 2 hours of when
it's due, send Purav one Slack DM saying which one and why. Runs on GitHub's hourly schedule (outside timer parked 16 Dec 2026).
It replaces the Monday update check, removed 16 Dec 2026.

- The Monday update: due Mon 07:47 India time. Done when main has its "Update numbers <date>" commit.
- The weekly numbers post: due Tue 10:47 India time, from 22 Dec 2026. Done when data/posts_log.json has the week.
- The Tuesday demo requests post: due Tue 8:00am Pacific. Done when data/posts_log.json has the week.
- The daily content alert: due 09:37 India time. Done when that day's run passed (on a day with nothing new it posts
  nothing, by design, so only a run that didn't happen or failed is reported).
- Why: GitHub hasn't started the run, the run stopped on purpose (with its reason), or it failed (with its error line).
  A run still going isn't reported yet.
- Each miss is reported once ("warned:" keys in data/posts_log.json). Only misses due in the last 26 hours count.
- Run with --dry-run to print the DMs instead of sending them. LATE_CHECK_NOW (an ISO time in UTC) pretends it's then.
"""
import datetime as dt
import json
import os
import re
import subprocess
import sys
from pathlib import Path
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).resolve().parent))
import posts_log  # noqa: E402

REPO = os.environ.get("GITHUB_REPOSITORY", "puravbhandari-gif/opsera-analytics-dashboard")
INDIA, PACIFIC, UTC = ZoneInfo("Asia/Kolkata"), ZoneInfo("America/Los_Angeles"), dt.timezone.utc
MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
GRACE, WINDOW = dt.timedelta(hours=2), dt.timedelta(hours=26)
WEEKLY_FROM = dt.date(2026, 12, 22)


def day_month(d):
    return f"{d.day} {MONTHS[d.month - 1]}"


def week_name(sunday):
    monday = sunday - dt.timedelta(days=6)
    return f"{monday.day} to {day_month(sunday)}" if monday.month == sunday.month else f"{day_month(monday)} to {day_month(sunday)}"


def india(t):
    t = t.astimezone(INDIA)
    return f"{DAYS[t.weekday()]} {day_month(t)} at {t:%H:%M}"


def last_due(now, weekday, hour, minute, zone):
    """The latest due time on or before now - 2 hours: weekday 0 is Monday, None for every day, in the given time zone."""
    t = (now - GRACE).astimezone(zone)
    for back in range(8):
        d = (t - dt.timedelta(days=back)).date()
        if weekday is not None and d.weekday() != weekday:
            continue
        due = dt.datetime(d.year, d.month, d.day, hour, minute, tzinfo=zone)
        if due <= now - GRACE:
            return due.astimezone(UTC)
    return None


def gh(*args):
    r = subprocess.run(["gh", *args], capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(f"gh {args[0]} failed: {r.stderr.strip()[:200]}")
    return r.stdout


def runs_since(workflow, since, event=None):
    q = f"repos/{REPO}/actions/workflows/{workflow}/runs?created=>={since.strftime('%Y-%m-%dT%H:%M:%SZ')}&per_page=20"
    if event:
        q += f"&event={event}"
    return json.loads(gh("api", q)).get("workflow_runs", [])


def reason(run):
    """Why a finished run didn't post, from its log: the stop line the scripts print, else the first error line."""
    try:
        log = gh("run", "view", str(run["id"]), "-R", REPO, "--log")
    except RuntimeError:
        log = ""
    lines = [re.sub(r"^.*?\d{4}-\d{2}-\d{2}T[\d:.]+Z ", "", x) for x in log.splitlines()]
    for pat, say in [(r"Not posting to Slack: (.+)", "the run stopped on purpose because {}"),
                     (r"Demo requests not updated: (.+)", "the run stopped on purpose because {}"),
                     (r"STOPPED: private data found", "the privacy check found private data, so nothing was published or posted")]:
        for x in lines:
            m = re.search(pat, x)
            if m:
                return say.format(m.group(1).rstrip(".")) if "{}" in say else say
    for x in lines:
        m = re.search(r"##\[error\](.+)", x)
        if m and "exit code" not in m.group(1):
            return f'the run failed with "{m.group(1).strip()[:160]}"'
    return "the run failed" if run.get("conclusion") == "failure" else "the run finished without posting"


def why(workflows, due, event=None):
    """(still running, reason, run link) from the newest run since the due time of the first workflow that has one."""
    for wf in workflows:
        rs = runs_since(wf, due, event if wf == "update.yml" else None)
        if not rs:
            continue
        if any(r["status"] != "completed" for r in rs):
            return True, None, None
        r = max(rs, key=lambda x: x["created_at"])
        return False, reason(r), r["html_url"]
    return False, "GitHub hasn't started the run yet", None


def checks(now):
    out = []
    # The Monday update: Mon 07:47 India time
    due = last_due(now, 0, 7, 47, INDIA)
    if due and now - due <= WINDOW:
        day = due.date().isoformat()
        subjects = subprocess.run(["git", "log", f"--since={due.isoformat()}", "--format=%s", "origin/main"],
                                  capture_output=True, text=True).stdout.splitlines()
        if f"Update numbers {day}" not in subjects:
            out.append((f"update:{day}", f"Late update: the Monday dashboard update hasn't run. It was due {india(due)} India time.",
                        ["update.yml"], due, None))
    # The weekly numbers post: Tue 10:47 India time, from 22 Dec 2026
    due = last_due(now, 1, 10, 47, INDIA)
    if due and now - due <= WINDOW and due.date() >= WEEKLY_FROM:
        sunday = due.astimezone(INDIA).date() - dt.timedelta(days=2)
        if not posts_log.posted(f"weekly:{sunday}"):
            out.append((f"weekly:{sunday}", f"Late post: the weekly numbers post for {week_name(sunday)} hasn't gone out. It was due {india(due)} India time.",
                        ["update.yml", "weekly-post.yml"], due, "workflow_dispatch"))
    # The Tuesday demo requests post: Tue 8:00am Pacific
    due = last_due(now, 1, 8, 0, PACIFIC)
    if due and now - due <= WINDOW:
        sunday = due.astimezone(PACIFIC).date() - dt.timedelta(days=2)
        if not posts_log.posted(f"demo:{sunday}"):
            out.append((f"demo:{sunday}", f"Late post: the Tuesday demo requests post hasn't gone out. It was due {india(due)} India time.",
                        ["demand-gen-post.yml"], due, None))
    # The daily content alert: 09:37 India time
    due = last_due(now, None, 9, 37, INDIA)
    if due and now - due <= WINDOW:
        rs = runs_since("publish-alerts.yml", due)
        if not any(r["status"] == "completed" and r["conclusion"] == "success" for r in rs):
            out.append((f"alert:{due.date()}", f"Late post: the daily content alert hasn't run today. It was due at {india(due)[-5:]} India time.",
                        ["publish-alerts.yml"], due, None))
    return out


def main():
    dry = "--dry-run" in sys.argv
    now = dt.datetime.fromisoformat(os.environ["LATE_CHECK_NOW"]).replace(tzinfo=UTC) if os.environ.get("LATE_CHECK_NOW") else dt.datetime.now(UTC)
    sent = 0
    for key, first, workflows, due, event in checks(now):
        if posts_log.posted(f"warned:{key}") and not dry:
            continue
        running, because, link = why(workflows, due, event)
        if running:
            print(f"{key}: a run is still going, so no DM yet.")
            continue
        text = f"{first} Why: {because}." + (f" Run: {link}" if link else "")
        if dry:
            print(text)
            continue
        from slack_send import send
        send(text, "core", "SLACK_WEBHOOK_LATE")   # SLACK_TEST=true in the workflow: always Purav's DM, never a channel
        posts_log.record(f"warned:{key}")
        sent += 1
        print(f"Sent: {text}")
    print(f"Late-post check at {now:%Y-%m-%d %H:%M} UTC: {sent} DM{'s' if sent != 1 else ''} sent.")


if __name__ == "__main__":
    main()
