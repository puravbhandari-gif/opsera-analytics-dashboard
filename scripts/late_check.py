"""Daily late-post DM (Purav, 21 Dec 2026): at most one Slack DM a day, at 10am India time, listing every scheduled post
that was late or skipped in the 24 hours before it, with the reason for each. Replaces the hourly one-DM-per-miss check
(16 to 21 Dec 2026), which also replaced the old Monday update check.

- The 24 hours: due times from 08:00 India time yesterday to 08:00 today, so a post is at least 2 hours past due
  when it's judged and no day is covered twice.
- The Monday update: due Mon 07:47 India time. Done when main has its "Update numbers <date>" commit.
- The weekly numbers post: due Tue 10:47 India time, from 22 Dec 2026. Done when data/posts_log.json has the week.
- The Tuesday demo requests post: due Tue 8:00am Pacific. Done when data/posts_log.json has the week.
- The daily content alert: due 09:37 India time. Never listed on a day with nothing new: a run that printed
  "Nothing new today." is skipped, and if no run happened the alert is checked without posting.
- Late means it went out more than 2 hours after it was due. Why: when GitHub started the first run, or why that run
  didn't post (its stop line or error line). Skipped means it still hasn't gone out.
- One DM a day ("digest:<date>" in data/posts_log.json); nothing to list means no DM.
- Run with --dry-run to print the DM instead of sending it. LATE_CHECK_NOW (an ISO time in UTC) pretends it's then.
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
GRACE = dt.timedelta(hours=2)
WEEKLY_FROM = dt.date(2026, 12, 22)
# Two-source check (Purav, 22 Dec 2026): Google Analytics demo form sends against HubSpot DG-Demo Requests, each full week.
# Approved 22 Dec 2026: sent once for a week, when its gap is 3 or more, in Purav's wording and under its own heading. It waits
# until both files cover the week's Sunday to the end in Pacific time (Monday's update can stop at Saturday), so it goes out
# on Tuesday, or on Wednesday after Tuesday's refresh.
TWO_SOURCE_ON = True
TWO_SOURCE_GAP = 3
DATA = Path(__file__).resolve().parent.parent / "data"


def two_source_line(sunday):
    """One line when the gap between the 2 sources in the week ending `sunday` is 3 or more; else None."""
    try:
        v, d = (json.loads((DATA / n).read_text()) for n in ("visitors.json", "demo_campaign.json"))
        ga = {r["date"]: r["sends"] for r in v["demo_form"]}
        hs = {r["date"]: r["requests"] for r in d["daily"]}
        if min(v["end_date"], d["end_date"]) < sunday.isoformat():   # both end on the last whole Pacific day
            return None
    except (OSError, KeyError, ValueError):
        return None
    def week(end):
        days = [(end - dt.timedelta(days=i)).isoformat() for i in range(7)]
        return sum(ga.get(d, 0) for d in days), sum(hs.get(d, 0) for d in days)
    g, h = week(sunday)
    if abs(g - h) < TWO_SOURCE_GAP:
        return None
    return f"Demo requests: Google Analytics counted {g}, HubSpot counted {h}."


def day_month(d):
    return f"{d.day} {MONTHS[d.month - 1]}"


def week_name(sunday):
    monday = sunday - dt.timedelta(days=6)
    return f"{monday.day} to {day_month(sunday)}" if monday.month == sunday.month else f"{day_month(monday)} to {day_month(sunday)}"


def india(t):
    t = t.astimezone(INDIA)
    return f"{DAYS[t.weekday()]} {day_month(t)} at {t:%H:%M}"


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


def first_run(workflows, due, event=None):
    """The first run of these workflows started at or after the due time, or None."""
    rs = []
    for wf in workflows:
        rs += runs_since(wf, due, event if wf == "update.yml" else None)
    return min(rs, key=lambda r: r["created_at"]) if rs else None


def started(run):
    return dt.datetime.fromisoformat(run["created_at"].replace("Z", "+00:00"))


def hours(delta):
    m = round(delta.total_seconds() / 60)
    h, m = divmod(m, 60)
    out = [f"{h} hour{'s' if h != 1 else ''}"] if h else []
    return " ".join(out + ([f"{m} minute{'s' if m != 1 else ''}"] if m or not h else []))


def late_why(workflows, due, event=None):
    """Why something that went out late was late: GitHub started late, or the first run didn't post."""
    r = first_run(workflows, due, event)
    if r is None:
        return "it went out without a scheduled run"
    if started(r) - due > GRACE:
        return "GitHub started the run late"
    return f"the first run at {india(started(r))[-5:]} didn't post because {reason(r).removeprefix('the run ')}"


def skip_why(workflows, due, event=None):
    """(reason, link) for something that still hasn't gone out."""
    rs = []
    for wf in workflows:
        rs += runs_since(wf, due, event if wf == "update.yml" else None)
    if not rs:
        return "GitHub hasn't started the run yet", None
    if any(r["status"] != "completed" for r in rs):
        return "a run is going now", None
    r = max(rs, key=lambda x: x["created_at"])
    return reason(r), r["html_url"]


def run_log(run):
    try:
        return gh("run", "view", str(run["id"]), "-R", REPO, "--log")
    except RuntimeError:
        return ""


def alert_has_new():
    """Whether the content alert would post anything now, checked without posting. None if it can't be checked."""
    r = subprocess.run([sys.executable, str(Path(__file__).resolve().parent / "publish_alerts.py"), "--dry-run"],
                       capture_output=True, text=True)
    if r.returncode:
        return None
    return "Nothing new today." not in r.stdout


def window(now):
    """(anchor, start, end): the 10am India time this DM belongs to, and the due times it covers."""
    t = now.astimezone(INDIA)
    anchor = dt.datetime(t.year, t.month, t.day, 10, 0, tzinfo=INDIA)
    if anchor > t:
        anchor -= dt.timedelta(days=1)
    end = anchor - GRACE
    return anchor, end - dt.timedelta(days=1), end


def dues(start, end, weekday, hour, minute, zone):
    """Due times in [start, end): weekday 0 is Monday, None for every day."""
    out = []
    d = start.astimezone(zone).date() - dt.timedelta(days=1)
    while d <= end.astimezone(zone).date():
        due = dt.datetime(d.year, d.month, d.day, hour, minute, tzinfo=zone)
        if (weekday is None or d.weekday() == weekday) and start <= due < end:
            out.append(due.astimezone(UTC))
        d += dt.timedelta(days=1)
    return out


def item(name, due, done_at, workflows, event=None, ran=False):
    """One line, or None when it went out on time. ran: say "ran" instead of "went out" (the Monday update)."""
    went, hasnt = ("ran", "hasn't run") if ran else ("went out", "hasn't gone out")
    if done_at is not None:
        if done_at - due <= GRACE:
            return None
        return (f"{name}: due {india(due)}, {went} {india(done_at)}, {hours(done_at - due)} late. "
                f"Why: {late_why(workflows, due, event)}.")
    because, link = skip_why(workflows, due, event)
    return f"{name}: due {india(due)}, {hasnt}. Why: {because}." + (f" Run: {link}" if link else "")


def checks(now):
    _, start, end = window(now)
    lines = []
    commits = subprocess.run(["git", "log", f"--since={(start - dt.timedelta(days=1)).isoformat()}", "--format=%cI %s", "origin/main"],
                             capture_output=True, text=True).stdout.splitlines()
    for due in dues(start, end, 0, 7, 47, INDIA):
        day = due.astimezone(INDIA).date().isoformat()
        times = [dt.datetime.fromisoformat(c.split(" ", 1)[0]) for c in commits if c.split(" ", 1)[1:] == [f"Update numbers {day}"]]
        lines.append((due, item("Monday dashboard update", due, min(times) if times else None, ["update.yml"], ran=True)))
    for due in dues(start, end, 1, 10, 47, INDIA):
        sunday = due.astimezone(INDIA).date() - dt.timedelta(days=2)
        if sunday + dt.timedelta(days=2) < WEEKLY_FROM:
            continue
        rec = posts_log.load().get(f"weekly:{sunday}")
        at = dt.datetime.fromisoformat(rec["at"]) if rec else None
        lines.append((due, item(f"Weekly numbers post for {week_name(sunday)}", due, at,
                                ["update.yml", "weekly-post.yml"], "workflow_dispatch")))
    for due in dues(start, end, 1, 8, 0, PACIFIC):
        sunday = due.astimezone(PACIFIC).date() - dt.timedelta(days=2)
        rec = posts_log.load().get(f"demo:{sunday}")
        at = dt.datetime.fromisoformat(rec["at"]) if rec else None
        lines.append((due, item(f"Tuesday demo requests post for {week_name(sunday)}", due, at, ["demand-gen-post.yml"])))
    for due in dues(start, end, None, 9, 37, INDIA):
        runs = [r for r in runs_since("publish-alerts.yml", due) if r["status"] == "completed" and r["conclusion"] == "success"]
        runs.sort(key=lambda r: r["created_at"])
        if runs:
            log = run_log(runs[0])
            if "Nothing new today." in log or "Posted" not in log:
                continue          # nothing new that day: never listed
            lines.append((due, item("Daily content alert", due, started(runs[0]), ["publish-alerts.yml"])))
        else:
            new = alert_has_new()
            if new is False:
                continue          # nothing new to post: never listed
            because, link = skip_why(["publish-alerts.yml"], due)
            extra = " New pieces are waiting." if new else " It couldn't be checked for new pieces."
            lines.append((due, f"Daily content alert: due {india(due)}, hasn't gone out. Why: {because}.{extra}"
                               + (f" Run: {link}" if link else "")))
    return [x for _, x in sorted(lines, key=lambda d: d[0]) if x]


def main():
    dry = "--dry-run" in sys.argv
    now = dt.datetime.fromisoformat(os.environ["LATE_CHECK_NOW"]).replace(tzinfo=UTC) if os.environ.get("LATE_CHECK_NOW") else dt.datetime.now(UTC)
    anchor, _, _ = window(now)
    key = f"digest:{anchor.date()}"
    if posts_log.posted(key) and not dry:
        print(f"The daily late-post DM for {day_month(anchor.date())} already went out.")
        return
    lines = checks(now)
    today = now.astimezone(INDIA).date()
    sunday = today - dt.timedelta(days=today.weekday() + 1)
    two_key = f"two-source:{sunday}"
    extra = two_source_line(sunday) if TWO_SOURCE_ON and (dry or not posts_log.posted(two_key)) else None   # once a week
    if dry:   # shows the no-posting content check works, for when an alert never ran
        new = alert_has_new()
        print("Content alert checked without posting: " + {True: "new pieces are waiting.", False: "nothing new.", None: "couldn't be checked."}[new])
    if not lines and not extra:
        print(f"Daily late-post check for {india(anchor)}: nothing late or skipped, so no DM.")
        return
    parts = []
    if lines:
        parts.append(f"Late or skipped posts, 24 hours to {india(anchor)} India time:\n" + "\n".join(f"- {x}" for x in lines))
    if extra:
        parts.append(f"Demo request check, {week_name(sunday)}:\n- {extra}")
    text = "\n\n".join(parts)
    print(text)
    if dry:
        return
    from slack_send import send
    send(text, "core", "SLACK_WEBHOOK_LATE")   # SLACK_TEST=true in the workflow: always Purav's DM, never a channel
    posts_log.record(key)
    if extra:
        posts_log.record(two_key)
    print("Sent.")


if __name__ == "__main__":
    main()
