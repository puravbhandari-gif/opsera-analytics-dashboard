"""What visitors do (Purav, 22 Dec 2026): counts from Google Analytics and Search Console for the "What visitors do"
tab, written to data/visitors.json. Counts only: no person or company, so the file is safe to publish.

- Asset downloads: HubSpot form sends (hs_form_submission) on gated asset pages, by day and page.
- Clicks: every link and button click (click_all_links: its text and destination) by day and page, with page views so
  each can be read as clicks per 100 views.
- Steps to a demo: Google's funnel report (homepage, then a product page, then /demo, then a demo form send), people
  at each step, for each period the dashboard shows (week, month, quarter so far, last 3 months; this one and the one
  before), so the tab never adds funnel counts up across weeks.
- High-intent pages: /demo, /pricing, comparison and alternatives pages, Salesforce pages: views by day, and per
  period how many of those visitors sent any form after (funnel report).
- Demo form: /demo views, demo form sends (hs_demo_request, the Tag Manager demo conversion) and "Book a demo" clicks
  (demo_click), by day.
- Customers: visits that clicked "Sign in" (to forge.opsera.ai, the product) by day, shown apart from prospects.
- Buying-stage searches: Search Console clicks and times shown by day for searches with pricing, cost, alternative(s),
  vs, compare, or a competitor's name.
Run: GOOGLE_APPLICATION_CREDENTIALS=... python scripts/fetch_visitors.py (every update, after fetch_data.py)
"""
import datetime as dt
import json
import re
import sys
from pathlib import Path
from urllib.parse import quote

sys.path.insert(0, str(Path(__file__).resolve().parent))
import fetch_data as f   # noqa: E402  (the same Google sign-in and page rules)
from fetch_awareness import tool_made   # noqa: E402  (the same rule for searches made by tools)
from privacy import customer_pattern   # noqa: E402  (the private customer list; names never reach the file)
from build_summary import periods_for, last_full_day_pacific   # noqa: E402  (the dashboard's own periods)

OUT = Path(__file__).resolve().parent.parent / "data" / "visitors.json"
START = "2026-10-01"
ASSET_PAGES = r"^/(resources/(report|white-papers|ebooks|guides|whitepapers)/|gartner-symposium/free-modernization)"
PRODUCT_PAGES = r"^/(forge|unified-insights|software-factory|agents|agentic-devops|salesforce-devops|brickforge)(/.*)?$"
INTENT = {"demo": r"^/demo/?$", "pricing": r"^/pricing/?$",
          "comparison": r"(-vs-|/vs-|alternative|compar)", "salesforce": r"salesforce"}
COMPETITORS = ["copado", "gearset", "flosum", "autorabit", "harness", "linearb", "jellyfish", "faros", "blitzy", "augment code", "8090",
               "cloudbees", "gitlab", "swarmia"]
BUYING = r"(pric|cost|alternativ|\bvs\b|versus|compar|" + "|".join(re.escape(c) for c in COMPETITORS) + ")"
MODES = ("day", "week", "month", "cq", "quarter")


def iso(d):
    return f"{d[:4]}-{d[4:6]}-{d[6:]}" if len(d) == 8 else d


NAMES = customer_pattern()


def scrub(text):
    """Customer names in page addresses or link text become "a customer", so the public file holds none."""
    return NAMES.sub("a customer", text) if NAMES and text else text


def tidy_url(u):
    """File links (Contentful PDFs and the like) become "a PDF" or "a file": their names can carry a customer's name."""
    if re.search(r"ctfassets\.net|\.(pdf|docx?|pptx?|zip)$", u, re.I):
        return "a PDF" if u.lower().endswith(".pdf") or "ctfassets" in u else "a file"
    return u


def report(s, end, dims, metrics, flt=None, event=None):
    rows = f.ga_report(s, end, dims, metrics, event_names=[event] if event else None, start=START, flt=flt)
    return rows


def funnel(s, steps, a, b):
    """People at each step of a closed funnel between dates a and b (Google's funnel report, a beta API). Visits from email
    links are left out (Purav, 22 Dec 2026): most are link checkers, and this report can't tell the few real readers apart."""
    body = {"dateRanges": [{"startDate": a, "endDate": b}], "funnel": {"isOpenFunnel": False, "steps": steps},
            "dimensionFilter": {"notExpression": {"filter": {"fieldName": "sessionSource", "inListFilter": {"values": f.NEWSLETTER_SOURCES}}}}}
    r = f.call(s, "POST", f"https://analyticsdata.googleapis.com/v1alpha/properties/{f.GA_PROPERTY_ID}:runFunnelReport", body)
    rows = (r.get("funnelTable") or {}).get("rows", [])
    got = [int(float(x["metricValues"][0]["value"])) for x in rows]
    return got + [0] * (len(steps) - len(got))   # Google leaves out the steps nobody reached


def page_step(name, regex):
    return {"name": name, "filterExpression": {"funnelFieldFilter": {"fieldName": "unifiedPagePathScreen",
                                                                     "stringFilter": {"matchType": "FULL_REGEXP", "value": regex}}}}


def event_step(name, event):
    return {"name": name, "filterExpression": {"funnelEventFilter": {"eventName": event}}}


def main():
    s = f.session()
    end = (dt.datetime.now(dt.timezone(dt.timedelta(hours=-8))) - dt.timedelta(days=1)).date().isoformat()   # the last whole Pacific day
    host = {"filter": {"fieldName": "hostName", "inListFilter": {"values": f.SITE_HOSTS}}}
    out = {"source": "Google Analytics, opsera.ai, and Search Console", "start_date": START, "end_date": end,
           "pulled_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="minutes")}

    # asset downloads: HubSpot form sends on gated asset pages
    assets = {}
    for r in report(s, end, ["date", "customEvent:hs_page_path", "customEvent:hs_form_id"], ["eventCount"], event="hs_form_submission"):
        p = scrub(f.page_key(r["customEvent:hs_page_path"] or ""))
        if re.match(ASSET_PAGES, p):
            k = (iso(r["date"]), p)
            assets[k] = assets.get(k, 0) + r["eventCount"]
    out["assets"] = [[d, p, n] for (d, p), n in sorted(assets.items())]

    # clicks on links and buttons, and page views to read them per 100 views
    clicks = {}
    for r in report(s, end, ["date", "pagePath", "customEvent:click_text", "customEvent:click_url"], ["eventCount"], event="click_all_links"):
        text = (r["customEvent:click_text"] or "").strip()
        if not text or text == "(not set)":
            continue
        url = re.sub(r"[?#].*$", "", r["customEvent:click_url"] or "")
        url = "" if "@" in url or "w_email" in url else tidy_url(url)   # never keep an address that could carry a person
        k = (iso(r["date"]), scrub(f.page_key(r["pagePath"])), scrub(text[:60]), scrub(url[:120]))
        clicks[k] = clicks.get(k, 0) + r["eventCount"]
    out["clicks"] = [[*k, n] for k, n in sorted(clicks.items())]
    pages = {k[1] for k in clicks} | {"/demo", "/pricing"}
    views = {}
    for r in report(s, end, ["date", "pagePath"], ["screenPageViews"], flt=host):
        p = scrub(f.page_key(r["pagePath"]))
        if p in pages or any(re.search(rx, p) for rx in INTENT.values()):
            views[(iso(r["date"]), p)] = views.get((iso(r["date"]), p), 0) + r["screenPageViews"]
    # The email robot rule on page views (Purav, 22 Dec 2026), as on the Website visits tab: views from email-link visits
    # (hs_email, dg_newsletter, hubspot, newsletter) that weren't engaged, plus engaged ones from link-checker towns. Google
    # can't split page views by engaged visit, so an unengaged visit counts as 1 robot view (they open 1 page).
    robots = {}
    news = {"filter": {"fieldName": "sessionSource", "inListFilter": {"values": f.NEWSLETTER_SOURCES}}}
    for r in report(s, end, ["date", "pagePath", "city"], ["screenPageViews", "sessions", "engagedSessions"], flt=news):
        p = scrub(f.page_key(r["pagePath"]))
        if (iso(r["date"]), p) not in views:
            continue
        n = r["screenPageViews"] if r["city"] in f.EMAIL_ROBOT_TOWNS else min(r["screenPageViews"], r["sessions"] - r["engagedSessions"])
        if n > 0:
            robots[(iso(r["date"]), p)] = robots.get((iso(r["date"]), p), 0) + n
    for k, n in robots.items():
        views[k] = max(views[k] - n, 0)
    out["views_rule"] = "Page views without email robots: unengaged email-link visits, and engaged ones from link-checker towns, left out"
    out["robot_views"] = [[d, p, n] for (d, p), n in sorted(robots.items())]
    out["views"] = [[d, p, n] for (d, p), n in sorted(views.items())]

    # Call-to-action buttons only (cta_click from Tag Manager, from 30 Oct 2026): no menu or nav links (Purav, 22 Dec 2026)
    ctas = {}
    for r in report(s, end, ["date", "customEvent:cta_text", "customEvent:cta_page", "customEvent:cta_destination"], ["eventCount"], event="cta_click"):
        text = (r["customEvent:cta_text"] or "").strip()
        if not text or text == "(not set)":
            continue
        dest = re.sub(r"[?#].*$", "", r["customEvent:cta_destination"] or "")
        dest = "" if "@" in dest else tidy_url(dest)
        k = (iso(r["date"]), scrub(f.page_key(r["customEvent:cta_page"] or "")), scrub(text[:60]), scrub(dest[:120]))
        ctas[k] = ctas.get(k, 0) + r["eventCount"]
    out["ctas"] = [[*k, n] for k, n in sorted(ctas.items())]

    # demo form: /demo views, demo form sends and "Book a demo" clicks by day
    demo = {}
    for ev, key in (("hs_demo_request", "sends"), ("demo_click", "clicks")):
        for r in report(s, end, ["date"], ["eventCount"], event=ev):
            demo.setdefault(iso(r["date"]), {"views": 0, "sends": 0, "clicks": 0})[key] += r["eventCount"]
    for (d, p), n in views.items():
        if p == "/demo":
            demo.setdefault(d, {"views": 0, "sends": 0, "clicks": 0})["views"] += n
    out["demo_form"] = [{"date": d, **v} for d, v in sorted(demo.items())]

    # customers: visits with a "Sign in" click to the product (forge.opsera.ai)
    signin = {"andGroup": {"expressions": [host, {"filter": {"fieldName": "customEvent:click_url", "stringFilter": {"matchType": "CONTAINS", "value": "forge.opsera.ai"}}},
                                           {"filter": {"fieldName": "customEvent:click_text", "stringFilter": {"matchType": "EXACT", "value": "Sign in", "caseSensitive": False}}}]}}
    out["customers"] = [{"date": iso(r["date"]), "visits": r["sessions"]}
                        for r in report(s, end, ["date"], ["sessions"], flt=signin, event="click_all_links")]

    # funnels for each period the dashboard shows
    ga = json.loads((Path(__file__).resolve().parent.parent / "data" / "analytics.json").read_text())
    last = last_full_day_pacific(ga["end_date"], ga["pulled_at"])
    ranges = set()
    for mode in MODES:
        if mode == "day":
            prev = (dt.date.fromisoformat(last) - dt.timedelta(days=1)).isoformat()
            ranges |= {(last, last), (prev, prev)}
            continue
        cur, prev, _ = periods_for(mode, START, last)
        ranges |= {x for x in (cur, prev) if x}
    steps = [page_step("Homepage", "^/$"), page_step("Product page", PRODUCT_PAGES), page_step("Demo page", INTENT["demo"]),
             event_step("Demo form sent", "hs_demo_request")]
    out["funnel_steps"] = ["Homepage", "Product page", "/demo", "Demo form sent"]
    out["funnels"] = {}
    out["intent_forms"] = {}
    for a, b in sorted(ranges):
        if a < START:
            continue
        try:
            out["funnels"][f"{a}|{b}"] = funnel(s, steps, a, b)
            out["intent_forms"][f"{a}|{b}"] = {g: funnel(s, [page_step(g, rx if rx.startswith("^") else f".*{rx}.*"), event_step("Form sent", "hs_form_submission")], a, b)
                                               for g, rx in INTENT.items()}
        except SystemExit as e:
            print(f"Funnel {a} to {b} skipped: {str(e)[:150]}")

    # buying-stage searches from Search Console, by day
    body = {"startDate": START, "endDate": end, "dimensions": ["date", "query"], "rowLimit": 25000, "dataState": "final",
            "dimensionFilterGroups": [{"filters": [{"dimension": "query", "operator": "includingRegex", "expression": BUYING}]}]}
    r = f.call(s, "POST", f"https://www.googleapis.com/webmasters/v3/sites/{quote('sc-domain:opsera.ai', safe='')}/searchAnalytics/query", body)
    # daily totals by kind of search, and the top searches each month (the file stays small)
    def kind(q):
        if re.search(r"pric|cost", q):
            return "pricing or cost"
        if re.search(r"alternativ", q):
            return "alternatives"
        if re.search(r"\bvs\b|versus|compar", q):
            return "comparisons"
        return "competitor names"
    # Machine-made searches are left out (Purav, 22 Dec 2026): the Awareness tab's rule (5 or more words, or operators such as
    # quotes and site:), only when the search never brought a click, so a long search a person clicked stays in
    clicked = {x["keys"][1] for x in r.get("rows", []) if x["clicks"]}
    machine = lambda q: tool_made(q) and q not in clicked
    left_out = {}
    days, months = {}, {}
    for x in r.get("rows", []):
        d, q = x["keys"]
        if machine(q):
            left_out[d] = left_out.get(d, 0) + x["impressions"]
            continue
        k = (d, kind(q))
        days.setdefault(k, [0, 0]); days[k][0] += x["clicks"]; days[k][1] += x["impressions"]
        m = months.setdefault(d[:7], {}).setdefault(scrub(q), [0, 0]); m[0] += x["clicks"]; m[1] += x["impressions"]
    out["buying_searches"] = [[d, k, c, i] for (d, k), (c, i) in sorted(days.items())]
    out["buying_searches_top"] = {m: [[q, c, i] for q, (c, i) in sorted(qs.items(), key=lambda kv: (-kv[1][0], -kv[1][1]))[:15]]
                                  for m, qs in sorted(months.items())}
    out["buying_searches_left_out"] = [[d, i] for d, i in sorted(left_out.items())]
    out["buying_search_rule"] = "Searches with pricing, cost, alternative, vs, versus, compare, or " + ", ".join(COMPETITORS)

    OUT.write_text(json.dumps(out, separators=(",", ":")) + "\n")
    print(f"What visitors do: {len(out['assets'])} asset rows, {len(out['clicks'])} click rows, {len(out['funnels'])} periods of steps, "
          f"{len(out['buying_searches'])} buying-stage search rows, {sum(x['visits'] for x in out['customers'])} customer sign-in visits")


if __name__ == "__main__":
    main()
