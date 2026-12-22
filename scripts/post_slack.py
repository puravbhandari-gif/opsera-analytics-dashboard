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


# Plain-words format (Purav, 22 Dec 2026): one short line per number, big numbers rounded (17.2K), no source names, bot
# names or technical terms, a % only when both numbers are 20 or more (else "(X last week)"), every line for the post's
# week unless it names other dates. Section order and wording follow Purav's template.
WEEK_NOTES = {}   # a short note on one line for one week, by the week's Sunday; only with Purav's own wording (22 Dec 2026)


def short_num(n):
    if n >= 9500:
        k = round(n / 1000, 1)
        return f"{k:.0f}K" if k == int(k) else f"{k}K"
    return f"{n:,}"


def short_dates(a, b):
    a, b = dt.date.fromisoformat(a), dt.date.fromisoformat(b)
    m = lambda d: d.strftime("%b")
    return f"{a.day}–{b.day} {m(b)}" if a.month == b.month else f"{a.day} {m(a)}–{b.day} {m(b)}"


# "What visitors did" (Purav, 22 Dec 2026): approved, in every post from the 29 Dec 2026 one (the week to 28 Dec)
VISITORS_FROM = "2026-12-28"
COLORS = {"good": "#2EB67D", "bad": "#E01E5A", "flat": "#9AA0A6"}   # Slack green, red, grey


def direction(cur, prev):
    """The dashboard's arrow rule (cmpDelta in app.js): no comparison without a number before it, flat under 0.05%,
    otherwise better when up (every number in the post is better higher). For the AI assistants line, prev is the
    4-week average and the rule is the AEO tab's (aivDelta): flat when within 0.05."""
    if prev is None or not prev:
        return None
    if abs((cur - prev) / prev * 100) < 0.05:
        return "flat"
    return "good" if cur > prev else "bad"


def change(cur, prev, same="same as last week"):
    """", ▼ down 24%" when both are 20 or more, else " ▲ (6 last week)"; equal numbers read "same as last week"."""
    d = direction(cur, prev)
    if prev is None:
        return ""
    if cur == prev or d == "flat":
        return f", {same}"
    arrow = {"good": "▲", "bad": "▼"}.get(d, "")
    if cur >= 20 and prev >= 20:
        pct = abs(round((cur - prev) / prev * 100))
        return f", {arrow} {'up' if cur > prev else 'down'} {pct if pct else '<1'}%"
    return f" {arrow} ({short_num(prev)} last week)".replace("  ", " ")


def link(tab, words):
    return f"<{DASHBOARD}#{tab}|{words}>"   # Slack's link format: the words open the dashboard tab


def plain_sections(cur, prev, ga, without, clicks, demos, meetings):
    """The post's sections: each {"title", "dir" (its main number against last week), "lines"} (Purav, 22 Dec 2026)."""
    add = lambda d, n: (dt.date.fromisoformat(d) + dt.timedelta(days=n)).isoformat()
    span = lambda end: (add(end, -6), end)
    sunday_on_or_before = lambda d: d if dt.date.fromisoformat(d).weekday() == 6 else add(d, -(dt.date.fromisoformat(d).weekday() + 1))
    c, p = (cur["start"], cur["end"]), (prev["start"], prev["end"])
    inw = lambda d, w: w[0] <= d <= w[1]
    other = lambda w: f" ({short_dates(*w)})" if w != c else ""
    note = WEEK_NOTES.get(c[1], {})
    sections = []

    lines = [f"{link('visits', f'{short_num(without[0])} visits')}{change(*without)}" + (f" ({note['visits']})" if note.get("visits") else ""),
             f"{link('search', f'{short_num(clicks[0])} clicks from Google')}{change(*clicks)}"]
    sections.append({"title": "SEO and website", "dir": direction(*without), "lines": lines})

    ai = ga["ai"]["daily"]
    wsum = lambda w: sum(r["visits"] for r in ai if inw(r["date"], w))
    avg = round(sum(wsum(span(add(c[1], -7 * i))) for i in range(1, 5)) / 4, 1)   # the 4-week average, as on the AEO tab
    ai_dir = None if not avg else ("flat" if abs(wsum(c) - avg) < 0.05 else "good" if wsum(c) > avg else "bad")
    lines = [f"{link('aeo', f'{short_num(wsum(c))} visits from AI assistants')}{change(wsum(c), avg)}"]
    fp = ga["ai"].get("fact_pages") or {}
    users = set(fp.get("user_bots", []))
    if any(x["page"] == "/ai-info" for x in fp.get("pages", [])):
        u = lambda w: sum(r["visits"] for r in fp["bots"] if r["page"] == "/ai-info" and r["bot"] in users and inw(r["date"], w))
        lines.append(f"{link('aeo', f'AI tools used our /ai-info page {short_num(u(c))} times to answer questions')}{change(u(c), u(p))}")
    hub = json.loads((DATA / "chatgpt_hub.json").read_text())
    weeks = sorted((w for w in hub["weeks"] if not w.get("partial")), key=lambda w: w["week_to"])
    if weeks:
        hw = weeks[-1]
        mentions = short_num(hw["mentions"])
        lines.append(link("aeo", f"ChatGPT mentioned opsera.ai {mentions} times") + other((hw["week_from"], hw["week_to"])))
    sections.append({"title": "AEO", "dir": ai_dir, "lines": lines})

    li = json.loads((DATA / "linkedin.json").read_text())
    k, co = li["kumar_all"], li["company"]
    seen = lambda rows, key, w: sum(r.get(key) or 0 for r in rows if inw(r["date"], w))
    ks, kp = seen(k["daily"], "seen", c), seen(k["daily"], "seen", p)
    lines = [link("linkedin-exec", f"Kumar's posts seen {short_num(ks)} times") + change(ks, kp)]
    cw = span(min(sunday_on_or_before(co["end_date"]), c[1]))   # the latest complete week in the company page export
    company = short_num(seen(co["daily"], "seen_total", cw))
    lines.append(link("linkedin", f"Company page seen {company} times") + other(cw))
    yt = json.loads((DATA / "youtube.json").read_text())
    yw = span(min(sunday_on_or_before(yt.get("last_day_with_data") or yt["end_date"]), c[1]))   # the latest full week YouTube has
    yv = lambda w: sum(r["views"] for r in yt["types"]["long"]["daily"] + yt["types"]["shorts"]["daily"] if inw(r["date"], w))
    lines.append(f"{link('youtube', f'YouTube: {short_num(yv(yw))} views')}{change(yv(yw), yv(span(add(yw[1], -7))))}{other(yw)}")
    lts = json.loads((DATA / "linkedin_to_site.json").read_text())
    lines.append(link("linkedin-site", f"{short_num(sum(r[4] for r in lts['landed'] if inw(r[0], c)))} visits to the site from LinkedIn"))
    sections.append({"title": "Social media", "dir": direction(ks, kp), "lines": lines})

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
    n = placements(c)
    pub = json.loads((DATA / "published.json").read_text())["items"]
    pieces = sum(1 for x in pub if inw(x["date"], c))
    lines = [f"{link('pr', f'{n} media placement' + ('' if n == 1 else 's'))}, {link('content', f'{pieces} piece' + ('' if pieces == 1 else 's') + ' published')}"]
    sections.append({"title": "PR and content", "dir": direction(n, placements(p)), "lines": lines})

    sf = json.loads((DATA / "salesforce_pipeline.json").read_text())
    pv = lambda key: sum(r[key] for r in sf["days"] if inw(r["date"], c))
    opened = money(sum(r["open_value"] for r in sf["marketing_status_days"]))
    sourced, influenced = pv("sourced_value"), pv("influenced_value")   # never added together (only the exec card adds them)
    new = "No new pipeline this week" if not (sourced or influenced) else \
        " and ".join(x for x in (f"{money(sourced)} sourced" if sourced else "", f"{money(influenced)} influenced" if influenced else "") if x) + " new pipeline"
    lines = [f"{link('leads', f'{demos[0]} demo request' + ('' if demos[0] == 1 else 's'))}{change(*demos)}",
             f"{link('leads', f'{meetings[0]} meeting' + ('' if meetings[0] == 1 else 's') + ' held')}{change(*meetings)}",
             link("pipeline", f"{new}; {opened} open")]
    sections.append({"title": "Pipeline", "dir": direction(*demos), "lines": lines})
    if c[1] >= VISITORS_FROM or os.environ.get("VISITORS_PREVIEW"):
        s = visitors_section(c, p)
        if s:
            sections.append(s)
    return f"Opsera marketing, {short_dates(*c)}", sections


def visitors_section(c, p):
    """3 lines from data/visitors.json: asset downloads, the top clicked button, the biggest drop-off on the way to a demo."""
    f = DATA / "visitors.json"
    if not f.exists():
        return None
    v = json.loads(f.read_text())
    inw = lambda d, w: w[0] <= d <= w[1]
    # Asset downloads: every gated-asset form send in HubSpot's form history, internal and test contacts out (Purav, 22 Dec 2026)
    hp = DATA / "visitor_paths.json"
    sends = json.loads(hp.read_text()).get("form_sends", []) if hp.exists() else []
    dl = [sum(r[2] for r in sends if r[3] and inw(r[0], w)) for w in (c, p)]
    top = {}
    for r in v["assets"]:
        if inw(r[0], c):
            top[r[1]] = top.get(r[1], 0) + r[2]
    best = max(top.items(), key=lambda kv: kv[1])[0].rstrip("/").rsplit("/", 1)[-1].replace("-", " ") if top else ""
    clicks = {}   # call-to-action buttons only, not menu or nav links (Purav, 22 Dec 2026)
    for r in v.get("ctas", []):
        for w, k in ((c, 0), (p, 1)):
            if inw(r[0], w):
                clicks.setdefault(r[2], [0, 0])[k] += r[4]
    btn, (bc, bp) = max(clicks.items(), key=lambda kv: kv[1][0]) if clicks else ("", (0, 0))
    lines = [f"{link('visitors', f'{dl[0]} asset download' + ('' if dl[0] == 1 else 's'))}{change(*dl)}",
             f"{link('visitors', f'Top button: {btn}, {bc} click' + ('' if bc == 1 else 's'))}{change(bc, bp)}" if btn else ""]
    fun = v.get("funnels", {}).get(f"{c[0]}|{c[1]}")
    if fun:
        steps = ["the homepage", "a product page", "/demo", "a demo form send"]
        i = max(range(len(fun) - 1), key=lambda k: (1 - fun[k + 1] / fun[k]) if fun[k] else -1)
        lost = round((1 - fun[i + 1] / fun[i]) * 100) if fun[i] else 0
        lines.append(link("visitors", f"Biggest drop-off: {steps[i]} to {steps[i + 1]}, {lost}% didn't go on"))
    return {"title": "What visitors did", "dir": direction(*dl), "lines": [x for x in lines if x]}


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
    early_note = ([f"Google's clicks for {' and '.join(day_name(d) for d in early)} are an early figure and may change."] if early else [])
    hub_day = hub["pulled_at"][:10]
    title, sections = plain_sections(cur, prev, ga, without, clicks, demos, meetings)
    extra = [os.environ["SLACK_NOTE"].strip()] if os.environ.get("SLACK_NOTE", "").strip() else []
    attachments = [{"color": COLORS[s["dir"] or "flat"], "title": s["title"], "text": "\n".join(f"• {l}" for l in s["lines"]),
                    "mrkdwn_in": ["text"]} for s in sections]
    attachments.append({"color": COLORS["flat"], "text": "\n".join(extra + early_note + [f"<{DASHBOARD}|Dashboard>"]), "mrkdwn_in": ["text"]})
    return cur["end"], title, attachments


def main():
    from slack_send import is_test
    sunday, text, attachments = message()
    if "--dry-run" in sys.argv:
        print(text)
        for x in attachments:
            print(f"\n[{x['color']}] {x.get('title', '')}\n{x['text']}")
        return
    key = f"weekly:{sunday}"
    done = posts_log.posted(key)
    if done and not is_test():
        print(f"Already posted: the weekly numbers for the week ending {sunday} went out at {done['at']}. Nothing to do.")
        return
    # The bot token (deletable, no link previews), the webhook as a backup: scripts/slack_send.py (14 Dec 2026)
    from slack_send import send
    send(text, "core", "SLACK_WEBHOOK_URL", attachments=attachments)
    if not is_test():
        posts_log.record(key, channel="core-marketing-team")
    print("Posted to Slack:\n" + text + "".join(f"\n[{x['color']}] {x.get('title', '')}\n{x['text']}" for x in attachments))


if __name__ == "__main__":
    main()
