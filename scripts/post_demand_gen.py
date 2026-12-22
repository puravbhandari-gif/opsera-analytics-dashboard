"""Every Tuesday at 8am Pacific, post last week's demo requests to #demand-gen-team in Slack.
Run with --dry-run to print the message instead of posting it. Posting goes through scripts/slack_send.py
(the app's bot token, the SLACK_WEBHOOK_DEMAND_GEN webhook as a backup).

Agreed with Purav on 14 Dec 2026 (replacing the Google Analytics count of 11 Dec), so the post matches David's
DG-Demo Requests file:
- Demo requests are the people who joined the Salesforce campaign DG-Demo Requests, as synced to HubSpot
  (p7462438_salesforce_campaign_members), by the day they joined, last Monday-to-Sunday week against the week before.
  Each person counts once a week.
- Each person's current rating and status come from their HubSpot contact (X-Factor and SFDC Lead Status): the
  campaign member's own copy stops updating after it's created. Disqualified: X4 Basic Lead or Lead Status
  Disqualified. Qualified: Meeting Set or Engaging. Not now: Nurture. Otherwise the X-Factor: X1 sales-ready,
  X2 hot, X3 mid-quality; open when there's none.
- Meetings only as logged in HubSpot: a "Date 3 - Meeting Set" (lead or contact) or a meetings-tool booking on or
  after the request.
- Plain counts, no percentages, 3 short lines with the Leads tab link. No names, emails or companies, also not in
  the run log, which is public.
- Needs HUBSPOT_TOKEN (the HubSpot key the Monday update uses). If HubSpot doesn't answer, nothing is posted.
- The "already posted" record (data/posts_log.json, 16 Dec 2026): a week that has gone out is never posted again, so a
  later scheduled run stops. Test posts to Purav's DM are not recorded.
"""
import datetime as dt
import os
import sys
import time
from pathlib import Path
from zoneinfo import ZoneInfo

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent))

API = "https://api.hubapi.com"
MEMBERS = "p7462438_salesforce_campaign_members"
DEMO_CAMPAIGN = "7014Q000002aJSeQAM"   # DG-Demo Requests
LEADS_LINK = "https://puravbhandari-gif.github.io/opsera-analytics-dashboard/#leads?period=week"
PACIFIC = ZoneInfo("America/Los_Angeles")
MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
ORDER = ["sales-ready", "hot", "mid-quality", "qualified", "open", "not now", "disqualified"]
CONTACT_PROPS = ["email", "x_factor", "leadstatus", "hs_lead_status", "leadmeeting_set_date", "contactmeeting_set_date",
                 "engagements_last_meeting_booked"]
# Internal tests never count as demo requests, anywhere (Purav, 21 Dec 2026, after a 15 Dec test form from an Opsera
# address): an opsera.io or opsera.ai email, or a HubSpot contact whose lead status is "Internal employees & Testing".
INTERNAL_DOMAINS = ("opsera.io", "opsera.ai")
INTERNAL_STATUS = "Internal employees & Testing"


def internal(email, contact=None):
    domain = (email or "").strip().lower().rsplit("@", 1)[-1]
    return domain in INTERNAL_DOMAINS or (contact or {}).get("hs_lead_status") == INTERNAL_STATUS


def drop_internal(first, contacts):
    """`first` (email -> day) without internal tests."""
    return {e: d for e, d in first.items() if not internal(e, contacts.get(e))}


def stop(msg):
    print(f"Not posting to Slack: {msg}", file=sys.stderr)
    sys.exit(1)


def hubspot():
    token = (os.environ.get("HUBSPOT_TOKEN") or "").strip()
    if not token:
        stop("HUBSPOT_TOKEN isn't set.")
    s = requests.Session()
    s.headers["Authorization"] = f"Bearer {token}"
    return s


def search(s, obj, filters, props):
    rows, after = [], None
    while True:
        body = {"filterGroups": [{"filters": filters}], "properties": props, "limit": 100}
        if after:
            body["after"] = after
        for wait in (1, 2, 4, 8, 0):   # HubSpot's search allows a few calls a second: wait and try again (22 Dec 2026)
            r = s.post(f"{API}/crm/v3/objects/{obj}/search", json=body, timeout=60)
            if r.status_code != 429 or not wait:
                break
            time.sleep(wait)
        if r.status_code != 200:
            # HubSpot's error text names the field or filter it refused, never a person
            stop(f"HubSpot answered {r.status_code} for {obj}: {r.json().get('message', '')[:300] if r.headers.get('content-type', '').startswith('application/json') else ''}")
        j = r.json()
        rows += [x["properties"] for x in j.get("results", [])]
        after = (j.get("paging") or {}).get("next", {}).get("after")
        if not after:
            return rows


def requests_in(members, start, end):
    """People who joined the campaign between start and end (dates), once each, with the day they first joined."""
    first = {}
    for m in members:
        day, email = (m.get("added_to_campaign") or "")[:10], (m.get("email") or "").strip().lower()
        if start <= day <= end and email:
            first[email] = min(first.get(email, day), day)
    return first


def group(contact):
    x = (contact.get("x_factor") or "")[:2].upper()
    status = contact.get("leadstatus") or ""
    if x == "X4" or status == "Disqualified":
        return "disqualified"
    if status in ("Meeting Set", "Engaging"):
        return "qualified"
    if status == "Nurture":
        return "not now"
    return {"X1": "sales-ready", "X2": "hot", "X3": "mid-quality"}.get(x, "open")


def met(contact, asked):
    days = [(contact.get(k) or "")[:10] for k in ("leadmeeting_set_date", "contactmeeting_set_date", "engagements_last_meeting_booked")]
    return any(d and d >= asked for d in days)


def span(a, b):
    return (f"{a.day}–{b.day} {MONTHS[b.month - 1]}" if a.month == b.month
            else f"{a.day} {MONTHS[a.month - 1]}–{b.day} {MONTHS[b.month - 1]}")


def build(members, contacts, sunday):
    """The 3 lines, from the campaign members since the Monday before last and their HubSpot contacts (by email)."""
    monday, prev_monday = sunday - dt.timedelta(days=6), sunday - dt.timedelta(days=13)
    now = drop_internal(requests_in(members, monday.isoformat(), sunday.isoformat()), contacts)
    before = drop_internal(requests_in(members, prev_monday.isoformat(), (monday - dt.timedelta(days=1)).isoformat()), contacts)
    missing = [e for e in now if e not in contacts]
    if missing:
        stop(f"{len(missing)} of last week's demo requesters have no HubSpot contact.")
    counts = {}
    for e in now:
        g = group(contacts[e])
        counts[g] = counts.get(g, 0) + 1
    if sum(counts.values()) != len(now):
        stop("the groups don't add up to the demo requests.")
    meetings = sum(met(contacts[e], asked) for e, asked in now.items())
    parts = [f"{counts[g]} {g}" for g in ORDER if counts.get(g)]
    second = (", ".join(parts) + ". " if parts else "") + (
        "No meetings booked yet." if not meetings else f"{meetings} meeting{'' if meetings == 1 else 's'} booked.")
    return "\n".join([f"Demo requests, {span(monday, sunday)}: {len(now)} (week before: {len(before)})", second,
                      f"Leads tab: {LEADS_LINK}"])


def message(today=None):
    today = today or dt.datetime.now(PACIFIC).date()
    sunday = today - dt.timedelta(days=(today.weekday() + 1) % 7 or 7)   # the Sunday just gone
    if os.environ.get("WEEK_ENDING"):
        sunday = dt.date.fromisoformat(os.environ["WEEK_ENDING"])
        if sunday.weekday() != 6:
            stop(f"{sunday} isn't a Sunday.")
    s = hubspot()
    members = search(s, MEMBERS, [{"propertyName": "campaignid", "operator": "EQ", "value": DEMO_CAMPAIGN},
                                  # HubSpot's search takes a date as milliseconds at midnight UTC
                                  {"propertyName": "added_to_campaign", "operator": "GTE",
                                   "value": str(int(dt.datetime.combine(sunday - dt.timedelta(days=13), dt.time(), dt.timezone.utc).timestamp() * 1000))}],
                     ["added_to_campaign", "email", "campaignid"])
    if any((m.get("campaignid") or "")[:15] != DEMO_CAMPAIGN[:15] for m in members):
        stop("HubSpot returned members of another campaign.")
    emails = sorted({(m.get("email") or "").strip().lower() for m in members} - {""})
    contacts = {}
    for i in range(0, len(emails), 100):
        for c in search(s, "contacts", [{"propertyName": "email", "operator": "IN", "values": emails[i:i + 100]}], CONTACT_PROPS):
            contacts[(c.get("email") or "").lower()] = c
    return sunday, build(members, contacts, sunday)


def main():
    import posts_log
    from slack_send import is_test
    today = dt.datetime.now(PACIFIC).date()
    sunday = today - dt.timedelta(days=(today.weekday() + 1) % 7 or 7)
    if os.environ.get("WEEK_ENDING"):
        sunday = dt.date.fromisoformat(os.environ["WEEK_ENDING"])
    done = posts_log.posted(f"demo:{sunday}")
    if done and not is_test() and "--dry-run" not in sys.argv:
        print(f"Already posted: the demo requests for the week ending {sunday} went out at {done['at']}. Nothing to do.")
        return
    sunday, text = message()
    if "--dry-run" in sys.argv:
        print(text)
        return
    # The bot token (deletable, no link previews), the webhook as a backup: scripts/slack_send.py (14 Dec 2026)
    from slack_send import send
    send(text, "demand", "SLACK_WEBHOOK_DEMAND_GEN")
    if not is_test():
        posts_log.record(f"demo:{sunday}", channel="demand-gen-team")
    print("Posted to Slack:\n" + text)


if __name__ == "__main__":
    main()
