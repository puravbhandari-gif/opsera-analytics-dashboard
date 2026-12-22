"""Weekly company names DM (Purav, 22 Dec 2026): up to 20 companies with a buying signal last week, to Purav's DM only.
Reads .private/visitor_companies.json, written by fetch_visitor_paths.py in the same run and never committed. The run's
log is public, so this script prints counts only, never a name. data/posts_log.json stops a second DM for the same week.
Rule: viewed /pricing or /demo, or downloaded a gated asset, in the 7 days up to the last visit, and 2 or more visits.
"""
import datetime as dt
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import posts_log  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
NAMES_FILE = ROOT / ".private" / "visitor_companies.json"
DASHBOARD = "https://puravbhandari-gif.github.io/opsera-analytics-dashboard/#visitors?period=week"
MAX = 20
# Downloads and offer claims with names (Purav, 22 Dec 2026). Off until Purav approves the exact section.
MATCHES_ON = False


def flags(r):
    got = [w for k, w in (("contacted", "contacted"), ("meeting", "meeting held"), ("deal", "company has a deal"), ("demo", "demo request")) if r[k]]
    return ", ".join(got) if got else "nothing yet"


def matches_section(monday, sunday):
    f = NAMES_FILE.parent / "asset_matches.json"
    if not f.exists():
        return []
    rows = json.loads(f.read_text())
    week = [r for r in rows if monday.isoformat() <= r["date"] <= sunday.isoformat()]
    hits = [r for r in rows if r["date"] < monday.isoformat() and (r["contacted"] or r["meeting"] or r["deal"] or r["demo"])]
    line = lambda r: f"• {r['person']}, {r['company']}: {r['title']}{' (offer claim)' if r['kind'] == 'offer' else ''}, {r['date'][8:]}/{r['date'][5:7]}: {flags(r)}"
    out = [f"Downloads and offer claims, {short(monday, sunday)}: {len(week)}"] + [line(r) for r in week[:MAX]]
    if hits:
        out += [f"Earlier ones since 1 Oct with a result: {len(hits)}"] + [line(r) for r in hits[:MAX]]
    return out


def short(a, b):
    m = lambda d: d.strftime("%b")
    return f"{a.day}–{b.day} {m(b)}" if a.month == b.month else f"{a.day} {m(a)}–{b.day} {m(b)}"


def main():
    rows = json.loads(NAMES_FILE.read_text())
    paths = json.loads((ROOT / "data" / "visitor_paths.json").read_text())
    end = dt.date.fromisoformat(paths["end_date"])
    sunday = end - dt.timedelta(days=(end.weekday() + 1) % 7)
    monday = sunday - dt.timedelta(days=6)
    key = f"companies:{sunday}"
    if posts_log.posted(key) and "--again" not in sys.argv and not os.environ.get("RESEND"):
        print(f"The company list for the week to {sunday} already went out.")
        return
    week = [r for r in rows if r["signal"] and monday.isoformat() <= r["date"] <= sunday.isoformat()]
    week.sort(key=lambda r: (-len(r["signal_pages"]) - len(r.get("assets", [])), r["name"].lower()))
    prospects = [r for r in week if r["kind"] != "customer"]
    customers = [r for r in week if r["kind"] == "customer"]
    def did(r):   # what the company did, no visit counts (Purav, 22 Dec 2026)
        bits = [f"viewed {pg}" for pg in r["signal_pages"]] + [f"downloaded {a}" for a in r.get("assets", [])]
        return f"• {r['name']}{' (open deal)' if r['kind'] == 'open deal' else ''}: {', '.join(bits)}"
    text = "\n".join(
        [f"Companies with buying signals, {short(monday, sunday)}: {len(prospects)} prospects" + (f", the first {MAX} below" if len(prospects) > MAX else "")]
        + [did(r) for r in prospects[:MAX]]
        + ([f"Existing customers: {len(customers)}"] + [did(r) for r in customers[:10]] if customers else [])
        + (matches_section(monday, sunday) if MATCHES_ON or "--matches" in sys.argv else [])
        + ["Signal: viewed /pricing or /demo, or downloaded a gated asset, in the 7 days up to the last visit, and 2 or more visits. "
           "Robots left out: email link checkers and visits with no engagement.",
           f"Source: Warmly, as synced to HubSpot. Private list for you only. <{DASHBOARD}|Counts on the dashboard>"])
    if "--dry-run" in sys.argv:
        print(f"Would send {min(len(prospects), MAX)} of {len(prospects)} prospects and {min(len(customers), 10)} customers (names not printed: the log is public).")
        return
    from slack_send import send
    send(text, "core", "SLACK_WEBHOOK_LATE")   # SLACK_TEST=true in the workflow: always Purav's DM, never a channel
    posts_log.record(key)
    print(f"Sent {min(len(prospects), MAX)} of {len(prospects)} prospects and {min(len(customers), 10)} customers to Purav's DM.")


if __name__ == "__main__":
    main()
