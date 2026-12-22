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


def wk(a, b):
    return week_name(a, b)


def money(v):
    return f"${v / 1e6:.2f}M" if v >= 1e6 else f"${v / 1e3:,.0f}K" if v >= 1e3 else f"${v:,.0f}"


def vs(cur, prev):
    if prev is None:
        return ""
    if not prev:
        return f" (week before {prev:,})"
    ch = (cur - prev) / prev * 100
    return f" (week before {prev:,}, {'no change' if abs(ch) < 0.05 else f'{ch:+.1f}%'})"


def more_lines(cur, prev, ga):
    """AEO, LinkedIn, pipeline, PR and content lines (Purav, 22 Dec 2026), each with its own dates against the week before.
    A source that ends before the week ends shows its latest complete week, named in the line."""
    add = lambda d, n: (dt.date.fromisoformat(d) + dt.timedelta(days=n)).isoformat()
    span = lambda end: (add(end, -6), end)
    c, p = (cur["start"], cur["end"]), (prev["start"], prev["end"])
    inw = lambda d, w: w[0] <= d <= w[1]
    out = ["", "AEO"]
    # visits from AI assistants against the average of the 4 weeks before, as on the AEO tab
    ai = ga["ai"]["daily"]
    wsum = lambda w: sum(r["visits"] for r in ai if inw(r["date"], w))
    four = [wsum(span(add(c[1], -7 * i))) for i in range(1, 5)]
    avg = sum(four) / 4
    diff = wsum(c) - avg
    trend = (f"level with" if abs(diff) < 0.05 else f"{'up' if diff > 0 else 'down'} {abs(diff / avg * 100):.0f}% on") if avg >= 5 else \
        (f"level with" if abs(diff) < 0.05 else f"{'up' if diff > 0 else 'down'} {abs(diff):.1f} on")
    out.append(f"- Visits from AI assistants, {wk(*c)}: {wsum(c):,} ({trend} the 4-week average of {avg:.1f}). Google Analytics.")
    fp = ga["ai"].get("fact_pages") or {}
    users = set(fp.get("user_bots", []))
    live = {x["page"]: x["live"] for x in fp.get("pages", [])}
    if "/ai-info" in live:
        u = lambda w: sum(r["visits"] for r in fp["bots"] if r["page"] == "/ai-info" and r["bot"] in users and inw(r["date"], w))
        part = f", counted from {day_name(live['/ai-info'])}, when it went live" if live["/ai-info"] > p[0] else ""
        out.append(f"- AI tools opening /ai-info to answer someone (ChatGPT-User, Claude-User, Perplexity-User), {wk(*c)}: {u(c):,} "
                   f"(week before {u(p):,}{part}). AI bots log.")
    hub = json.loads((DATA / "chatgpt_hub.json").read_text())
    weeks = sorted((w for w in hub["weeks"] if not w.get("partial")), key=lambda w: w["week_to"])
    if len(weeks) >= 2:
        hw, hp = weeks[-1], weeks[-2]
        clicks = "" if hw["clicks"] is None else f", {hw['clicks']:,} clicks" + ("" if hp["clicks"] is None else f" (week before {hp['clicks']:,})")
        out.append(f"- ChatGPT mentions, {wk(hw['week_from'], hw['week_to'])}, latest complete week: {hw['mentions']:,} (week before {hp['mentions']:,}){clicks}. "
                   f"ChatGPT Business Hub, as first read.")
    out += ["", "LinkedIn"]
    li = json.loads((DATA / "linkedin.json").read_text())
    co = li["company"]
    co_end = co["end_date"] if dt.date.fromisoformat(co["end_date"]).weekday() == 6 else add(co["end_date"], -(dt.date.fromisoformat(co["end_date"]).weekday() + 1))
    cw, cp = span(min(co_end, c[1])), span(add(min(co_end, c[1]), -7))
    seen = lambda rows, k, w: sum(r.get(k) or 0 for r in rows if inw(r["date"], w))
    out.append(f"- Company page times seen, {wk(*cw)}{', latest complete week' if cw != c else ''}: {seen(co['daily'], 'seen_total', cw):,}"
               f"{vs(seen(co['daily'], 'seen_total', cw), seen(co['daily'], 'seen_total', cp))}. LinkedIn export.")
    k = li["kumar_all"]
    out.append(f"- Kumar's posts times seen, {wk(*c)}: {seen(k['daily'], 'seen', c):,}{vs(seen(k['daily'], 'seen', c), seen(k['daily'], 'seen', p))}. LinkedIn export.")
    lts = json.loads((DATA / "linkedin_to_site.json").read_text())
    lv = lambda w: sum(r[4] for r in lts["landed"] if inw(r[0], w))
    out.append(f"- Visits to opsera.ai from LinkedIn, {wk(*c)}: {lv(c):,}{vs(lv(c), lv(p))}. Google Analytics.")
    out += ["", "Pipeline"]
    sf = json.loads((DATA / "salesforce_pipeline.json").read_text())
    pv = lambda k, w: sum(r[k] for r in sf["days"] if inw(r["date"], w))
    out.append(f"- New marketing pipeline created, {wk(*c)}: {money(pv('sourced_value', c))} sourced, {money(pv('influenced_value', c))} influenced "
               f"(week before {money(pv('sourced_value', p))} and {money(pv('influenced_value', p))}). Salesforce deals as synced to HubSpot.")
    opened = sum(r["open_value"] for r in sf["marketing_status_days"])
    out.append(f"- Open marketing pipeline, sourced and influenced together as on the exec card: {money(opened)}, as of "
               f"{day_name(sf['open_by_stage']['as_of'])}; last week's figure isn't kept, so no comparison. Salesforce deals as synced to HubSpot.")
    out += ["", "PR and content"]
    pr = json.loads((DATA / "pr_media.json").read_text())["items"]
    placed = {"Press release", "Byline", "Interview", "Podcast", "Mention"}   # PR_PLACED in app.js
    def placements(w):
        n, releases = 0, {}
        for x in pr:
            if x.get("status") or x["type"] not in placed:
                continue
            if x["type"] == "Press release":   # a press release counts once, on its first day
                key = " ".join(re.findall(r"[a-z0-9]+", x["title"].lower()))
                releases[key] = min(releases.get(key, x["date"]), x["date"])
            elif inw(x["date"], w):
                n += 1
        return n + sum(1 for d in releases.values() if inw(d, w))
    out.append(f"- PR placements, {wk(*c)}: {placements(c):,}{vs(placements(c), placements(p))}. PR and media tab.")
    pub = json.loads((DATA / "published.json").read_text())["items"]
    kind = lambda x: "blogs" if x["type"] == "Blog" else "videos" if x["type"].startswith("YouTube") else "pages"
    def pieces(w):
        got = {"blogs": 0, "videos": 0, "pages": 0}
        for x in pub:
            if inw(x["date"], w):
                got[kind(x)] += 1
        return got
    pc, pp = pieces(c), pieces(p)
    pl = lambda n, w: f"{n} {w}{'' if n == 1 else 's'}"
    out.append(f"- Content published, {wk(*c)}: {sum(pc.values()):,} ({pl(pc['blogs'], 'blog')}, {pl(pc['videos'], 'video')}, {pl(pc['pages'], 'page')})"
               f"{vs(sum(pc.values()), sum(pp.values()))}. Contentful, YouTube and the site's pages.")
    return out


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
        *more_lines(cur, prev, ga),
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
