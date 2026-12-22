"""After the Monday update, post the top numbers and the dashboard link to #core-marketing-team in Slack.
Needs the SLACK_WEBHOOK_URL env var (a GitHub secret: a Slack incoming webhook for that channel).
Run with --dry-run to print the message instead of posting it.

Agreed with Purav on 28 Oct 2026:
- The numbers are the last full Monday-to-Sunday week against the week before, the same as the dashboard's cards.
- Each line names its source. Sources are never added together. No emojis.
- If a number doesn't add up, or this week's Google numbers are missing, nothing is posted and the run says why.
- Demo requests, one source everywhere (Purav, 16 Dec 2026): people added to the DG-Demo Requests campaign in HubSpot
  (data/demo_campaign.json), the same as the Tuesday #demand-gen-team post. Google Analytics form sends are not used here.
- The "already posted" record (data/posts_log.json, 16 Dec 2026): a week that has gone out is never posted again. Test
  posts to Purav's DM are not recorded.
"""
import datetime as dt
import json
import os
import re
import sys
from pathlib import Path

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_for_claude import last_full_day_pacific, periods, total  # noqa: E402  (the dashboard's own week rules)
import posts_log  # noqa: E402

DATA = Path(__file__).resolve().parent.parent / "data"
DASHBOARD = "https://puravbhandari-gif.github.io/opsera-analytics-dashboard/"
MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]


def stop(msg):
    print(f"Not posting to Slack: {msg}", file=sys.stderr)
    sys.exit(1)


def day_name(d):
    return f"{int(d[8:])} {MONTHS[int(d[5:7]) - 1]}"


def week_name(a, b):
    first = str(int(a[8:])) if a[5:7] == b[5:7] else day_name(a)   # "19 to 25 Oct 2026", like the dashboard
    return f"{first} to {day_name(b)} {b[:4]}"


def line(label, cur, prev, source):
    if prev:
        change = (cur - prev) / prev * 100
        trend = "no change" if abs(change) < 0.05 else f"{change:+.1f}%"
        return f"- {label}: {cur:,} (week before {prev:,}, {trend}). {source}."
    return f"- {label}: {cur:,} (week before {prev:,}). {source}."


def message():
    ga = json.loads((DATA / "analytics.json").read_text())
    if not (DATA / "demo_campaign.json").exists():
        stop("HubSpot's demo requests haven't been pulled yet.")
    demo = json.loads((DATA / "demo_campaign.json").read_text())
    gsc = json.loads((DATA / "search_console.json").read_text())
    hub = json.loads((DATA / "hubspot.json").read_text())

    last = last_full_day_pacific(ga["end_date"], ga["pulled_at"])
    full = [w for w in periods("week", ga["start_date"], last) if w["so_far"] == "no"]
    if len(full) < 2:
        stop("there aren't 2 full weeks of Google Analytics numbers yet.")
    cur, prev = full[-1], full[-2]
    ending = os.environ.get("WEEK_ENDING")   # optional, to send a given Monday-to-Sunday week, e.g. a post that was missed
    if ending:
        i = next((n for n, w in enumerate(full) if w["end"] == ending), None)
        if not i:
            stop(f"{ending} isn't the Sunday of a full week with a week before it in the data.")
        cur, prev = full[i], full[i - 1]
    if gsc["last_day_with_data"] < cur["end"]:
        stop(f"Search Console only goes to {day_name(gsc['last_day_with_data'])}, before the week ends on {day_name(cur['end'])}.")
    if demo["end_date"] < cur["end"]:
        stop(f"HubSpot's demo requests only go to {day_name(demo['end_date'])}, before the week ends on {day_name(cur['end'])}.")

    def both(rows, key, keep=lambda r: True):
        return [round(total(rows, key, w["start"], w["end"], keep)) for w in (cur, prev)]

    visits, engaged = both(ga["daily"], "sessions"), both(ga["daily"], "engagedSessions")
    robots = both(ga.get("email_robots_daily", []), "robots")   # the dashboard's "Without email robots" rule
    without = [v - r for v, r in zip(visits, robots)]
    # Engaged visits leave out engaged email link checkers too, the same as the dashboard (Purav, 22 Dec 2026): on 16 Dec
    # 1,156 of the 1,202 engaged email visits came from data-centre towns, 4 New Jersey towns or no known city
    engaged_robots = both(ga.get("email_robots_daily", []), "engaged_robots")
    engaged = [e - r for e, r in zip(engaged, engaged_robots)]
    if engaged[0] > visits[0] or engaged[1] > visits[1]:
        stop("engaged visits are higher than all visits, which can't be right.")
    if min(without) < 0 or min(engaged) < 0:
        stop("there are more email robot visits than visits, which can't be right.")
    demos = both(demo["daily"], "requests")
    clicks = both(gsc["daily"], "clicks")
    meetings = both(hub["meetings_daily"], "count", lambda r: r["kind"] == "booked")

    early = [d for d in gsc.get("early_days", []) if prev["start"] <= d <= cur["end"]]
    early_note = ([f"Search Console: {' and '.join(dt.date.fromisoformat(d).strftime('%A') + ' ' + day_name(d) for d in early)} "
                   f"is Google's early figure and may change."] if early else [])
    hub_day = hub["pulled_at"][:10]
    return cur["end"], "\n".join([
        f"Opsera marketing numbers, week of {week_name(cur['start'], cur['end'])}",
        "",
        # No "Website visits" line with robots (Purav, 24 Nov 2026): the newsletter goes every 2 weeks and its link checkers
        # inflate it each time. SLACK_NOTE, for one post, adds a line under the numbers (moved there 2 Dec 2026).
        line("Website visits without email robots", *without, "Google Analytics"),
        line("Engaged visits without email robots", *engaged, "Google Analytics"),
        line("Demo requests", *demos, "HubSpot, people added to the DG-Demo Requests campaign"),
        line("Clicks from Google search", *clicks, "Search Console"),
        line("Meetings held with marketing contacts", *meetings, f"HubSpot, updated {day_name(hub_day)}"),
        *([os.environ["SLACK_NOTE"].strip()] if os.environ.get("SLACK_NOTE", "").strip() else []),
        *early_note,
        "",
        f"Week before: {week_name(prev['start'], prev['end'])}. Google Analytics days follow US Pacific time.",
        f"Dashboard: {DASHBOARD}",
        f"Ask Claude about these numbers: paste {DASHBOARD}for-claude/index.md into Claude.",
    ])


def main():
    from slack_send import is_test
    sunday, text = message()
    if "--dry-run" in sys.argv:
        print(text)
        return
    key = f"weekly:{sunday}"
    done = posts_log.posted(key)
    if done and not is_test():
        print(f"Already posted: the weekly numbers for the week ending {sunday} went out at {done['at']}. Nothing to do.")
        return
    # The bot token (deletable, no link previews), the webhook as a backup: scripts/slack_send.py (14 Dec 2026)
    from slack_send import send
    send(text, "core", "SLACK_WEBHOOK_URL")
    if not is_test():
        posts_log.record(key, channel="core-marketing-team")
    print("Posted to Slack:\n" + text)


if __name__ == "__main__":
    main()
