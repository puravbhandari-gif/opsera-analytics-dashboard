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
COMPANY_PROPS = ["name", "domain", "warmlylastseenat", "warmlylastpagesviewed7d", "warmlytotalpagesviewed7d", "lifecyclestage", "hs_num_open_deals"]
SIGNAL_PAGES = re.compile(r"/(demo|pricing)\b|-vs-|/vs-|alternative|compar", re.I)
REPEAT_VIEWS = 10   # 10 or more page views in the 7 days up to the last visit also counts as a buying signal
NAMES_FILE = Path(__file__).resolve().parent.parent / ".private" / "visitor_companies.json"   # never committed (.gitignore)


def companies(s, since_ms):
    """Companies Warmly saw (as synced to HubSpot). Counts go to the public file; names only to a private file for the DM."""
    rows = p.search(s, "companies", [{"propertyName": "warmlylastseenat", "operator": "GTE", "value": since_ms}], COMPANY_PROPS)
    public, private = [], []
    for c in rows:
        d = pacific_day(c.get("warmlylastseenat"))
        if not d:
            continue
        pages = [x.strip() for x in re.split(r"[,;\n]", c.get("warmlylastpagesviewed7d") or "") if x.strip()]
        views = int(float(c.get("warmlytotalpagesviewed7d") or 0))
        sig = sorted({re.sub(r"^https?://[^/]+", "", x) for x in pages if SIGNAL_PAGES.search(x)})
        kind = "customer" if (c.get("lifecyclestage") or "") == "customer" else ("open deal" if int(float(c.get("hs_num_open_deals") or 0)) else "prospect")
        signal = bool(sig) or views >= REPEAT_VIEWS
        public.append({"date": d.isoformat(), "kind": kind, "signal": signal, "signal_pages": len(sig), "views_7d": views})
        if signal or kind != "prospect":
            private.append({"date": d.isoformat(), "name": c.get("name") or c.get("domain"), "kind": kind, "views_7d": views,
                            "signal_pages": sig[:5]})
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
    seen, names = companies(s, since_ms)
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
        "companies_rule": f"Companies Warmly identified, by the day each was last seen. Buying signal: a demo, pricing, comparison or "
                          f"alternatives page, or {REPEAT_VIEWS}+ page views, in the 7 days up to that visit. Customer and open deal from HubSpot.",
        "companies": sorted(seen, key=lambda r: r["date"]), "company_weeks": [weeks[k] for k in sorted(weeks)]}, indent=1) + "\n")
    print(f"Visitor paths: {len(rows)} demo requests since {SINCE}, {sum(1 for r in rows if r['assets'])} with an asset form first, "
          f"{sum(sum(v.values()) for v in views.values())} people with an interactive demo view, {len(seen)} companies seen, "
          f"{sum(r['signal'] for r in seen)} with a buying signal.")


if __name__ == "__main__":
    main()
