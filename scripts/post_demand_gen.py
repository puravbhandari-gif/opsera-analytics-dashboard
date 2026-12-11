"""Every Tuesday at 8am Pacific, post last week's demo requests to #demand-gen-team in Slack.
Needs the SLACK_WEBHOOK_DEMAND_GEN env var (a GitHub secret: a Slack incoming webhook for that channel).
Run with --dry-run to print the message instead of posting it.

Agreed with Purav on 11 Dec 2026:
- Last full Monday-to-Sunday week against the week before: the number the Leads tab shows for "Week by week"
  (Google Analytics, demo form), from the same data the Monday update saved.
- 2 or 3 short lines with the Leads tab link. No names or company names.
- Only after Monday's update has run: the data has to reach the Sunday just gone. If anything doesn't add up,
  nothing is posted and the run says why.
"""
import datetime as dt
import json
import os
import re
import sys
from pathlib import Path
from zoneinfo import ZoneInfo

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_for_claude import last_full_day_pacific, periods, total  # noqa: E402  (the dashboard's own week rules)
from post_slack import week_name  # noqa: E402

DATA = Path(__file__).resolve().parent.parent / "data"
LEADS_LINK = "https://puravbhandari-gif.github.io/opsera-analytics-dashboard/#leads?period=week"
PACIFIC = ZoneInfo("America/Los_Angeles")


def stop(msg):
    print(f"Not posting to Slack: {msg}", file=sys.stderr)
    sys.exit(1)


def message(today=None):
    leads = json.loads((DATA / "leads.json").read_text())
    today = today or dt.datetime.now(PACIFIC).date()
    last = last_full_day_pacific(leads["end_date"], leads["pulled_at"])
    full = [w for w in periods("week", leads["start_date"], last) if w["so_far"] == "no"]
    if len(full) < 2:
        stop("there aren't 2 full weeks of demo requests yet.")
    cur, prev = full[-1], full[-2]
    sunday = today - dt.timedelta(days=(today.weekday() + 1) % 7 or 7)   # the Sunday just gone
    if os.environ.get("WEEK_ENDING"):
        sunday = dt.date.fromisoformat(os.environ["WEEK_ENDING"])
        i = next((n for n, w in enumerate(full) if w["end"] == sunday.isoformat()), None)
        if not i:
            stop(f"{sunday} isn't the Sunday of a full week with a week before it in the data.")
        cur, prev = full[i], full[i - 1]
    if cur["end"] != sunday.isoformat():
        stop(f"the saved numbers end on {cur['end']}, not on Sunday {sunday}. Monday's update hasn't run yet.")

    counts = [total(leads["daily"], "demo", w["start"], w["end"]) for w in (cur, prev)]
    if any(c < 0 or c != int(c) for c in counts):
        stop(f"the demo request counts ({counts}) aren't whole numbers of 0 or more.")
    now, before = (int(c) for c in counts)
    if before:
        change = (now - before) / before * 100
        trend = "no change" if abs(change) < 0.05 else f"{change:+.1f}%"
    else:
        trend = "no demo requests the week before"
    return "\n".join([
        f"Demo requests, week of {week_name(cur['start'], cur['end'])}: {now:,} (week before {before:,}, {trend}).",
        "Source: Google Analytics, website demo form, the same as the Leads tab.",
        f"Leads tab: {LEADS_LINK}",
    ])


def main():
    text = message()
    if "--dry-run" in sys.argv:
        print(text)
        return
    secret = os.environ.get("SLACK_WEBHOOK_DEMAND_GEN") or ""
    # Only the address is used, and it's never printed: the run log is public and it would let anyone post to the channel.
    found = re.search(r"https://hooks\.slack\.com/services/[A-Za-z0-9/_-]+", secret)
    if not found:
        sys.exit("SLACK_WEBHOOK_DEMAND_GEN doesn't contain a Slack webhook address (https://hooks.slack.com/services/...), so nothing was posted.")
    try:
        r = requests.post(found.group(0), json={"text": text}, timeout=30)
    except requests.RequestException as e:
        sys.exit(f"Couldn't reach Slack ({type(e).__name__}), so nothing was posted.")
    if r.status_code != 200:
        sys.exit(f"Slack returned {r.status_code}, so nothing was posted.")
    print("Posted to Slack:\n" + text)


if __name__ == "__main__":
    main()
