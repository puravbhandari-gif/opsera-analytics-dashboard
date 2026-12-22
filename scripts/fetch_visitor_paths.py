"""What visitors do, the HubSpot side (Purav, 22 Dec 2026): counts for the "What visitors do" tab, written to
data/visitor_paths.json. One row per demo request with no name, email or company: the day, the original source,
visits and days from the first visit, whether a meeting followed, and which gated assets the person sent a form for
before asking for a demo. Plus interactive demo views (Walnut and Storylane) by the day of each person's latest view.

Demo requests are the DG-Demo Requests campaign, as everywhere else, with internal tests left out.
Run: HUBSPOT_TOKEN=... python scripts/fetch_visitor_paths.py (every update, after fetch_demo_campaign.py)
"""
import datetime as dt
import json
import re
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import fetch_hubspot as hub   # noqa: E402  (meeting search and record links)
import post_demand_gen as p   # noqa: E402  (HubSpot sign-in, campaign members, the internal-test rule)
from privacy import customer_pattern   # noqa: E402

OUT = Path(__file__).resolve().parent.parent / "data" / "visitor_paths.json"
SINCE = "2026-10-01"
PROPS = p.CONTACT_PROPS + ["hs_object_id", "hs_analytics_source", "hs_analytics_num_visits", "hs_analytics_first_timestamp"]
CONVERSION = "recent_conversion_event_name"
DEMO_FORM = re.compile(r"demo|contact us|talk to", re.I)   # the demo form itself is not an asset
INTERACTIVE = {"walnut": "w_demo_last_viewed", "storylane": "sl_last_demo_at"}
SOURCES = {"ORGANIC_SEARCH": "Search", "PAID_SEARCH": "Paid search", "DIRECT_TRAFFIC": "Direct", "REFERRALS": "Referrals",
           "SOCIAL_MEDIA": "Organic social", "PAID_SOCIAL": "Paid social", "EMAIL_MARKETING": "Email",
           "OTHER_CAMPAIGNS": "Other campaigns", "AI_REFERRALS": "AI assistants", "OFFLINE": "Offline", "": "Unknown"}
NAMES = customer_pattern()
# Gated asset forms, by the form name HubSpot records for each submission (checked against the form names on 22 Dec 2026)
ASSET_FORM = re.compile(r"report|white ?paper|ebook|e-book|guide|gartner|tokenomics|benchmark|playbook|handbook|checklist|download|on-demand|recording", re.I)
NOT_ASSET = re.compile(r"symposium|roundtable|book a meeting|happy hour|second form|demo|contact us|partners|subscriber", re.I)   # offers, events and other forms


def asset_title(name):
    """The asset a form gives, e.g. "AI Coding Impact 2026 Benchmark Report", or None when the form isn't a gated asset."""
    if not ASSET_FORM.search(name) or NOT_ASSET.search(name):
        return None
    if re.search(r"magic quadrant", name, re.I):
        return "Gartner Magic Quadrant report"   # the form was renamed during Q4, so 2 names
    return re.split(r"\s+[-–—]\s+Opsera", name)[0].strip()


def offer_title(name):
    """The Gartner Symposium "Claim your free modernization project" form: an offer claim, not a download (Purav, 22 Dec 2026)."""
    return "Gartner Symposium modernization offer" if re.search(r"symposium", name, re.I) and re.search(r"claim", name, re.I) else None


MATCH_PROPS = ["email", "hs_lead_status", "associatedcompanyid", "hs_object_id", "firstname", "lastname", "notes_last_contacted",
               "leadmeeting_set_date", "contactmeeting_set_date", "engagements_last_meeting_booked"]
MATCH_COMPANY = ["name", "domain", "notes_last_contacted", "hs_num_open_deals", "num_associated_deals"]
NOT_HELD = {"CANCELED", "CANCELLED", "NO_SHOW", "RESCHEDULED"}


def held_meetings(s, since_ms):
    """(Day booked, day held) of meetings that have happened, by contact and by company, from HubSpot's meeting records (Purav, 22 Dec
    2026): the start time has passed and the meeting wasn't cancelled, moved or missed. A booked date alone never counts,
    and a call already on the calendar before a download (a running weekly project call, say) isn't a result of it."""
    now = dt.datetime.now(dt.timezone.utc)
    rows = hub.search(s, "meetings", [{"propertyName": "hs_meeting_start_time", "operator": "GTE", "value": since_ms}],
                      ["hs_meeting_start_time", "hs_meeting_outcome", "hs_createdate"])
    both = lambda q: tuple(pacific_day(q.get(k) or q["hs_meeting_start_time"]).isoformat() for k in ("hs_createdate", "hs_meeting_start_time"))
    day = {str(m["id"]): both(m["properties"]) for m in rows
           if dt.datetime.fromisoformat(m["properties"]["hs_meeting_start_time"].replace("Z", "+00:00")) < now
           and (m["properties"].get("hs_meeting_outcome") or "").upper() not in NOT_HELD}
    out = {}
    for kind in ("contacts", "companies"):
        out[kind] = {}
        for mid, ids in hub.associations(s, "meetings", kind, day).items():
            for i in ids:
                out[kind].setdefault(i, []).append(day[mid])
    return out


def batch(s, obj, ids, props):
    out = {}
    ids = [i for i in dict.fromkeys(ids) if i]
    for i in range(0, len(ids), 100):
        for wait in (1, 2, 4, 8, 0):
            r = s.post(f"{p.API}/crm/v3/objects/{obj}/batch/read", timeout=60, json={"inputs": [{"id": x} for x in ids[i:i + 100]], "properties": props})
            if r.status_code != 429 or not wait:
                break
            time.sleep(wait)
        if r.status_code not in (200, 207):
            p.stop(f"HubSpot answered {r.status_code} reading {obj}.")
        out.update({x["id"]: x.get("properties") or {} for x in r.json().get("results", [])})
    return out


def match_results(s, subs, people, held):
    """Each asset download and offer claim matched, by the person and their company, to a demo request (any time), a meeting
    held after it, a deal for the company (open or closed), and a logged sales contact after it. Public rows carry no names."""
    all_ms = str(int(dt.datetime(2025, 1, 1, tzinfo=dt.timezone.utc).timestamp() * 1000))
    members = p.search(s, p.MEMBERS, [{"propertyName": "campaignid", "operator": "EQ", "value": p.DEMO_CAMPAIGN},
                                      {"propertyName": "added_to_campaign", "operator": "GTE", "value": all_ms}], ["email", "campaignid"])
    demo_emails = sorted({(m.get("email") or "").strip().lower() for m in members if m.get("email")})
    demo_companies = set()
    for i in range(0, len(demo_emails), 100):
        for c in p.search(s, "contacts", [{"propertyName": "email", "operator": "IN", "values": demo_emails[i:i + 100]}], ["email", "hs_lead_status", "associatedcompanyid"]):
            if not p.internal(c.get("email"), c) and c.get("associatedcompanyid"):
                demo_companies.add(c["associatedcompanyid"])
    demo_emails = set(demo_emails)
    cos = batch(s, "companies", [x["company"] for x in subs], MATCH_COMPANY)
    after = lambda v, d: bool(v) and pacific_day(v).isoformat() >= d
    public = []
    for x in subs:
        c, co = people.get(x["cid"], {}), cos.get(x["company"] or "", {})
        d = x["date"]
        demo = (c.get("email") or "").lower() in demo_emails or (x["company"] in demo_companies)
        contacted = after(c.get("notes_last_contacted"), d) or after(co.get("notes_last_contacted"), d)
        meeting = any(booked >= d and start >= d for booked, start in held["contacts"].get(x["cid"], []) + held["companies"].get(x["company"] or "", []))
        deals, open_ = int(float(co.get("num_associated_deals") or 0)), int(float(co.get("hs_num_open_deals") or 0))
        row = {"date": d, "kind": x["kind"], "title": x["title"], "demo": demo, "contacted": contacted, "meeting": meeting,
               "deal": deals > 0, "open_deal": open_ > 0}
        public.append(row)
    return public


def form_history(s, since_ms):
    """Every form submission since SINCE from each contact's form history (not only the latest form), internal and test
    contacts out. Returns ([date, form name, count] rows, {company id: [asset download dates]})."""
    rows = p.search(s, "contacts", [{"propertyName": "recent_conversion_date", "operator": "GTE", "value": since_ms}], MATCH_PROPS)
    rows = [c for c in rows if not p.internal(c.get("email"), c)]
    people = {c["hs_object_id"]: c for c in rows}
    sends, by_company, subs = {}, {}, []
    for i in range(0, len(rows), 50):
        chunk = rows[i:i + 50]
        for wait in (1, 2, 4, 8, 0):   # wait and try again when HubSpot says too many calls a second
            r = s.post(f"{p.API}/crm/v3/objects/contacts/batch/read", timeout=60,
                       json={"inputs": [{"id": c["hs_object_id"]} for c in chunk], "properties": ["associatedcompanyid"], "propertiesWithHistory": [CONVERSION]})
            if r.status_code != 429 or not wait:
                break
            time.sleep(wait)
        if r.status_code not in (200, 207):
            p.stop(f"HubSpot answered {r.status_code} reading form history.")
        for x in r.json().get("results", []):
            co = (x.get("properties") or {}).get("associatedcompanyid")
            cid = x["id"]
            for h in (x.get("propertiesWithHistory") or {}).get(CONVERSION) or []:
                d = pacific_day(h["timestamp"]).isoformat()
                name = (h.get("value") or "").strip()
                if d < SINCE or not name:
                    continue
                name = NAMES.sub("a customer", name) if NAMES else name
                sends[(d, name)] = sends.get((d, name), 0) + 1
                if co and asset_title(name):
                    by_company.setdefault(co, []).append((d, asset_title(name)))
                kind, title = ("asset", asset_title(name)) if asset_title(name) else ("offer", offer_title(name))
                if title:
                    subs.append({"cid": cid, "company": co, "date": d, "kind": kind, "title": title})
    return [[d, n, k, asset_title(n)] for (d, n), k in sorted(sends.items())], by_company, subs, people


def pacific_day(value):
    if not value:
        return None
    if value.isdigit():
        return dt.datetime.fromtimestamp(int(value) / 1000, dt.timezone.utc).astimezone(p.PACIFIC).date()
    return dt.datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone(p.PACIFIC).date()


def assets_before(s, cid, asked):
    """Names of the forms this contact sent before the demo request (not the demo form), oldest first. The demo form's own time
    decides, so a form sent minutes earlier on the same day counts (Purav, 22 Dec 2026)."""
    r = s.get(f"{p.API}/crm/v3/objects/contacts/{cid}", params={"propertiesWithHistory": CONVERSION}, timeout=60)
    hist = (r.json().get("propertiesWithHistory") or {}).get(CONVERSION) or [] if r.status_code == 200 else []
    seen, stamp = [], lambda h: dt.datetime.fromisoformat(h["timestamp"].replace("Z", "+00:00"))
    # the campaign day is when Salesforce added the person, up to 2 days after the form; no demo form then: earlier days only
    first_ok = (dt.date.fromisoformat(asked) - dt.timedelta(days=2)).isoformat()
    demos = [stamp(h) for h in hist if DEMO_FORM.search(h.get("value") or "") and first_ok <= pacific_day(h["timestamp"]).isoformat() <= asked]
    before = (lambda h: stamp(h) < min(demos)) if demos else (lambda h: pacific_day(h["timestamp"]).isoformat() < asked)
    for h in sorted(hist, key=stamp):
        name = (h.get("value") or "").strip()
        if name and not DEMO_FORM.search(name) and before(h) and name not in seen:
            seen.append(NAMES.sub("a customer", name) if NAMES else name)
    return seen


def main():
    s = p.hubspot()
    since_ms = str(int(dt.datetime.fromisoformat(SINCE).replace(tzinfo=dt.timezone.utc).timestamp() * 1000))
    members = p.search(s, p.MEMBERS, [{"propertyName": "campaignid", "operator": "EQ", "value": p.DEMO_CAMPAIGN},
                                      {"propertyName": "added_to_campaign", "operator": "GTE", "value": since_ms}],
                       ["added_to_campaign", "email", "campaignid"])
    end = (dt.datetime.now(p.PACIFIC).date() - dt.timedelta(days=1)).isoformat()
    first = p.requests_in(members, SINCE, end)
    emails, contacts = sorted(first), {}
    for i in range(0, len(emails), 100):
        for c in p.search(s, "contacts", [{"propertyName": "email", "operator": "IN", "values": emails[i:i + 100]}], PROPS):
            contacts[(c.get("email") or "").lower()] = c
    first = p.drop_internal(first, contacts)
    rows = []
    for e, day in sorted(first.items(), key=lambda kv: kv[1]):
        c = contacts.get(e)
        if not c:
            rows.append({"date": day, "source": "Unknown", "visits": None, "days": None, "meeting": False, "assets": [], "downloads": []})
            continue
        fv = pacific_day(c.get("hs_analytics_first_timestamp"))
        earlier = assets_before(s, c["hs_object_id"], day)
        rows.append({"date": day, "source": SOURCES.get(c.get("hs_analytics_source") or "", (c.get("hs_analytics_source") or "").title()),
                     "visits": int(c["hs_analytics_num_visits"]) if (c.get("hs_analytics_num_visits") or "").isdigit() else None,
                     "days": (dt.date.fromisoformat(day) - fv).days if fv else None,
                     "meeting": p.met(c, day), "assets": earlier, "downloads": sorted({asset_title(n) for n in earlier} - {None})})
    views = {}
    for tool, prop in INTERACTIVE.items():
        for c in p.search(s, "contacts", [{"propertyName": prop, "operator": "GTE", "value": since_ms}], ["email", "hs_lead_status", prop]):
            if p.internal(c.get("email"), c):
                continue
            d = pacific_day(c.get(prop))
            if d:
                views.setdefault(d.isoformat(), {"walnut": 0, "storylane": 0})[tool] += 1
    form_sends, assets_by_company, subs, people = form_history(s, since_ms)
    matched = match_results(s, subs, people, held_meetings(s, since_ms))
    OUT.write_text(json.dumps({
        "source": "HubSpot: people added to the DG-Demo Requests campaign (internal tests left out), each with their contact's "
                  "original source, visits, first visit, meetings and earlier form sends; Walnut and Storylane fields for interactive demos",
        "pulled_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"), "start_date": SINCE, "end_date": end,
        "requests": rows, "interactive_demo_views": [{"date": d, **v} for d, v in sorted(views.items())],
        "form_sends_rule": "Every form submission since 1 Oct 2026 from each contact's HubSpot form history, internal and test contacts out. "
                           "Asset downloads are the gated asset forms.",
        "asset_form_pattern": ASSET_FORM.pattern, "form_sends": form_sends,
        "matches_rule": "Each asset download and offer claim, matched by the person and their company in HubSpot: a demo request "
                        "(DG-Demo Requests, any time), a meeting booked and held since (HubSpot's meeting records, not cancelled), a deal for the company (open or closed), and a "
                        "logged sales contact after it. No names are kept.",
        "matches": sorted(matched, key=lambda r: (r["date"], r["kind"], r["title"]))}, indent=1) + "\n")
    print(f"Visitor paths: {len(rows)} demo requests since {SINCE}, {sum(1 for r in rows if r['downloads'])} with an asset download first, "
          f"{sum(sum(v.values()) for v in views.values())} people with an interactive demo view, "
          f"{sum(r[2] for r in form_sends)} form sends "
          f"({sum(r[2] for r in form_sends if r[3])} on asset forms).")
    for k in ("asset", "offer"):
        m = [r for r in matched if r["kind"] == k]
        print(f"{k}: {len(m)} sends, demo {sum(r['demo'] for r in m)}, contacted {sum(r['contacted'] for r in m)}, "
              f"meeting {sum(r['meeting'] for r in m)}, deal {sum(r['deal'] for r in m)} (open {sum(r['open_deal'] for r in m)})")
    names_count = {}
    for r in form_sends:
        names_count[r[1]] = names_count.get(r[1], 0) + r[2]
    for n, k in sorted(names_count.items(), key=lambda kv: -kv[1])[:60]:   # form names only, to check the asset rule
        print(f"  {k:4d}  {'ASSET ' if asset_title(n) else '      '}{n[:110]}")


if __name__ == "__main__":
    main()
