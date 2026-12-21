"""Pull marketing contacts, the meetings and deals linked to them, and event sign-up lists
from HubSpot into data/hubspot.json. Counts and dates only: no names, emails or companies.
Read-only. Needs the HUBSPOT_TOKEN env var (a GitHub secret, a HubSpot Service Key).

Agreed with Purav on 22 Oct 2026:
- Contacts = contacts created by a website form since 1 Sep. Contacts from the Salesforce sync,
  Warmly, the Claude connector, Reo, Clay and other imports are left out.
- Event sign-ups imported from Luma are their own line, never added to form contacts.
- A contact is LinkedIn if any of these say so, counted once: HubSpot's Original Source is LinkedIn,
  its UTM source is linkedin / Kumar link / opseralinkedin / opserasocial, or Luma says LinkedIn.
- Meetings = calendar meetings linked to one of those marketing contacts.
- Event lists are each their own line: Flutter guests (Luma import), Flutter attendees,
  Tokenomics (may overlap with the website event form) and Gartner booth scans (not sign-ups).
"""
import collections
import datetime as dt
import json
import os
import re
import sys
from pathlib import Path
from urllib.parse import urlparse
from zoneinfo import ZoneInfo

import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

API = "https://api.hubapi.com"
START_DATE = "2026-04-01"   # from 1 Apr, so "Last 3 months" can compare with the 3 months before
SINCE = f"{START_DATE}T00:00:00Z"
OUT = Path(__file__).resolve().parent.parent / "data" / "hubspot.json"
PACIFIC = ZoneInfo("America/Los_Angeles")   # same days as Google Analytics
LINKEDIN_UTM = {"linkedin", "kumar link", "opseralinkedin", "opserasocial"}
EVENT_LISTS = [   # (key, line label, exact HubSpot list name, note)
    ("flutter_guests", "Flutter 2026: signed up (early Luma copy, 2 Sep)", "Opsera Flutter 2026_ The AI-SDLC Summit - Guests - 2026-09-02-20-27-29.csv", "An early copy of the Luma list. Luma's full list is above"),
    ("flutter_attended", "Flutter 2026: attended", "Flutter 2026 Attendees",
     "The HubSpot list \"Flutter 2026 Attendees\", kept apart from Luma. Luma counts 119 checked in, 94 of them not Opsera staff"),   # 119 (Luma) against 86 explained, 21 Dec 2026
    ("tokenomics", "Tokenomics webinar", "DG-FY27-Q3-Tokenomics-Webinar", "May overlap with the website event form"),
    ("gartner_scans", "Gartner booth scans", "Gartner IT Symposium 2026 booth scans", "Booth scans, not sign-ups"),
]
# One row per event for the Events tab (agreed 28 Oct 2026). Lists are matched by their exact HubSpot name; each
# 2026 webinar and roundtable list is filled by that event's own form. Dates are the event's last day, from the live
# event page or the GTM calendar; None means the date isn't known, so meetings afterwards aren't counted.
# (key, name, kind, first day, last day, sign-up lists, attended lists, event pages, note)
EVENT_ROWS = [
    ("appsec_agents", "Meet the Opsera AppSec agents", "Webinar", "2026-04-08", "2026-04-08",
     ["Meet the Agents workshop registrants"], [], ["/events/meet-the-opsera-appsec-agents-for-ai-builders"], ""),
    ("ai_benchmark", "AI benchmark report", "Webinar", None, None, ["AI BM Report Webinar Registrants"], [], [], "Event date not known"),
    ("ai_adoption", "Copilot, Cursor, Claude Code: what 250k developers revealed", "Webinar", "2026-04-29", "2026-04-29",
     ["DG-FY27-Q1-AI-Adoption-Webinar"], [], ["/events/copilot-cursor-claude-code-what-250k-developers-revealed"],
     "Sign-ups include people who asked for the recording"),
    # The AI budget webinar on 25 Jun was the online Gartner Magic Quadrant roundtable (confirmed by Purav, 28 Oct 2026)
    ("mq_roundtable", "AI budget burning: Gartner Magic Quadrant roundtable", "Webinar", "2026-06-25", "2026-06-25",
     ["DG-FY27-Q2-MQ-Roundtable"], [],
     ["/events/ai-budget-burning-how-to-convert-ai-panic-into-tangible-business-results",
      "/events/ai-budget-burning-how-to-convert-ai-spend-into-tangible-business-results"], "Online executive roundtable"),
    ("tokenomics", "Tokenomics: the currency of enterprise AI", "Webinar", "2026-09-15", "2026-09-15",
     ["DG-FY27-Q3-Tokenomics-Webinar"], [], ["/events/tokenomics-the-currency-of-enterprise-ai"], "Sign-ups may overlap with the event page form"),
    ("flutter", "Flutter 2026: the AI-SDLC Summit", "Event", "2026-10-01", "2026-10-01",
     ["Opsera Flutter 2026_ The AI-SDLC Summit - Guests - 2026-09-02-20-27-29.csv"], ["Flutter 2026 Attendees"], ["/flutter-2026-ai-sdlc-summit"],
     "Signed up and attended are HubSpot lists from an early copy of the Luma list (2 Sep) and the attendee import. Luma's full list is in Flutter 2026 on Luma above. Includes the fireside chat with Sheila Jordan"),   # the fireside chat was part of Flutter 2026 (Purav, 6 Nov 2026)
    ("gartner", "Gartner IT Symposium/Xpo, Orlando", "Event", "2026-10-19", "2026-10-22",
     [], ["Gartner IT Symposium 2026 booth scans"], ["/gartner-symposium", "/events/gartner-summit-2026"], "Attended means booth scans"),
    ("github_universe", "GitHub Universe", "Event", "2026-10-28", "2026-10-29", [], [],
     ["/events/github-universe", "/github-universe-happy-hour"], "No HubSpot list yet"),
]
# Each 2026 event's Salesforce campaign, as HubSpot stores it on contacts in "Salesforce Campaign IDs"
# (salesforcecampaignids, 18-character IDs). Since 19 Nov 2026 (Purav) the name comes from HubSpot's synced "Salesforce
# Campaigns" object; the names below, from Salesforce's 29 Oct list, are only used if that lookup fails.
SF_CAMPAIGN_OBJECT = "p7462438_salesforce_campaigns"


def sf_campaign_names(s):
    """Salesforce campaign ID (first 15 characters) -> name, from HubSpot's synced Salesforce Campaigns object."""
    names, after = {}, None
    while True:
        r = s.get(f"{API}/crm/v3/objects/{SF_CAMPAIGN_OBJECT}", timeout=60,
                  params={"limit": 100, "properties": "campaign_name,salesforceobjectid", **({"after": after} if after else {})})
        if r.status_code != 200:
            print(f"Salesforce campaign names from HubSpot failed ({r.status_code}); using the 29 Oct names instead")
            return {}
        j = r.json()
        for c in j.get("results", []):
            p = c.get("properties") or {}
            if p.get("salesforceobjectid") and p.get("campaign_name"):
                names[p["salesforceobjectid"][:15]] = p["campaign_name"]
        after = (j.get("paging") or {}).get("next", {}).get("after")
        if not after:
            print(f"Salesforce campaign names: {len(names)} from HubSpot")
            return names
EVENT_SF_CAMPAIGNS = {
    "appsec_agents": ("DG-FY27-Q1-Meet-the-Agents-Webinar", "701UR00000nYKL4YAO"),
    "ai_benchmark": ("DG-FY27-Q1-AI-BM-Report-Webinar", "701UR00000oazZlYAI"),
    "ai_adoption": ("DG-FY27-Q1-AI-Adoption-Webinar", "701UR00000m5YjoYAE"),
    "mq_roundtable": ("DG-FY27-Q2-MQ-Roundtable", "701UR00000qFOGzYAO"),
    "tokenomics": ("DG-FY27-Q3-Tokenomics-Webinar", "701UR00000tWqi9YAC"),
    "flutter": ("DG-FY27-Q3-SC-Flutter-Summit", "701UR00000vIfboYAC"),
    "gartner": ("DG-FY27-Q3-Gartner-Xpo", "701UR00000vaGzyYAE"),
    "github_universe": ("DG-FY27-Q3-GitHub-Universe-2026", "701UR00000vvO3BYAU"),
}
AI_TOOLS = [("chatgpt", r"chatgpt|openai"), ("gemini", r"gemini|bard"), ("perplexity", r"perplexity"),
            ("claude", r"claude|anthropic"), ("copilot", r"copilot")]   # same as scripts/fetch_data.py
EVENT_WORDS = ("event", "webinar", "summit", "flutter", "gartner", "tokenomics", "dreamforce")
CONTACT_PROPS = ["createdate", "hs_object_source", "hs_analytics_source", "hs_analytics_source_data_1", "hs_analytics_source_data_2",
                 "hs_analytics_first_referrer", "utm_source", "utm_source_fc", "utm_source_rc", "luma_referrer",
                 "first_conversion_event_name", "recent_conversion_event_name", "hs_analytics_first_url",
                 "utm_campaign_fc", "hs_analytics_first_touch_converting_campaign"]

# How each deal came in (agreed 27 Oct 2026): one line per marketing deal, open, won or lost (lost from 9 Nov 2026), with no company,
# person or job title. HubSpot has no product field, so the product comes from words in the deal name;
# only the product is kept, never the name. Checked in order; a deal can name more than 1 product.
PRODUCTS = [(r"sfdc|salesforce|agentforce|agentforge", "Salesforce DevOps"), (r"brickforge", "BrickForge"),
            (r"(?<!brick)(?<!agent)forge", "Forge"), (r"unified insights|dora", "Unified Insights"),
            (r"copilot", "Copilot"), (r"platform|sdlc", "Platform"), (r"\bagents?\b", "Agents"), (r"pipeline", "Pipelines")]
SOURCE_NAMES = {"ORGANIC_SEARCH": "Search engines", "DIRECT_TRAFFIC": "Direct", "PAID_SEARCH": "Paid search", "PAID_SOCIAL": "Paid social",
                "SOCIAL_MEDIA": "Social media", "EMAIL_MARKETING": "Email", "REFERRALS": "Other websites", "AI_REFERRALS": "AI tools",
                "OTHER_CAMPAIGNS": "Other campaigns", "OFFLINE": "Offline (import, event or sales tool)"}


def first_came_from(p):
    """Where the person first came from, in plain words."""
    src = p.get("hs_analytics_source") or ""
    detail = f"{p.get('hs_analytics_source_data_1') or ''} {p.get('hs_analytics_first_referrer') or ''}".lower()
    if linkedin_fields(p):
        return "LinkedIn"
    if src == "ORGANIC_SEARCH" and "google" in detail:
        return "Google search"
    if src == "AI_REFERRALS":
        return f"AI tools ({ai_tool(p)})" if ai_tool(p) not in (None, "other") else "AI tools"
    return SOURCE_NAMES.get(src, "Not recorded")


def first_page(url):
    """The first page as an opsera.ai address, cut at "?" (no tracking codes)."""
    if not url:
        return "Not recorded"
    u = urlparse(url)
    path = (u.path.split("@")[0].rstrip("/") or "/")
    return path if u.netloc in ("opsera.ai", "www.opsera.ai") else f"{u.netloc}{path}"


def products_in(name):
    found = [label for pattern, label in PRODUCTS if re.search(pattern, (name or "").lower())]
    if "Salesforce DevOps" in found and "Pipelines" in found:
        found.remove("Pipelines")   # Salesforce pipelines are part of Salesforce DevOps
    return ", ".join(dict.fromkeys(found)) or "Not named in the deal"


def stop(msg):
    print(f"\nSTOPPED: {msg}", file=sys.stderr)
    sys.exit(1)


def session():
    token = os.environ.get("HUBSPOT_TOKEN")
    if not token:
        stop("The HUBSPOT_TOKEN secret is missing.")
    s = requests.Session()
    s.headers["Authorization"] = f"Bearer {token}"
    # HubSpot allows only a few requests a second; on 9 Nov 2026 a busy run hit that limit (429) and stopped. Every request
    # now waits and tries again, up to 6 times, using the wait HubSpot asks for, before giving up.
    retry = Retry(total=6, backoff_factor=1.5, status_forcelist=(429, 500, 502, 503, 504),
                  allowed_methods=None, respect_retry_after_header=True, raise_on_status=False)
    s.mount("https://", HTTPAdapter(max_retries=retry))
    return s


def call(s, method, path, partial_ok=False, **kw):
    r = s.request(method, API + path, timeout=60, **kw)
    if r.status_code == 207 and partial_ok:
        j = r.json()   # some records simply have no associations; anything else is a real problem
        bad = [e for e in j.get("errors", []) if e.get("subCategory") != "crm.associations.NO_ASSOCIATIONS_FOUND"]
        if bad:
            stop(f"HubSpot {method} {path} returned errors: {str(bad[:2])[:300]}")
        return j
    if r.status_code != 200:
        stop(f"HubSpot {method} {path} returned {r.status_code}: {r.text[:300]}")
    return r.json()


EMAIL_ADDRESS = re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+")


def marketing_emails(s, since):
    """Marketing emails sent since `since`, with HubSpot's own send, open and click counts (for Look up).
    Only the email's name and subject are kept, never who it went to. Optional: a problem here is reported
    in the file instead of stopping the whole HubSpot update (added 28 Oct 2026)."""
    rows, after = [], None
    while True:
        r = s.get(f"{API}/marketing/v3/emails", params={"limit": 100, "includeStats": "true", **({"after": after} if after else {})}, timeout=60)
        if r.status_code != 200:
            return {"error": f"HubSpot marketing emails returned {r.status_code}: {r.text[:200]}", "rows": []}
        j = r.json()
        for e in j.get("results", []):
            sent_on = (e.get("publishDate") or "")[:10]
            counters = (e.get("stats") or {}).get("counters") or {}
            if not sent_on or sent_on < since or not counters.get("sent"):
                continue   # drafts and emails never sent have no numbers
            name, subject = e.get("name") or "", e.get("subject") or ""
            if EMAIL_ADDRESS.search(name) or EMAIL_ADDRESS.search(subject):
                continue   # never publish an email address
            delivered = counters.get("delivered") or counters.get("sent")
            rows.append({"sent_on": sent_on, "name": name, "subject": subject, "kind": e.get("type") or "", "campaign_id": e.get("campaign") or "",
                         "sends": counters.get("sent", 0), "opens": counters.get("open", 0), "clicks": counters.get("click", 0),
                         "open_rate_pct": round(counters.get("open", 0) / delivered * 100, 1) if delivered else None,
                         "click_rate_pct": round(counters.get("click", 0) / delivered * 100, 1) if delivered else None})
        after = (j.get("paging") or {}).get("next", {}).get("after")
        if not after:
            return {"error": None, "rows": sorted(rows, key=lambda x: x["sent_on"])}


# Privacy for Look up (agreed 28 Oct 2026). Internal email and list names often hold staff first names and
# target companies, so they're stored only as scrambled word codes for matching. Emails show their subject
# line (what recipients saw); lists show only a plain label and the number of people. Target-account
# emails and lists, and HubSpot's automatic lists, are left out entirely, so a company name can't be probed.
TARGET_ACCOUNTS = re.compile(r"\b(abm|abx|microsite)\b", re.I)
LEFT_OUT_CAMPAIGN = re.compile(r"^(\d+-)?ET-|^[a-z0-9-]+\.[a-z]{2,}$", re.I)   # sales outreach codes and spam sites (agreed 28 Oct 2026)
AUTOMATIC_LISTS = re.compile(r"^\s*(\[abm\]|abm\b|abx\b|\[email\]|\[workflows\]|\[ads\]|target\b)", re.I)


def word_index(text):
    """Words as short scrambled codes (FNV-1a, 32 bits): Look up can match a word without the file holding the text."""
    out = []
    for w in dict.fromkeys(re.findall(r"[a-z0-9]+", (text or "").lower())):
        if len(w) < 3:
            continue
        h = 0x811C9DC5
        for b in w.encode():
            h = ((h ^ b) * 0x01000193) & 0xFFFFFFFF
        out.append(f"{h:08x}")
    return out


def public_emails(found):
    if found["error"]:
        return found
    rows = [{k: v for k, v in e.items() if k not in ("name", "campaign_id")} | {"words": word_index(f"{e['name']} {e['subject']}")}
            for e in found["rows"] if not TARGET_ACCOUNTS.search(e["name"]) and not e["subject"].startswith("Built for ")]
    return {"error": None, "left_out_target_accounts": len(found["rows"]) - len(rows), "rows": rows}


def public_lists(found, since):
    if found["error"]:
        return found
    rows = [{"people": l["people"], "kind": l["kind"], "updated_on": l["updated_on"], "words": word_index(l["name"])}
            for l in found["rows"] if not AUTOMATIC_LISTS.search(l["name"]) and l["updated_on"] >= since]
    return {"error": None, "rows": sorted(rows, key=lambda x: -(x["people"] or 0))}


def all_lists(s):
    """Every HubSpot list's name and how many people are on it (for Look up). No members are read."""
    rows, offset = [], 0
    while True:
        r = s.post(f"{API}/crm/v3/lists/search", json={"query": "", "count": 500, "offset": offset, "additionalProperties": ["hs_list_size"]}, timeout=60)
        if r.status_code != 200:
            return {"error": f"HubSpot lists returned {r.status_code}: {r.text[:200]}", "rows": []}
        j = r.json()
        for l in j.get("lists", []):
            name = l.get("name") or ""
            if EMAIL_ADDRESS.search(name):
                continue
            size = (l.get("additionalProperties") or {}).get("hs_list_size")
            rows.append({"name": name, "people": int(size) if size not in (None, "") else None,
                         "kind": {"DYNAMIC": "Active", "MANUAL": "Static", "SNAPSHOT": "Static"}.get(l.get("processingType"), l.get("processingType") or ""),
                         "updated_on": (l.get("updatedAt") or "")[:10]})
        if not j.get("hasMore"):
            return {"error": None, "rows": sorted(rows, key=lambda x: x["name"].lower())}
        offset = j.get("offset", offset + 500)


def search(s, obj, filters, props):
    rows, after = [], None
    while True:
        body = {"filterGroups": [{"filters": filters}], "properties": props, "limit": 200, "sorts": [{"propertyName": "hs_object_id", "direction": "ASCENDING"}]}
        if after:
            body["after"] = after
        j = call(s, "POST", f"/crm/v3/objects/{obj}/search", json=body)
        rows += j.get("results", [])
        after = (j.get("paging") or {}).get("next", {}).get("after")
        if not after:
            return rows
        if len(rows) >= 9800:
            stop(f"More than 9,800 {obj} match; HubSpot search can't page further. Split the date range.")


def associations(s, frm, to, ids):
    out = collections.defaultdict(set)
    ids = list(ids)
    for i in range(0, len(ids), 100):
        j = call(s, "POST", f"/crm/v4/associations/{frm}/{to}/batch/read", partial_ok=True, json={"inputs": [{"id": str(x)} for x in ids[i:i + 100]]})
        for r in j.get("results", []):
            for t in r.get("to", []):
                out[str(r["from"]["id"])].add(str(t["toObjectId"]))
    return out


def pacific_day(stamp):
    return dt.datetime.fromisoformat(stamp.replace("Z", "+00:00")).astimezone(PACIFIC).date().isoformat()


# Demo requests by product (agreed 18 Nov 2026): the demo form ("Handraiser | Demo Request") asks for a primary use case,
# kept on the contact as primary_use_case. A contact counts on the day of their latest form fill when that form is the demo
# form, so someone who fills in another form later drops out. The field started at the end of June 2026; before that it's empty.
DEMO_FORM = "handraiser | demo request"


def demo_use_cases(s):
    since = int(dt.datetime.fromisoformat(START_DATE).replace(tzinfo=dt.timezone.utc).timestamp() * 1000)
    rows = search(s, "contacts", [{"propertyName": "recent_conversion_date", "operator": "GTE", "value": str(since)}],
                  ["recent_conversion_date", "recent_conversion_event_name", "primary_use_case"])
    days = collections.Counter()
    for r in rows:
        p = r.get("properties") or {}
        if DEMO_FORM in (p.get("recent_conversion_event_name") or "").lower() and p.get("recent_conversion_date"):
            days[(pacific_day(p["recent_conversion_date"]), p.get("primary_use_case") or "Not filled in")] += 1
    return [{"date": d, "use_case": u, "count": n} for (d, u), n in sorted(days.items())]


# Who visits (agreed 18 Nov 2026): companies and people Warmly matched to a visit on opsera.ai in the last 90 days, counted by
# industry group, company size and seniority. Counts only: no company, person or job title is kept. HubSpot's industry names
# come from several enrichment tools, so each is put in a broad group by its words, checked in this order.
WARMLY_DAYS = 90
INDUSTRY_GROUPS = [
    ("Software and IT", r"software|computer|internet|information technology|\bit\b|it services|technology|network|data|digital"),
    ("Financial services and insurance", r"bank|financ|capital market|investment|insurance|credit card|lending|accounting|venture|fund"),
    ("Healthcare and life sciences", r"hospital|health|medical|pharma|biotech|veterinar|mental"),
    ("Energy, utilities and transport", r"oil|energy|utilit|renewable|electricity|environment|logistic|transport|airline|airport|maritime|truck|railroad|supply chain"),
    ("Manufacturing and industrial", r"manufactur|machinery|industrial|chemical|electric|electronic|automotive|motor vehicle|aerospace|aviation & aerospace|defense|"
                                     r"space|building material|construction|mining|metal|packaging|semiconductor|textile|engineering|plastics|paper"),
    ("Retail and consumer", r"retail|consumer|apparel|fashion|cosmetic|food|beverage|supermarket|grocer|wholesale|sporting|luxury|tobacco|"
                            r"department store|hospitality|leisure|travel|restaurant|wine|furniture|recreation"),
    ("Media and telecom", r"media|broadcast|telecom|wireless|publishing|newspaper|entertainment|game|advertising|marketing|photograph|design|sport|"
                          r"motion picture|animation|printing"),
    ("Government and education", r"government|federal|education|e-learning|civic|law enforcement|public|librar|judiciary|non-profit"),
    ("Business services and consulting", r"consult|business|facilit|staffing|human resource|outsourc|legal|law|training|research|translation|security|events|"
                                         r"real estate|holding"),
]
SIZE_GROUPS = [("1 to 250 people", ("1 - 10", "11 - 50", "51 - 250")), ("251 to 1,000", ("251 - 1k",)), ("1,000 to 5,000", ("1k - 5k", "1k-5k")),
               ("5,000 to 10,000", ("5k - 10k",)), ("10,000 or more", ("10k - 50k", "50k - 100k"))]   # any "100k - ..." is 10,000 or more
SENIORITY_GROUPS = [("Executive, owner or partner", ("executive", "owner", "partner")), ("VP", ("vp",)), ("Director", ("director",)),
                    ("Manager", ("manager",)), ("Senior", ("senior",)), ("Employee", ("employee",))]


def industry_group(v):
    v = (v or "").strip()
    if not v:
        return "Not known"
    v = re.sub(r"\s*\(.*\)$|_SF$", "", v.split("_SF (")[0])
    return next((g for g, rule in INDUSTRY_GROUPS if re.search(rule, v, re.I)), "Other industries")


def size_group(v):
    v = (v or "").strip()
    if not v:
        return "Not known"
    if v.startswith("100k"):
        return "10,000 or more"
    return next((g for g, values in SIZE_GROUPS if v in values), "Not known")


def seniority_group(v):
    v = (v or "").strip().lower()
    return next((g for g, values in SENIORITY_GROUPS if v in values), "Not known")


def warmly_profile_or_last(s):
    """Who visits needs HubSpot company access. If HubSpot refuses it (403 since 24 Nov 2026: the key can't read companies),
    keep last week's Who visits numbers so the rest of HubSpot still updates (agreed 24 Nov 2026)."""
    try:
        return warmly_profile(s)
    except SystemExit:
        old = OUT.read_text() if OUT.exists() else ""
        last = json.loads(old).get("warmly_profile") if old else None
        print("Who visits failed: HubSpot refused the company request. Keeping last week's Who visits numbers; the rest of HubSpot updates.")
        return last


def warmly_profile(s):
    since_day = (dt.datetime.now(PACIFIC).date() - dt.timedelta(days=WARMLY_DAYS))
    since = str(int(dt.datetime.combine(since_day, dt.time(), PACIFIC).timestamp() * 1000))
    flt = [{"propertyName": "warmlylastseenat", "operator": "GTE", "value": since}]
    companies = search(s, "companies", flt, ["industry", "hs_employee_range"])
    people = search(s, "contacts", flt, ["hs_seniority"])
    count = lambda rows, f, prop: collections.Counter(f((r.get("properties") or {}).get(prop)) for r in rows).most_common()
    return {"days": WARMLY_DAYS, "from": since_day.isoformat(), "to": dt.datetime.now(PACIFIC).date().isoformat(), "companies": len(companies), "people": len(people),
            "industry": count(companies, industry_group, "industry"), "size": count(companies, size_group, "hs_employee_range"),
            "seniority": count(people, seniority_group, "hs_seniority")}


def linkedin_fields(p):
    hits = []
    if (p.get("hs_analytics_source") == "SOCIAL_MEDIA" and (p.get("hs_analytics_source_data_1") or "").lower() == "linkedin"):
        hits.append("Original Source: LinkedIn")
    for f in ("utm_source", "utm_source_fc", "utm_source_rc"):
        v = (p.get(f) or "").strip()
        if v.lower() in LINKEDIN_UTM:
            hits.append(f"UTM source: {v}")
    if (p.get("luma_referrer") or "").lower() == "linkedin":
        hits.append("Luma: LinkedIn")
    return sorted(set(hits))


def channel(p):
    if linkedin_fields(p):
        return "linkedin"
    src = p.get("hs_analytics_source") or ""
    detail = f"{p.get('hs_analytics_source_data_1') or ''} {p.get('hs_analytics_first_referrer') or ''}".lower()
    if "youtube" in detail or "youtu.be" in detail:
        return "youtube"
    return {"ORGANIC_SEARCH": "search", "EMAIL_MARKETING": "email", "PAID_SEARCH": "paid", "PAID_SOCIAL": "paid",
            "AI_REFERRALS": "ai", "DIRECT_TRAFFIC": "direct",
            "OTHER_CAMPAIGNS": "events" if any(w in detail for w in EVENT_WORDS) else "other"}.get(src, "other")


def ai_tool(p):
    text = f"{p.get('hs_analytics_source_data_1') or ''} {p.get('hs_analytics_first_referrer') or ''}"
    for key, pattern in AI_TOOLS:
        if re.search(pattern, text, re.I):
            return key
    return "other" if p.get("hs_analytics_source") == "AI_REFERRALS" else None


def add_months(d, n):
    m = d.month - 1 + n
    y, m = d.year + m // 12, m % 12 + 1
    last = (dt.date(y + (m == 12), m % 12 + 1, 1) - dt.timedelta(days=1)).day
    return dt.date(y, m, min(d.day, last))


# All pipeline (agreed 28 Oct 2026): every open and won deal created since 1 Apr, with its product (from words in the
# deal name), HubSpot's Lead Source, and the 3 Salesforce campaign fields once they're synced to HubSpot deals.
# The Salesforce fields are found by their label on every run, so they fill in without a code change:
# - Marketing sourced: the Primary Campaign Source is a marketing campaign.
# - Marketing influenced: not sourced, but Attrib First or Attrib Last Campaign is a marketing campaign.
# - Sales only: none of the 3 is a marketing campaign.
# SDR and AE outreach count as sales, not marketing campaigns. Deal names, companies and people are never kept.
SALESFORCE_FIELDS = {"primary": re.compile(r"primary\s*campaign\s*source", re.I),
                     "first": re.compile(r"attrib\w*\s*first\s*campaign", re.I),
                     "last": re.compile(r"attrib\w*\s*last\s*campaign", re.I)}
# Marketing pipeline (agreed 28 Oct 2026): only marketing deals are kept, so the public file never holds the whole
# pipeline. A deal is kept when its Lead Source is a marketing one, or, once the Salesforce fields arrive, when it
# counts as marketing sourced or influenced. Existing Customer, AE and SDR outreach, partners, vendors, bought lists,
# Direct and blank Lead Sources aren't marketing.
MARKETING_LEAD_SOURCES = re.compile(r"event|webinar|contact us|demo request|website|marketing|paid|organic|social|content|seo", re.I)
SALES_MOTIONS = re.compile(r"sdr|\bae\b|lantern", re.I)   # SDR-Meeting-Set, DG-SDR Outreach (Cold), AE Prospecting, AE Internal Referral, DG-2025-Lantern_Records


def all_pipeline(s):
    props = call(s, "GET", "/crm/v3/properties/deals")["results"]
    fields = {k: next((p["name"] for p in props if rx.search(p.get("label") or "")), None) for k, rx in SALESFORCE_FIELDS.items()}
    lead = next((p for p in props if p["name"] == "lead_source"), None)
    lead_labels = {o["value"]: o["label"] for o in (lead or {}).get("options", [])}
    deals = search(s, "deals", [{"propertyName": "createdate", "operator": "GTE", "value": SINCE}],
                   ["createdate", "amount", "dealstage", "pipeline", "dealname", "lead_source"] + [f for f in fields.values() if f])
    stages = {st["id"]: (pl["label"], st["label"], st["metadata"].get("isClosed") == "true", float(st["metadata"].get("probability") or 0))
              for pl in call(s, "GET", "/crm/v3/pipelines/deals")["results"] for st in pl["stages"]}

    def public(v):
        v = (v or "").strip()
        if not v:
            return ""
        if EMAIL_ADDRESS.search(v):
            return "Name hidden"
        return "Target-account campaign" if TARGET_ACCOUNTS.search(v) else "Sales outreach" if LEFT_OUT_CAMPAIGN.search(v) else v

    marketing = lambda v: bool(v) and not SALES_MOTIONS.search(v)
    have_fields = any(fields.values())
    rows = []
    for d in deals:
        p = d["properties"]
        pipeline, stage, closed, prob = stages.get(p.get("dealstage"), ("Unknown", "Unknown", False, 0))
        camp = {k: public(p.get(f)) if f else None for k, f in fields.items()}
        bucket = None
        if have_fields:
            bucket = ("Marketing sourced" if marketing(camp["primary"]) else
                      "Marketing influenced" if marketing(camp["first"]) or marketing(camp["last"]) else "Sales only")
        lead_source = public(lead_labels.get(p.get("lead_source"), p.get("lead_source"))) or "Not set"
        if not (MARKETING_LEAD_SOURCES.search(lead_source) and not SALES_MOTIONS.search(lead_source)) and bucket not in ("Marketing sourced", "Marketing influenced"):
            continue
        rows.append({"date": pacific_day(p["createdate"]), "status": "Won" if closed and prob >= 1 else "Lost" if closed and prob == 0 else "Open", "stage": stage, "pipeline": pipeline,
                     "amount": round(float(p.get("amount") or 0)), "product": products_in(p.get("dealname")),
                     "lead_source": lead_source,
                     "primary_campaign": camp["primary"], "first_campaign": camp["first"], "last_campaign": camp["last"], "bucket": bucket})
    return {"salesforce_fields": {k: bool(f) for k, f in fields.items()}, "rows": sorted(rows, key=lambda r: r["date"])}


def summarise_deals(deal_rows, end):
    """The page is public, so marketing deals are kept only as totals per week, per month and per 3 months
    (agreed 22 Oct 2026). Every deal created counts, open, won or lost, so a past period doesn't drop when deals are
    lost later (agreed 9 Nov 2026); the three are kept apart."""
    kept = [d for d in deal_rows if d["counts"] == "marketing"]
    status = lambda d: "won" if d["won"] else "lost" if d["lost"] else "open"
    end_d, start_d = dt.date.fromisoformat(end), dt.date.fromisoformat(START_DATE)
    weeks, months, quarters = [], [], []
    w = start_d - dt.timedelta(days=start_d.weekday())
    while w <= end_d:
        weeks.append((w, min(w + dt.timedelta(6), end_d))); w += dt.timedelta(7)
    m = start_d.replace(day=1)
    while m <= end_d:
        nxt = add_months(m, 1)
        months.append((m, min(nxt - dt.timedelta(1), end_d))); m = nxt
    # the last 3 months, and the same number of days before them (Purav, 21 Dec 2026: equal days, not 3 calendar months)
    q_start = add_months(end_d, -3) + dt.timedelta(1)
    n = (end_d - q_start).days
    for a, b in ((q_start, end_d), (q_start - dt.timedelta(n + 1), q_start - dt.timedelta(1))):
        if a >= start_d:
            quarters.append((a, b))

    def totals(periods):
        out = []
        for a, b in periods:
            groups = collections.defaultdict(lambda: {"open_count": 0, "open_amount": 0.0, "won_count": 0, "won_amount": 0.0, "lost_count": 0, "lost_amount": 0.0})
            for d in kept:
                if a.isoformat() <= d["date"] <= b.isoformat():
                    g = groups[(d["channel"], d.get("demo", False), d.get("tool"))]
                    k = status(d)
                    g[f"{k}_count"] += 1
                    g[f"{k}_amount"] += d["amount"]
            out += [{"start": a.isoformat(), "end": b.isoformat(), "channel": ch, "demo": dm, "tool": tl, **v} for (ch, dm, tl), v in groups.items()]
        return out

    lost = [d for d in deal_rows if d["counts"] == "marketing" and d["lost"]]
    existing = [d for d in deal_rows if d["counts"] == "existing"]
    return {
        "deals_weekly": totals(weeks), "deals_monthly": totals(months), "deals_quarters": totals(quarters),
        "deals_total": {f"{st}_{k}": sum(d["amount"] if k == "amount" else 1 for d in kept if status(d) == st)
                        for st in ("open", "won", "lost") for k in ("count", "amount")},
        "deals_lost": {"count": len(lost), "amount": round(sum(d["amount"] for d in lost), 2)},
        "deals_by_stage": collections.Counter(d["stage"] for d in kept if status(d) == "open").most_common(),
        "existing_deals": {"count": len(existing), "amount": round(sum(d["amount"] for d in existing), 2)},
    }


def main():
    s = session()
    end = (dt.datetime.now(PACIFIC).date() - dt.timedelta(days=1)).isoformat()

    # Marketing contacts: created by a website form since 1 Sep
    forms = search(s, "contacts", [{"propertyName": "createdate", "operator": "GTE", "value": SINCE},
                                   {"propertyName": "hs_object_source", "operator": "EQ", "value": "FORM"}], CONTACT_PROPS)
    contacts, job_applicants = {}, 0
    for c in forms:
        p = c["properties"]
        if "job application" in (p.get("first_conversion_event_name") or "").lower():
            job_applicants += 1   # people applying for jobs aren't marketing contacts, same as the Leads tab
            continue
        contacts[c["id"]] = {"line": "form", "date": pacific_day(p["createdate"]), "channel": channel(p), "linkedin_fields": linkedin_fields(p),
                             "demo": "demo" in (p.get("first_conversion_event_name") or "").lower(), "first_form": p.get("first_conversion_event_name") or "(none)",
                             "tool": ai_tool(p), "came_from": first_came_from(p), "first_page": first_page(p.get("hs_analytics_first_url")),
                             "first_form_short": (p.get("first_conversion_event_name") or "Not recorded").split(" — ")[0].split(" - Opsera")[0].strip(),
                             "campaign": p.get("utm_campaign_fc") or "", "campaign_id": p.get("hs_analytics_first_touch_converting_campaign") or ""}

    # Event lists, each its own line. Luma-imported guests also count as marketing contacts (line "luma").
    found = {l["name"]: l for l in call(s, "POST", "/crm/v3/lists/search", json={"query": "", "count": 500}).get("lists", [])}
    for _, _, name, _ in EVENT_LISTS:
        if name not in found:
            hit = call(s, "POST", "/crm/v3/lists/search", json={"query": name[:40], "count": 50}).get("lists", [])
            found.update({l["name"]: l for l in hit})
    events = []
    for key, label, name, note in EVENT_LISTS:
        lst = found.get(name)
        if not lst:
            stop(f"Can't find the HubSpot list \"{name}\". Check whether it was renamed.")
        members, after = [], None
        while True:
            j = call(s, "GET", f"/crm/v3/lists/{lst['listId']}/memberships/join-order", params={"limit": 250, **({"after": after} if after else {})})
            members += j.get("results", [])
            after = (j.get("paging") or {}).get("next", {}).get("after")
            if not after:
                break
        joined = collections.Counter(pacific_day(m["membershipTimestamp"]) for m in members if m.get("membershipTimestamp"))
        events.append({"key": key, "label": label, "list": name, "note": note, "members": len(members),
                       "joined_daily": [{"date": d, "count": n} for d, n in sorted(joined.items())]})
        if key == "flutter_guests":
            ids = [str(m["recordId"]) for m in members]
            for i in range(0, len(ids), 100):
                j = call(s, "POST", "/crm/v3/objects/contacts/batch/read", json={"inputs": [{"id": x} for x in ids[i:i + 100]], "properties": CONTACT_PROPS})
                for c in j.get("results", []):
                    if c["id"] not in contacts:
                        p = c["properties"]
                        joined_on = next((pacific_day(m["membershipTimestamp"]) for m in members if str(m["recordId"]) == c["id"] and m.get("membershipTimestamp")),
                                         pacific_day(p["createdate"]))
                        contacts[c["id"]] = {"line": "luma", "date": joined_on, "channel": "linkedin" if linkedin_fields(p) else "events",
                                             "linkedin_fields": linkedin_fields(p), "demo": False, "first_form": "(Luma import)",
                                             "came_from": first_came_from(p), "first_page": first_page(p.get("hs_analytics_first_url")),
                                             "first_form_short": "Luma event sign-up"}

    # Deals linked to a marketing contact. Only deals created on or after the day the person became a
    # marketing contact count as pipeline; older deals mark the person as an existing customer (agreed 22 Oct 2026).
    c_deals = associations(s, "contacts", "deals", contacts.keys())
    deal_ids = {d for ds in c_deals.values() for d in ds}
    deal_rows, existing = [], set()
    if deal_ids:
        ids = list(deal_ids)
        stages = {st["id"]: (pl["label"], st["label"], st["metadata"].get("isClosed") == "true", float(st["metadata"].get("probability") or 0))
                  for pl in call(s, "GET", "/crm/v3/pipelines/deals")["results"] for st in pl["stages"]}
        for i in range(0, len(ids), 100):
            j = call(s, "POST", "/crm/v3/objects/deals/batch/read", json={"inputs": [{"id": x} for x in ids[i:i + 100]],
                                                                          "properties": ["createdate", "amount", "dealstage", "pipeline", "dealname"]})
            for d in j.get("results", []):
                p = d["properties"]
                owner_ids = [c for c, ds in c_deals.items() if d["id"] in ds]
                first_id = min(owner_ids, key=lambda c: contacts[c]["date"])
                first = contacts[first_id]
                created = pacific_day(p["createdate"])
                if created < first["date"]:
                    existing.update(owner_ids)
                pipeline, stage, closed, prob = stages.get(p.get("dealstage"), ("Unknown", "Unknown", False, 0))
                deal_rows.append({"date": created, "channel": first["channel"], "line": first["line"], "demo": first["demo"], "tool": first.get("tool"),
                                  "counts": "marketing" if created >= first["date"] else "existing",
                                  "amount": float(p.get("amount") or 0), "pipeline": pipeline, "stage": stage,
                                  "won": closed and prob >= 1, "lost": closed and prob == 0,
                                  "came_from": first["came_from"], "first_page": first["first_page"], "first_form": first["first_form_short"],
                                  "product": products_in(p.get("dealname")),   # the deal name itself is never kept
                                  "campaign": first.get("campaign", ""), "campaign_id": first.get("campaign_id", "")})

    # Meetings linked to a marketing contact, dated by when they take place. Each meeting is put in one line:
    # after sign-up (counted), upcoming, existing customer, or before sign-up. Only the first counts as a meeting held (shown as "Meetings held" from 2 Dec 2026).
    meetings = search(s, "meetings", [{"propertyName": "hs_meeting_start_time", "operator": "GTE", "value": SINCE}], ["hs_meeting_start_time"])
    m_contacts = associations(s, "meetings", "contacts", [m["id"] for m in meetings])
    meeting_rows = []
    for m in meetings:
        linked = [c for c in m_contacts.get(m["id"], []) if c in contacts]
        if not linked:
            continue
        first_id = min(linked, key=lambda c: contacts[c]["date"])
        first = contacts[first_id]
        day = pacific_day(m["properties"]["hs_meeting_start_time"])
        if any(c in existing for c in linked):
            kind = "existing_customer"
        elif day < first["date"]:
            kind = "before_signup"
        elif day > end:
            kind = "upcoming"
        else:
            kind = "booked"
        meeting_rows.append({"date": day, "channel": first["channel"], "line": first["line"], "kind": kind, "demo": first["demo"]})

    # Events tab: people on each event's lists, and calendar meetings with them after the event's last day
    def members_of(name):
        lst = found.get(name)
        if not lst:
            hit = call(s, "POST", "/crm/v3/lists/search", json={"query": name[:40], "count": 50}).get("lists", [])
            found.update({l["name"]: l for l in hit})
            lst = found.get(name)
        if not lst:
            stop(f"Can't find the HubSpot list \"{name}\". Check whether it was renamed.")
        ids, after = set(), None
        while True:
            j = call(s, "GET", f"/crm/v3/lists/{lst['listId']}/memberships/join-order", params={"limit": 250, **({"after": after} if after else {})})
            ids |= {str(m["recordId"]) for m in j.get("results", [])}
            after = (j.get("paging") or {}).get("next", {}).get("after")
            if not after:
                return ids
    meeting_day = {m["id"]: pacific_day(m["properties"]["hs_meeting_start_time"]) for m in meetings}
    event_rows = []
    hs_sf_names = sf_campaign_names(s)
    for key, name, kind, first_day, last_day, signup_lists, attended_lists, pages, note in EVENT_ROWS:
        signed = set().union(*[members_of(n) for n in signup_lists]) if signup_lists else None
        attended = set().union(*[members_of(n) for n in attended_lists]) if attended_lists else None
        people = (signed or set()) | (attended or set())
        row = {"key": key, "name": name, "kind": kind, "first_day": first_day, "last_day": last_day, "pages": pages, "note": note,
               "signed_up": None if signed is None else len(signed), "attended": None if attended is None else len(attended),
               "meetings_after": None, "people_with_meeting": None, "meetings_upcoming": None}
        if people and last_day:
            after_ids = [m for m, cs in m_contacts.items() if meeting_day.get(m, "") > last_day and people & set(cs)]
            done = [m for m in after_ids if meeting_day[m] <= end]
            row["meetings_after"] = len(done)
            row["meetings_upcoming"] = len(after_ids) - len(done)
            row["people_with_meeting"] = len({c for m in done for c in m_contacts[m] if c in people})
        # Meetings from the event's Salesforce campaign: its members (from the contact field) with a meeting after the event
        sf_name, sf_id = EVENT_SF_CAMPAIGNS.get(key, (None, None))
        if sf_id:
            sf_name = hs_sf_names.get(sf_id[:15]) or sf_name
            members = {c["id"] for c in search(s, "contacts", [{"propertyName": "salesforcecampaignids", "operator": "CONTAINS_TOKEN", "value": sf_id}],
                                                ["salesforcecampaignids"])}
            row.update({"sf_campaign": sf_name, "sf_members": len(members), "sf_meetings": None, "sf_people_with_meeting": None})
            if last_day:
                after = [m for m, cs in m_contacts.items() if last_day < meeting_day.get(m, "") <= end and members & set(cs)]
                row["sf_meetings"] = len(after)
                row["sf_people_with_meeting"] = len({c for m in after for c in m_contacts[m] if c in members})
        event_rows.append(row)

    # HubSpot campaigns named after the events, and how many contacts each is tagged with
    campaigns, all_campaigns, after = [], [], None
    while True:
        r = s.get(f"{API}/marketing/v3/campaigns", params={"limit": 100, "properties": "hs_name,hs_start_date,hs_end_date", **({"after": after} if after else {})}, timeout=60)
        if r.status_code != 200:
            break
        all_campaigns += r.json().get("results", [])
        after = (r.json().get("paging") or {}).get("next", {}).get("after")
        if not after:
            break
    if r.status_code == 200:
        guests = {c for c, v in contacts.items() if v["line"] == "luma"}
        for c in all_campaigns:
            name = (c.get("properties") or {}).get("hs_name") or ""
            if not any(w in name.lower() for w in ("flutter", "tokenomics", "gartner", "luma")):
                continue
            row = {"name": name, "start": (c.get("properties") or {}).get("hs_start_date")}
            for kind in ("contactFirstTouch", "influencedContacts"):
                ids, after = set(), None
                while True:
                    rr = s.get(f"{API}/marketing/v3/campaigns/{c['id']}/reports/contacts/{kind}", params={"limit": 100, **({"after": after} if after else {})}, timeout=60)
                    if rr.status_code != 200:
                        ids = None
                        break
                    jj = rr.json()
                    ids |= {str(x.get("id")) for x in jj.get("results", [])}
                    after = (jj.get("paging") or {}).get("next", {}).get("after")
                    if not after:
                        break
                row[kind] = None if ids is None else len(ids)
                row[f"{kind}_also_flutter_guests"] = None if ids is None else len(ids & guests)
            campaigns.append(row)
    else:
        campaigns = f"{r.status_code}: {r.text[:200]}"

    # Campaigns tab: each email's HubSpot campaign, and the campaign each marketing deal's person first came in on
    # (their first link tag in HubSpot, else HubSpot's first-touch campaign). Target-account campaigns are left out.
    campaign_names = {c["id"]: (c.get("properties") or {}).get("hs_name") or "" for c in all_campaigns}
    public = lambda n: n if n and not TARGET_ACCOUNTS.search(n) and not LEFT_OUT_CAMPAIGN.search(n) else ""
    emails = marketing_emails(s, START_DATE)
    for e in emails["rows"]:
        e["campaign"] = public(campaign_names.get(e["campaign_id"], ""))
    pipeline = all_pipeline(s)
    campaign_deals = [{"date": d["date"], "campaign": public(d["campaign"] or campaign_names.get(d["campaign_id"], "")),
                       "status": "Won" if d["won"] else "Lost" if d["lost"] else "Open", "amount": round(d["amount"])}
                      for d in sorted(deal_rows, key=lambda d: d["date"]) if d["counts"] == "marketing"]

    daily = collections.Counter((c["date"], c["line"], c["channel"], c["demo"]) for c in contacts.values())
    out = {
        "source": "HubSpot", "start_date": START_DATE, "end_date": end,
        "pulled_at": dt.datetime.now(dt.timezone(dt.timedelta(hours=5, minutes=30))).isoformat(timespec="minutes"),
        "contacts_daily": [{"date": d, "line": l, "channel": ch, "demo": dm, "count": n} for (d, l, ch, dm), n in sorted(daily.items())],
        "ai_contacts_daily": [{"date": d, "tool": tl, "demo": dm, "count": n} for (d, tl, dm), n in sorted(collections.Counter(
            (c["date"], c["tool"], c["demo"]) for c in contacts.values() if c.get("tool")).items())],
        "first_forms": collections.Counter(c["first_form"] for c in contacts.values() if c["line"] == "form").most_common(30),
        "existing_customers": len(existing),
        "job_applicants_left_out": job_applicants,
        "linkedin_fields": collections.Counter(f for c in contacts.values() for f in c["linkedin_fields"]).most_common(),
        "linkedin_contacts": sum(1 for c in contacts.values() if c["channel"] == "linkedin"),
        "meetings_daily": [{"date": d, "line": l, "channel": ch, "kind": k, "demo": dm, "count": n}
                           for (d, l, ch, k, dm), n in sorted(collections.Counter((m["date"], m["line"], m["channel"], m["kind"], m["demo"]) for m in meeting_rows).items())],
        "meetings_all_calendar": len(meetings),
        **summarise_deals(deal_rows, end),
        "deal_lines": [{"month": d["date"][:7], "amount": round(d["amount"]), "status": "Won" if d["won"] else "Lost" if d["lost"] else "Open", "stage": d["stage"],
                        "came_from": d["came_from"], "first_page": d["first_page"], "first_form": d["first_form"], "product": d["product"]}
                       for d in sorted(deal_rows, key=lambda d: d["date"]) if d["counts"] == "marketing"],
        "events": events,
        "event_rows": event_rows,
        "campaigns": campaigns,
        "campaigns_checked": len(all_campaigns),
        "demo_use_case_daily": demo_use_cases(s),
        "warmly_profile": warmly_profile_or_last(s),
        "emails": public_emails(emails),
        "campaign_deals": campaign_deals,
        "all_pipeline": pipeline,
        "lists": public_lists(all_lists(s), START_DATE),
    }
    OUT.write_text(json.dumps(out, indent=1))
    by = lambda rows, key: dict(collections.Counter(r[key] for r in rows))
    print(f"HubSpot {START_DATE} to {end}: form contacts {sum(1 for c in contacts.values() if c['line'] == 'form')}, "
          f"Luma-import contacts {sum(1 for c in contacts.values() if c['line'] == 'luma')}, existing customers among them {len(existing)}")
    print("  contacts by channel:", by(contacts.values(), "channel"))
    print("  LinkedIn fields matched:", out["linkedin_fields"])
    print(f"  meetings linked to marketing contacts: {len(meeting_rows)} of {len(meetings)}; by kind {by(meeting_rows, 'kind')}")
    for key in ("emails", "lists"):
        print(f"  {key}: {len(out[key]['rows'])}" + (f" (problem: {out[key]['error']})" if out[key]["error"] else ""))
    print("  deal lines:", [(d["month"], d["came_from"], d["product"]) for d in out["deal_lines"]])
    t = out["deals_total"]
    print(f"  deals: open {t['open_count']} (${t['open_amount']:,.0f}), won {t['won_count']} (${t['won_amount']:,.0f}), "
          f"lost {t['lost_count']} (${t['lost_amount']:,.0f}), existing {out['existing_deals']['count']}")
    print("  events:", [(e["label"], e["members"]) for e in events])
    print("  event rows:", [(e["key"], e["signed_up"], e["attended"], e["meetings_after"], e["meetings_upcoming"], e["people_with_meeting"]) for e in event_rows])
    print("  event Salesforce campaigns (members, meetings after, people with a meeting):",
          [(e["key"], e.get("sf_members"), e.get("sf_meetings"), e.get("sf_people_with_meeting")) for e in event_rows])
    print("  marketing pipeline:", len(pipeline["rows"]), "open and won marketing deals; Salesforce fields found:", pipeline["salesforce_fields"],
          "| lead sources:", dict(collections.Counter(r["lead_source"] for r in pipeline["rows"])))
    print("  campaign deals:", [(d["date"], d["campaign"], d["status"]) for d in campaign_deals])
    print("  emails with a campaign:", sum(1 for e in emails["rows"] if e.get("campaign")), "of", len(emails["rows"]))
    print("  campaigns:", campaigns)
    print("  first forms of form contacts:", out["first_forms"][:12])
    print(f"  demo-form contacts: {sum(1 for c in contacts.values() if c['demo'])}")
    print("  AI-tool contacts:", dict(collections.Counter(c["tool"] for c in contacts.values() if c.get("tool"))))


if __name__ == "__main__":
    main()
