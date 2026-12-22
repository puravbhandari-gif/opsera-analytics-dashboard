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
COMPANY_PROPS = ["name", "domain", "warmlylastseenat", "warmlylastpagesviewed7d", "warmlytotalpagesviewed7d", "warmlytotalsessions",
                 "warmlytotalsessions7d", "warmlytotalactivetime7d", "warmlyutmsources", "lifecyclestage", "hs_num_open_deals", "hs_object_id"]
# The robot rule for Warmly (Purav, 22 Dec 2026), as close to Google Analytics' as HubSpot's Warmly fields allow: HubSpot gets
# each company's 7-day totals, not each visit's source. A company counts only when its 7 days up to the last visit were engaged:
# 10+ active seconds or 2+ pages. A company whose visits only came on email link tags needs 10+ active seconds (link checkers
# open 1 or more pages for 0 seconds). Email tags as on the Website visits tab.
EMAIL_TAGS = {"hs_email", "dg_newsletter", "hubspot", "newsletter"}


def warmly_robot(c):
    active = float(c.get("warmlytotalactivetime7d") or 0)
    pages = int(float(c.get("warmlytotalpagesviewed7d") or 0))
    sources = {x.strip().lower() for x in re.split(r"[;,]", c.get("warmlyutmsources") or "") if x.strip()}
    if sources and sources <= EMAIL_TAGS:
        return active < 10
    return active < 10 and pages < 2
# Buying signal (Purav, 22 Dec 2026): viewed /pricing or /demo, or downloaded a gated asset, in the 7 days up to the last
# visit, AND 2 or more visits in all (Warmly's session count)
SIGNAL_PAGES = re.compile(r"/(demo|pricing)/?$", re.I)
MIN_VISITS = 2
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
NAMES_FILE = Path(__file__).resolve().parent.parent / ".private" / "visitor_companies.json"   # never committed (.gitignore)


def offer_title(name):
    """The Gartner Symposium "Claim your free modernization project" form: an offer claim, not a download (Purav, 22 Dec 2026)."""
    return "Gartner Symposium modernization offer" if re.search(r"symposium", name, re.I) and re.search(r"claim", name, re.I) else None


MATCH_PROPS = ["email", "hs_lead_status", "associatedcompanyid", "hs_object_id", "firstname", "lastname", "notes_last_contacted",
               "leadmeeting_set_date", "contactmeeting_set_date", "engagements_last_meeting_booked"]
MATCH_COMPANY = ["name", "domain", "notes_last_contacted", "engagements_last_meeting_booked", "hs_last_booked_meeting_date",
                 "hs_num_open_deals", "num_associated_deals"]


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


def match_results(s, subs, people):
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
    public, private = [], []
    for x in subs:
        c, co = people.get(x["cid"], {}), cos.get(x["company"] or "", {})
        d = x["date"]
        demo = (c.get("email") or "").lower() in demo_emails or (x["company"] in demo_companies)
        contacted = after(c.get("notes_last_contacted"), d) or after(co.get("notes_last_contacted"), d)
        meeting = p.met(c, d) or after(co.get("engagements_last_meeting_booked"), d) or after(co.get("hs_last_booked_meeting_date"), d)
        deals, open_ = int(float(co.get("num_associated_deals") or 0)), int(float(co.get("hs_num_open_deals") or 0))
        row = {"date": d, "kind": x["kind"], "title": x["title"], "demo": demo, "contacted": contacted, "meeting": meeting,
               "deal": deals > 0, "open_deal": open_ > 0}
        public.append(row)
        person = " ".join(filter(None, [c.get("firstname"), c.get("lastname")])) or "Name not in HubSpot"
        private.append({**row, "person": person, "company": co.get("name") or co.get("domain") or "No company in HubSpot"})
    return public, private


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


def companies(s, since_ms, assets_by_company):
    """Companies Warmly saw (as synced to HubSpot). Counts go to the public file; names only to a private file for the DM."""
    rows = p.search(s, "companies", [{"propertyName": "warmlylastseenat", "operator": "GTE", "value": since_ms}], COMPANY_PROPS)
    public, private = [], []
    for c in rows:
        d = pacific_day(c.get("warmlylastseenat"))
        if not d or warmly_robot(c):
            continue
        pages = [x.strip() for x in re.split(r"[,;\n]", c.get("warmlylastpagesviewed7d") or "") if x.strip()]
        views = int(float(c.get("warmlytotalpagesviewed7d") or 0))
        visits = max(int(float(c.get("warmlytotalsessions") or 0)), int(float(c.get("warmlytotalsessions7d") or 0)))
        sig = sorted({re.sub(r"[?#].*$", "", re.sub(r"^https?://[^/]+", "", x)) for x in pages if SIGNAL_PAGES.search(re.sub(r"[?#].*$", "", x))})
        week = (d - dt.timedelta(days=6)).isoformat()
        got = sorted({title for a, title in assets_by_company.get(c.get("hs_object_id"), []) if week <= a <= d.isoformat()})
        name = c.get("name") or c.get("domain") or ""
        customer = (c.get("lifecyclestage") or "") == "customer" or bool(NAMES and NAMES.search(name)) or bool(NAMES and NAMES.search(c.get("domain") or ""))
        kind = "customer" if customer else ("open deal" if int(float(c.get("hs_num_open_deals") or 0)) else "prospect")
        signal = bool(sig or got) and visits >= MIN_VISITS
        public.append({"date": d.isoformat(), "kind": kind, "signal": signal, "signal_pages": len(sig), "asset_downloads": len(got),
                       "visits": visits, "views_7d": views})
        if signal or kind != "prospect":
            private.append({"date": d.isoformat(), "name": name, "kind": kind, "signal": signal,
                            "visits": visits, "views_7d": views, "signal_pages": sig[:5], "assets": got})
    return public, private


def pacific_day(value):
    if not value:
        return None
    if value.isdigit():
        return dt.datetime.fromtimestamp(int(value) / 1000, dt.timezone.utc).astimezone(p.PACIFIC).date()
    return dt.datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone(p.PACIFIC).date()


def assets_before(s, cid, asked):
    """Names of the forms this contact sent before the demo request (not the demo form), oldest first."""
    r = s.get(f"{p.API}/crm/v3/objects/contacts/{cid}", params={"propertiesWithHistory": CONVERSION}, timeout=60)
    hist = (r.json().get("propertiesWithHistory") or {}).get(CONVERSION) or [] if r.status_code == 200 else []
    seen = []
    for h in sorted(hist, key=lambda h: h["timestamp"]):
        name = (h.get("value") or "").strip()
        if name and not DEMO_FORM.search(name) and pacific_day(h["timestamp"]).isoformat() < asked and name not in seen:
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
            rows.append({"date": day, "source": "Unknown", "visits": None, "days": None, "meeting": False, "assets": []})
            continue
        fv = pacific_day(c.get("hs_analytics_first_timestamp"))
        rows.append({"date": day, "source": SOURCES.get(c.get("hs_analytics_source") or "", (c.get("hs_analytics_source") or "").title()),
                     "visits": int(c["hs_analytics_num_visits"]) if (c.get("hs_analytics_num_visits") or "").isdigit() else None,
                     "days": (dt.date.fromisoformat(day) - fv).days if fv else None,
                     "meeting": p.met(c, day), "assets": assets_before(s, c["hs_object_id"], day)})
    views = {}
    for tool, prop in INTERACTIVE.items():
        for c in p.search(s, "contacts", [{"propertyName": prop, "operator": "GTE", "value": since_ms}], ["email", "hs_lead_status", prop]):
            if p.internal(c.get("email"), c):
                continue
            d = pacific_day(c.get(prop))
            if d:
                views.setdefault(d.isoformat(), {"walnut": 0, "storylane": 0})[tool] += 1
    form_sends, assets_by_company, subs, people = form_history(s, since_ms)
    matched, matched_names = match_results(s, subs, people)
    (NAMES_FILE.parent).mkdir(exist_ok=True)
    (NAMES_FILE.parent / "asset_matches.json").write_text(json.dumps(matched_names, indent=1) + "\n")
    seen, names = companies(s, since_ms, assets_by_company)
    # Each company counts on the day it was last seen, so a week's count drops as companies come back. The first read of
    # each finished week (Monday to Sunday) is kept as it was (first-read numbers are kept).
    weeks = {w["week_start"]: w for w in (json.loads(OUT.read_text()).get("company_weeks", []) if OUT.exists() else [])}
    last_sunday = dt.date.fromisoformat(end) - dt.timedelta(days=(dt.date.fromisoformat(end).weekday() + 1) % 7)
    mon = (last_sunday - dt.timedelta(days=6)).isoformat()
    if mon not in weeks:
        wk = [r for r in seen if mon <= r["date"] <= last_sunday.isoformat()]
        weeks[mon] = {"week_start": mon, "read": end, "companies": len(wk), "signal": sum(r["signal"] for r in wk),
                      "customers": sum(r["kind"] == "customer" for r in wk), "open_deals": sum(r["kind"] == "open deal" for r in wk)}
    NAMES_FILE.parent.mkdir(exist_ok=True)
    NAMES_FILE.write_text(json.dumps(names, indent=1) + "\n")
    OUT.write_text(json.dumps({
        "source": "HubSpot: people added to the DG-Demo Requests campaign (internal tests left out), each with their contact's "
                  "original source, visits, first visit, meetings and earlier form sends; Walnut and Storylane fields for interactive demos",
        "pulled_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"), "start_date": SINCE, "end_date": end,
        "requests": rows, "interactive_demo_views": [{"date": d, **v} for d, v in sorted(views.items())],
        "companies_rule": f"Companies Warmly identified, by the day each was last seen, without robots: the 7 days up to the last visit "
                          f"must be engaged (10+ active seconds or 2+ pages; 10+ seconds when every visit came on an email link). Buying signal: "
                          f"viewed /pricing or /demo, or downloaded a gated asset, in those 7 days, and {MIN_VISITS} or more visits in all. "
                          f"Customers are HubSpot customers and anyone on the customer list.",
        "form_sends_rule": "Every form submission since 1 Oct 2026 from each contact's HubSpot form history, internal and test contacts out. "
                           "Asset downloads are the gated asset forms.",
        "asset_form_pattern": ASSET_FORM.pattern, "form_sends": form_sends,
        "matches_rule": "Each asset download and offer claim, matched by the person and their company in HubSpot: a demo request "
                        "(DG-Demo Requests, any time), a meeting held after it, a deal for the company (open or closed), and a "
                        "logged sales contact after it. Names are only in Purav's DM.",
        "matches": sorted(matched, key=lambda r: (r["date"], r["kind"], r["title"])),
        "companies": sorted(seen, key=lambda r: r["date"]), "company_weeks": [weeks[k] for k in sorted(weeks)]}, indent=1) + "\n")
    print(f"Visitor paths: {len(rows)} demo requests since {SINCE}, {sum(1 for r in rows if r['assets'])} with an asset form first, "
          f"{sum(sum(v.values()) for v in views.values())} people with an interactive demo view, {len(seen)} companies seen, "
          f"{sum(r['signal'] for r in seen)} with a buying signal, {sum(r[2] for r in form_sends)} form sends "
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
