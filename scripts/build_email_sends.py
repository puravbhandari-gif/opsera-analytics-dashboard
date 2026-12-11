"""Email tab: one row per marketing email send since 1 Oct 2026, written to data/email_sends.json.

Run by hand each Monday (agreed with Purav, 11 Dec 2026), like the G2 snapshot:
1. Through the HubSpot connector, save 2 files in ~/Desktop/Data/salesforce-exports/hubspot/email-sends/:
   emails-YYYY-MM-DD.json  search_crm_objects, MARKETING_EMAIL, hs_publish_date >= 2026-10-01,
                           properties hs_subject, hs_name, hs_publish_date, hs_type
   stats-YYYY-MM-DD.json   get_marketing_email_analytics, OVERVIEW, 2026-10-01 to today, frequency TOTAL,
                           dimension MARKETING_EMAIL_OBJECT_ID
   They stay outside the repo: internal email names can hold staff and company names.
2. GOOGLE_APPLICATION_CREDENTIALS=~/.config/opsera-dashboard/service-account.json .venv/bin/python scripts/build_email_sends.py

The weekly job's HubSpot key isn't used: the API fields it would need couldn't be confirmed (11 Dec 2026).

Rules (Purav, 11 Dec 2026):
- One row per one-time (batch) send. Workflow emails go out a few at a time for months, so they're left out.
- Opens and clicks are HubSpot's unique counts without bots, the numbers HubSpot's email page shows.
  Open rate is opens out of delivered.
- The subject shows, never the internal email name. Target-account emails are left out (the same rule as
  Look up), and so are sends delivered to fewer than 50 people, which could show one person's opens.
- Google Analytics counts people, not visits (Purav, 11 Dec 2026). HubSpot tags its links with
  utm_source hs_email and utm_content set to the send's own number; the newsletter's links use
  utm_source dg_newsletter. Each tag is matched to its send in EMAIL_TAGS by hand. A tag with no match
  is counted on the page, never guessed.
  Email link checkers open every link in an email, /demo too, and many stay long enough to count as
  engaged. So a person counts only from the send day on, in an engaged visit with some time on the page,
  and never in a group with a link checker's marks: Linux, no known city, a data-centre town or one of
  the email robot cities, or 5 or more people on the same day from one town on the same browser.
  Within a group people are its engaged visits, capped at its number of people. Unengaged visits
  stay robots, as everywhere on the dashboard.
- all_sends: every send since 1 Apr from the same pull, so Look up and Campaigns show the same numbers.
"""
import collections
import datetime as dt
import json
import re
import sys
from pathlib import Path
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).resolve().parent))
import fetch_data as f   # noqa: E402
from fetch_hubspot import TARGET_ACCOUNTS   # noqa: E402

START = "2026-10-01"
ALL_FROM = "2026-04-01"   # Look up and Campaigns go back to 1 Apr
EXPORTS = Path.home() / "Desktop" / "Data" / "salesforce-exports" / "hubspot" / "email-sends"
OUT = Path(__file__).resolve().parent.parent / "data" / "email_sends.json"
PACIFIC = ZoneInfo("America/Los_Angeles")   # same days as Google Analytics
MIN_DELIVERED = 50
SOURCES = ["hs_email", "dg_newsletter"]
# Towns that are data centres rather than readers (cloud and mail-security servers), and the email robot cities
DATA_CENTRES = {"Ashburn", "Boardman", "Council Bluffs", "Des Moines", "Moses Lake", "Quincy", "The Dalles", "Prineville",
                "Lenoir", "Santa Clara"} | set(f.ROBOT_CITIES)
BURST = 5   # people on one day from one town on one browser and system: a link checker, not readers
# Google Analytics tag -> HubSpot email record. Matched by the day visits started and the send's size (11 Dec 2026).
EMAIL_TAGS = {
    ("hs_email", "452660998"): 611811361567,     # 3 Dec newsletter: 1,148 visits on 3 Dec
    ("hs_email", "450312398"): 608190994506,     # 19 Nov newsletter, HubSpot's own tag: 268 visits on 19 Nov
    ("dg_newsletter", "(not set)"): 608190994506,  # 19 Nov newsletter, its hand-made tag: 5,721 visits on 19 Nov
    ("hs_email", "451107725"): 609585957645,     # 24 Nov Gartner review email: tagged with its campaign
}
EMAIL_ADDRESS = re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+")
TOKEN = re.compile(r"\{\{\s*(?:contact\.firstname|personalization_token\('contact\.firstname'[^)]*\))\s*\}\}")
OTHER_TOKEN = re.compile(r"\{\{[^}]*\}\}")


def stop(msg):
    sys.exit(f"Stopped: {msg} Nothing was written.")


def latest(prefix):
    files = sorted(EXPORTS.glob(f"{prefix}-*.json"))
    if not files:
        stop(f"No {prefix}-*.json in {EXPORTS}.")
    return files[-1]


def subject_text(s):
    s = TOKEN.sub("[first name]", s or "")
    s = OTHER_TOKEN.sub("[personalised]", s)
    return re.sub(r"\s+", " ", s).strip()


def main():
    emails_file, stats_file = latest("emails"), latest("stats")
    pulled = emails_file.stem.split("-", 1)[1]
    if stats_file.stem.split("-", 1)[1] != pulled:
        stop(f"{emails_file.name} and {stats_file.name} are from different days.")
    emails = json.loads(emails_file.read_text())
    if emails.get("total") != len(emails["results"]):
        stop(f"The email list has {len(emails['results'])} of {emails.get('total')} emails: pull every page.")
    stats = {p["marketingEmailObjectId"]: p["metrics"] for p in json.loads(stats_file.read_text())["statisticsResult"]["dataPoints"]}

    left = collections.Counter()
    rows = []
    for e in emails["results"]:
        p, m = e["properties"], stats.get(int(e["id"]))
        if not m or not m.get("totalDelivered"):
            continue   # scheduled, not sent yet
        sent = dt.datetime.fromisoformat(p["hs_publish_date"].replace("Z", "+00:00")).astimezone(PACIFIC).date().isoformat()
        if sent < START:
            continue   # before 1 Oct: only in all_sends below
        if p.get("hs_type") != "BATCH_EMAIL":
            left["workflow"] += 1
            continue
        name, subject = p.get("hs_name") or "", p.get("hs_subject") or ""
        if TARGET_ACCOUNTS.search(name) or subject.startswith("Built for "):
            left["target_accounts"] += 1
            continue
        if m["totalDelivered"] < MIN_DELIVERED:
            left["small"] += 1
            continue
        if EMAIL_ADDRESS.search(subject):
            stop(f"Email {e['id']} has an email address in its subject.")
        d, o = m["totalDelivered"], m["uniqueOpensExcludingBots"]
        rows.append({"id": int(e["id"]), "sent_on": sent, "subject": subject_text(subject), "delivered": d, "opens": o,
                     "open_rate_pct": round(o / d * 100, 1), "clicks": m["uniqueClicksExcludingBots"],
                     "unsubscribes": m["uniqueUnsubscribed"]})

    # Google Analytics, from each send day to the last full day: people, not visits
    s = f.session()
    ga_to = (dt.datetime.now(PACIFIC).date() - dt.timedelta(days=1)).isoformat()
    demo = {"filter": {"fieldName": "pagePath", "inListFilter": {"values": ["/demo", "/demo/"]}}}
    by_id = {r["id"]: r for r in rows}
    for tag, rid in EMAIL_TAGS.items():
        if rid not in by_id:
            stop(f"Tag {tag} points at email {rid}, which isn't in the rows.")
    def tag_filter(source, content):
        ex = [{"filter": {"fieldName": "sessionSource", "stringFilter": {"matchType": "EXACT", "value": source}}}]
        if source == "hs_email":
            ex.append({"filter": {"fieldName": "sessionManualAdContent", "stringFilter": {"matchType": "EXACT", "value": content}}})
        return {"andGroup": {"expressions": ex}}
    dims = ["date", "city", "operatingSystem", "browser", "deviceCategory"]
    key = lambda r: tuple(r[d] for d in dims)
    robot_group = lambda r: (r["operatingSystem"] == "Linux" or r["city"] in ("(not set)", "") or r["city"] in DATA_CENTRES
                             or r["totalUsers"] >= BURST)
    for tag, rid in EMAIL_TAGS.items():
        r = by_id[rid]
        flt = tag_filter(*tag)
        groups = f.ga_report(s, ga_to, dims, ["sessions", "engagedSessions", "totalUsers", "userEngagementDuration"], start=r["sent_on"], flt=flt)
        robots = {key(g) for g in groups if robot_group(g)}
        def people(rs):
            return sum(min(g["engagedSessions"], g["totalUsers"]) for g in rs
                       if g["engagedSessions"] and g["userEngagementDuration"] > 0 and key(g) not in robots)
        reached = f.ga_report(s, ga_to, dims, ["engagedSessions", "totalUsers", "userEngagementDuration"], start=r["sent_on"],
                              flt={"andGroup": {"expressions": [flt, demo]}})
        r["ga_people"] = (r.get("ga_people") or 0) + people(groups)
        r["ga_demo_people"] = (r.get("ga_demo_people") or 0) + people(reached)
        r.setdefault("before", {"engaged_visits": 0, "demo_visits": 0})
        r["before"]["engaged_visits"] += sum(g["engagedSessions"] for g in groups)
        r["before"]["demo_visits"] += sum(g["engagedSessions"] for g in reached)
    for r in rows:
        r.setdefault("ga_people", None); r.setdefault("ga_demo_people", None)
        if r["ga_demo_people"] is not None and r["ga_demo_people"] > r["ga_people"]:
            stop(f"Email {r['id']} has more people at /demo than people.")
    # Tags with engaged visits and no send, from 1 Oct: counted on the page, never guessed
    src = {"filter": {"fieldName": "sessionSource", "inListFilter": {"values": SOURCES}}}
    engaged = collections.Counter()
    for g in f.ga_report(s, ga_to, ["sessionSource", "sessionManualAdContent"], ["engagedSessions"], start=START, flt=src):
        engaged[(g["sessionSource"], g["sessionManualAdContent"])] += g["engagedSessions"]
    unmatched = {k: v for k, v in engaged.items() if k not in EMAIL_TAGS and v}

    # Every send since 1 Apr, workflow and small ones too, for Look up and Campaigns. Matched there by subject, day and size.
    all_sends = []
    for e in emails["results"]:
        p, m = e["properties"], stats.get(int(e["id"]))
        if not m or not m.get("totalDelivered") or (p.get("hs_publish_date") or "") < ALL_FROM:
            continue
        if TARGET_ACCOUNTS.search(p.get("hs_name") or "") or (p.get("hs_subject") or "").startswith("Built for "):
            continue
        all_sends.append({"day": p["hs_publish_date"][:10], "subject": re.sub(r"\s+", " ", (p.get("hs_subject") or "").replace("\xa0", " ")).strip(),
                          "scheduled": m["totalScheduled"], "delivered": m["totalDelivered"], "opens": m["uniqueOpensExcludingBots"],
                          "clicks": m["uniqueClicksExcludingBots"], "unsubscribes": m["uniqueUnsubscribed"]})

    out = {
        "hubspot_pulled": pulled, "ga_from": START, "ga_to": ga_to, "min_delivered": MIN_DELIVERED,
        "left_out": {"workflow": left["workflow"], "target_accounts": left["target_accounts"], "small": left["small"]},
        "unmatched_engaged": sum(unmatched.values()), "unmatched_tags": len(unmatched),
        "rows": [{k: v for k, v in r.items() if k not in ("id", "before")} for r in sorted(rows, key=lambda r: (r["sent_on"], r["delivered"]), reverse=True)],
        "all_from": ALL_FROM, "all_sends": sorted(all_sends, key=lambda x: x["day"]),
    }
    OUT.write_text(json.dumps(out, indent=1) + "\n")
    for r in rows:
        if "before" in r:
            print(f"{r['sent_on']} {r['subject'][:40]}: engaged visits {r['before']['engaged_visits']} -> people {r['ga_people']}; "
                  f"/demo visits {r['before']['demo_visits']} -> people {r['ga_demo_people']}")
    print(f"{len(rows)} sends written. Left out: {dict(left)}. Unmatched engaged visits: {out['unmatched_engaged']} "
          f"from {len(unmatched)} tags: {sorted(unmatched.items(), key=lambda kv: -kv[1])}")


if __name__ == "__main__":
    main()
