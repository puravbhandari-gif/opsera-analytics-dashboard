"""Awareness tab, by month from Jan 2026 (Purav, 14 Dec 2026), our own data only, into data/awareness.json:
1. Brand search: Google Search Console (opsera.ai) clicks and times shown for searches with "opsera" in them, plus the
   misspellings that turn up in Search Console for Opsera. Final numbers only.
2. Organic and direct visits by region: Google Analytics (opsera.ai 2026), sessions from Organic Search plus Direct,
   split United States, India and the rest of the world.
The month still running also gets the same days of the month before, so its change compares like with like.
No search text is saved, only totals and a count per spelling. Needs the Google key, like fetch_data.py, and runs
after it (it reads the last days fetch_data.py saved). Run: python scripts/fetch_awareness.py
"""
import datetime as dt
import json
import re
import sys
from pathlib import Path
from urllib.parse import quote

sys.path.insert(0, str(Path(__file__).resolve().parent))
import fetch_data as f   # noqa: E402  (the same Google sign-in)

DATA = Path(__file__).resolve().parent.parent / "data"
OUT = DATA / "awareness.json"
START = "2026-01-01"
# Brand searches: "opsera" anywhere (opsera ai, opsera.ai, opseraai), or one of these words on its own. The words are the
# misspellings Search Console showed for Jan to Dec 2026 whose searches are about Opsera (checked 14 Dec 2026).
# Left out as other companies or other words: opsora and opsara (Opsora Global Services), opsers (opsers.net),
# opserva, opsarc, osera, ossra (Black Duck's OSSRA report).
MISSPELLINGS = ["ospera", "opsra", "opsea", "opser", "opsre", "opsyra"]
BRAND_RE2 = r"opsera|\b(" + "|".join(MISSPELLINGS) + r")\b"
# "ospera" searches that aren't about Opsera: a person called James Ospera, a company called Ospera OÜ, and Spanish
# searches for "ópera" typed without the accent
NOT_BRAND = re.compile(r"james|\bque\b|oü", re.I)
# Searches that aren't people (tool-made searches, below, are left out too) looking for Opsera (Purav, 15 Dec 2026): no clicks all year, and shown 19,436 times in 2026,
# mostly June and July. It looks like an AI tool searching. Left out of every count; its totals are kept in "left_out".
NOT_A_PERSON = {"give me customer stories for opsera.ai"}
# Direct visits from Singapore that weren't engaged count as robots from 1 Oct 2026 (Purav, 15 Dec 2026): Singapore's direct
# visits jumped from October with almost none engaged (Oct 2,671 with 24 engaged, Nov 1,745 with 45, against Sep 581 with 112).
ROBOT_COUNTRY, ROBOTS_FROM = "Singapore", "2026-10-01"
# Tool-made searches (Purav, 15 Dec 2026): searches of 5 or more words, and searches with operators (site:, quotes, -word,
# after:). They read like AI tools and rank trackers, not people: 8 clicks in all of 2026. Left out of every brand count.
TOOL_MADE = re.compile(r'site:|"|after:|\s-\w')


def tool_made(q):
    return len(q.split()) >= 5 or bool(TOOL_MADE.search(q))


def gsc(s, site, a, b, dims, filters):
    """Search Console rows for a date range, every page of them."""
    url = f"https://searchconsole.googleapis.com/webmasters/v3/sites/{quote(site, safe='')}/searchAnalytics/query"
    rows, start_row = [], 0
    while True:
        body = {"startDate": a.isoformat(), "endDate": b.isoformat(), "dimensions": dims, "rowLimit": 25000, "startRow": start_row}
        if filters:
            body["dimensionFilterGroups"] = [{"filters": filters}]
        batch = f.call(s, "POST", url, body).get("rows", [])
        rows += batch
        if len(batch) < 25000 or not dims:
            return rows
        start_row += 25000


BRAND_FILTER = [{"dimension": "query", "operator": "includingRegex", "expression": BRAND_RE2}]
ALONE = [{"dimension": "query", "operator": "equals", "expression": "opsera"}]
US = {"dimension": "country", "operator": "equals", "expression": "usa"}
REGIONS = {"United States": "us", "India": "india"}   # everything else, "(not set)" too, is the rest of the world
CHANNELS = {"Organic Search": "organic", "Direct": "direct"}
MARKERS = [{"date": "2026-09-30", "label": "Relaunch"}, {"date": "2026-12-07", "label": "GrowthSpree starts"}]


def months(last):
    m = dt.date.fromisoformat(START)
    while m <= last:
        nxt = (m.replace(day=28) + dt.timedelta(days=4)).replace(day=1)
        yield m, min(nxt - dt.timedelta(days=1), last)
        m = nxt


def same_days_before(a, b):
    """The same days of the month before: 1 to 12 Dec gives 1 to 12 Nov (cut at that month's end)."""
    pa = (a - dt.timedelta(days=1)).replace(day=1)
    pend = a - dt.timedelta(days=1)
    return pa, min(pa + (b - a), pend)


def brand(s, site, a, b, spellings=None, left_out=None):
    url = f"https://searchconsole.googleapis.com/webmasters/v3/sites/{quote(site, safe='')}/searchAnalytics/query"
    rows, start_row = [], 0
    while True:
        body = {"startDate": a.isoformat(), "endDate": b.isoformat(), "dimensions": ["query"], "rowLimit": 25000, "startRow": start_row,
                "dimensionFilterGroups": [{"filters": [{"dimension": "query", "operator": "includingRegex", "expression": BRAND_RE2}]}]}
        batch = f.call(s, "POST", url, body).get("rows", [])
        rows += batch
        if len(batch) < 25000:
            break
        start_row += 25000
    out = {"clicks": 0, "times_shown": 0}
    for r in rows:
        q = r["keys"][0].lower()
        if NOT_BRAND.search(q):
            continue
        if q in NOT_A_PERSON or tool_made(q):
            if left_out is not None:
                lo = left_out.setdefault(q, {"clicks": 0, "times_shown": 0})
                lo["clicks"] += r["clicks"]
                lo["times_shown"] += r["impressions"]
            continue
        out["clicks"] += r["clicks"]
        out["times_shown"] += r["impressions"]
        if spellings is not None:
            word = "opsera" if "opsera" in q else next(w for w in MISSPELLINGS if re.search(rf"\b{w}\b", q))
            sp = spellings.setdefault(word, {"clicks": 0, "times_shown": 0})
            sp["clicks"] += r["clicks"]
            sp["times_shown"] += r["impressions"]
    return out


def visits(rows, a, b):
    """Sessions by channel and region, with Singapore's unengaged direct visits from ROBOTS_FROM taken out as robots."""
    out = {ch: {"us": 0, "india": 0, "rest": 0} for ch in CHANNELS.values()}
    out["robots"] = 0
    for r in rows:
        if a.isoformat() <= r["date"] <= b.isoformat():
            ch = CHANNELS[r["sessionDefaultChannelGroup"]]
            robots = r["sessions"] - r["engagedSessions"] if ch == "direct" and r["country"] == ROBOT_COUNTRY and r["date"] >= ROBOTS_FROM else 0
            out[ch][REGIONS.get(r["country"], "rest")] += r["sessions"] - robots
            out["robots"] += robots
    return out


def full_weeks(last, n=14):
    """The last n full weeks (Monday to Sunday) ending on or before last, as (monday, sunday)."""
    sun = last - dt.timedelta(days=(last.weekday() + 1) % 7)
    return [(sun - dt.timedelta(days=7 * i + 6), sun - dt.timedelta(days=7 * i)) for i in range(n - 1, -1, -1)]


def add(store, key, **vals):
    row = store.setdefault(key, {})
    for k, v in vals.items():
        row[k] = row.get(k, 0) + v


def brand_by_day(s, site, a, b):
    """{date: clicks, times_shown} for brand searches, the same rules as the monthly count."""
    out = {}
    for r in gsc(s, site, a, b, ["date", "query"], BRAND_FILTER):
        d, q = r["keys"][0], r["keys"][1].lower()
        if NOT_BRAND.search(q) or q in NOT_A_PERSON or tool_made(q):
            continue
        add(out, d, clicks=r["clicks"], times_shown=r["impressions"])
    return out


def opsera_alone(s, site, a, b):
    """The search "opsera" on its own: totals with average position, and the US and India parts."""
    tot = (gsc(s, site, a, b, [], ALONE) or [{"clicks": 0, "impressions": 0, "position": 0}])[0]
    by = {r["keys"][0]: r for r in gsc(s, site, a, b, ["country"], ALONE)}
    part = lambda c: {"clicks": by.get(c, {}).get("clicks", 0), "times_shown": by.get(c, {}).get("impressions", 0)}
    us, ind = part("usa"), part("ind")
    return {"clicks": tot["clicks"], "times_shown": tot["impressions"], "position": round(tot.get("position", 0), 4),
            "us": us, "india": ind,
            "outside": {"clicks": tot["clicks"] - us["clicks"] - ind["clicks"], "times_shown": tot["impressions"] - us["times_shown"] - ind["times_shown"]}}


def us_clicks(s, site, a, b):
    """US Search Console clicks: all of them, brand searches, other searches Google names, and searches it keeps private."""
    tot = (gsc(s, site, a, b, [], [US]) or [{"clicks": 0}])[0]["clicks"]
    rows = gsc(s, site, a, b, ["query"], [US])
    named = sum(r["clicks"] for r in rows)
    brand_c = sum(r["clicks"] for r in rows if re.search(BRAND_RE2, r["keys"][0].lower()) and not NOT_BRAND.search(r["keys"][0].lower())
                  and r["keys"][0].lower() not in NOT_A_PERSON and not tool_made(r["keys"][0].lower()))
    return {"all": tot, "brand": brand_c, "other": named - brand_c, "private": tot - named}


def ga_daily(s, start, end, dims, flt, prop_hosts=True):
    """Google Analytics rows, opsera.ai only unless prop_hosts is False (then every host, for the old opsera.io months)."""
    if prop_hosts:
        return f.ga_report(s, end, dims, ["sessions", "engagedSessions"], start=start, flt=flt)
    body = {"dateRanges": [{"startDate": start, "endDate": end}], "dimensions": [{"name": d} for d in dims],
            "metrics": [{"name": "sessions"}], "limit": 100000, "dimensionFilter": flt}
    res = f.call(s, "POST", f"https://analyticsdata.googleapis.com/v1beta/properties/{f.GA_PROPERTY_ID}:runReport", body)
    return [{**{d: v["value"] for d, v in zip(dims, r["dimensionValues"])}, "sessions": int(r["metricValues"][0]["value"])} for r in res.get("rows", [])]


def main():
    s = f.session()
    site = f.find_gsc_site(s)
    gsc_last = dt.date.fromisoformat(json.loads((DATA / "search_console.json").read_text())["last_final_day"])
    ga_last = dt.date.fromisoformat(json.loads((DATA / "analytics.json").read_text())["end_date"])
    spellings, brand_rows, left_out = {}, [], {}
    for a, b in months(gsc_last):
        row = {"month": a.isoformat()[:7], "to": b.isoformat(), **brand(s, site, a, b, spellings, left_out)}
        pa, pb = same_days_before(a, b)
        row["before"] = {"from": pa.isoformat(), "to": pb.isoformat(), **brand(s, site, pa, pb)}
        brand_rows.append(row)
        print(f"Brand search {row['month']} to {row['to']}: clicks {row['clicks']:,}, times shown {row['times_shown']:,}")
    flt = {"filter": {"fieldName": "sessionDefaultChannelGroup", "inListFilter": {"values": list(CHANNELS)}}}
    ga = f.ga_report(s, ga_last.isoformat(), ["date", "sessionDefaultChannelGroup", "country"], ["sessions", "engagedSessions"],
                     start=(dt.date.fromisoformat(START) - dt.timedelta(days=31)).isoformat(), flt=flt)
    visit_rows = []
    for a, b in months(ga_last):
        pa, pb = same_days_before(a, b)
        row = {"month": a.isoformat()[:7], "to": b.isoformat(), **visits(ga, a, b),
               "before": {"from": pa.isoformat(), "to": pb.isoformat(), **visits(ga, pa, pb)}}
        visit_rows.append(row)
        tot = sum(sum(row[ch].values()) for ch in CHANNELS.values())
        if row["robots"]:
            print(f"  Singapore direct robots left out {row['month']}: {row['robots']:,}")
        print(f"Organic and direct visits {row['month']} to {row['to']}: {tot:,}")
    # Check: each month, summed day by day, within 1% of Google Analytics' own figure for that month. Sessions that run
    # past midnight count on both days, so the two differ a little (under 0.5% a month on 14 Dec 2026).
    # Same split (channel and country) on both sides: Google Analytics' session totals shift a little with the split.
    by_month = {}
    for r in f.ga_report(s, ga_last.isoformat(), ["yearMonth", "sessionDefaultChannelGroup", "country"], ["sessions"], start=START, flt=flt):
        k = f"{r['yearMonth'][:4]}-{r['yearMonth'][4:]}"
        by_month[k] = by_month.get(k, 0) + r["sessions"]
    for row in visit_rows:
        mine = sum(sum(row[ch].values()) for ch in CHANNELS.values()) + row["robots"]   # robots back in, to match Google's total
        theirs = by_month.get(row["month"], 0)
        if abs(mine - theirs) > max(5, theirs * 0.01):
            f.stop(f"{row['month']}: organic and direct visits by day add up to {mine:,}, Google Analytics says {theirs:,} for the month.")
    # --- Goal numbers (Purav, 15 Dec 2026): weekly series, and monthly ones the monthly rows above don't hold
    weeks_s, weeks_v = full_weeks(gsc_last), full_weeks(ga_last)
    bd = brand_by_day(s, site, weeks_s[0][0], weeks_s[-1][1])
    brand_weeks = [{"from": a.isoformat(), "to": b.isoformat(),
                    **{k: sum(v[k] for d, v in bd.items() if a.isoformat() <= d <= b.isoformat()) for k in ("clicks", "times_shown")}}
                   for a, b in weeks_s]
    alone_months, us_months = [], []
    for a, b in months(gsc_last):
        alone_months.append({"month": a.isoformat()[:7], "to": b.isoformat(), **opsera_alone(s, site, a, b)})
        us_months.append({"month": a.isoformat()[:7], "to": b.isoformat(), **us_clicks(s, site, a, b)})
    ex = lambda k, v: {"filter": {"fieldName": k, "stringFilter": {"matchType": "EXACT", "value": v}}}
    google = {"andGroup": {"expressions": [ex("sessionSource", "google"), ex("sessionMedium", "organic")]}}
    gd = {}
    for r in ga_daily(s, START, ga_last.isoformat(), ["date", "country"], google):
        add(gd, r["date"], all=r["sessions"], us=r["sessions"] if r["country"] == "United States" else 0)
    in_range = lambda a, b, k: sum(v[k] for d, v in gd.items() if a.isoformat() <= d <= b.isoformat())
    google_months = [{"month": a.isoformat()[:7], "to": b.isoformat(), "all": in_range(a, b, "all"), "us": in_range(a, b, "us")} for a, b in months(ga_last)]
    google_weeks = [{"from": a.isoformat(), "to": b.isoformat(), "all": in_range(a, b, "all"), "us": in_range(a, b, "us")} for a, b in weeks_v]
    # The best month since Jan 2025, every host (2025 was the old opsera.io site), as a reference line
    old = ga_daily(s, "2025-01-01", ga_last.isoformat(), ["yearMonth"], google, prop_hosts=False)
    last_full = (ga_last + dt.timedelta(days=1)).replace(day=1) if (ga_last + dt.timedelta(days=1)).day == 1 else ga_last.replace(day=1)
    full = [r for r in old if f"{r['yearMonth'][:4]}-{r['yearMonth'][4:]}-01" < last_full.isoformat()]
    peak = max(full, key=lambda r: r["sessions"])
    google_peak = {"month": f"{peak['yearMonth'][:4]}-{peak['yearMonth'][4:]}", "visits": peak["sessions"], "hosts": "every host (2025 was opsera.io)"}
    direct_weeks = []
    for a, b in weeks_v:
        v = visits(ga, a, b)
        direct_weeks.append({"from": a.isoformat(), "to": b.isoformat(), "direct": sum(v["direct"].values()), "us": v["direct"]["us"], "robots": v["robots"]})
    # Social visits by who sent them, all from this one pull so the parts add up to the total (Purav, 15 Dec 2026):
    # every visit Google Analytics files as Organic or Paid Social; LinkedIn ones split by link tag (fetch_data.linkedin_group).
    soc = {"filter": {"fieldName": "sessionDefaultChannelGroup", "inListFilter": {"values": ["Organic Social", "Paid Social"]}}}
    sd = {}
    for r in f.ga_report(s, ga_last.isoformat(), ["date", "sessionSource", "sessionMedium", "sessionCampaignName", "sessionManualAdContent"],
                         ["sessions"], start=weeks_v[0][0].isoformat(), flt=soc):
        who = (f.linkedin_group(r["sessionSource"], r["sessionCampaignName"], r["sessionMedium"], r["sessionManualAdContent"])
               if re.match(f.LINKEDIN_SOURCES, r["sessionSource"]) else "other")
        add(sd, r["date"], **{who: r["sessions"], "total": r["sessions"]})
    GROUPS = ("kumar", "company", "people", "untagged", "ads", "other")
    social_weeks = [{"from": a.isoformat(), "to": b.isoformat(), **{k: sum(v.get(k, 0) for d, v in sd.items() if a.isoformat() <= d <= b.isoformat()) for k in GROUPS + ("total",)}}
                    for a, b in weeks_v]
    for w in social_weeks:
        if sum(w[k] for k in GROUPS) != w["total"]:
            f.stop(f"social visits by source don't add up to the total for {w['from']} to {w['to']}.")
    print(f"Social visits, week {social_weeks[-1]['from']} to {social_weeks[-1]['to']}: {social_weeks[-1]['total']:,} "
          + ", ".join(f"{k} {social_weeks[-1][k]}" for k in GROUPS))
    print(f"Brand clicks, week {brand_weeks[-1]['from']} to {brand_weeks[-1]['to']}: {brand_weeks[-1]['clicks']:,}")
    print(f"Google search visits, week {google_weeks[-1]['from']} to {google_weeks[-1]['to']}: {google_weeks[-1]['all']:,} (US {google_weeks[-1]['us']:,})")
    print(f"Google search visits, best month since Jan 2025: {google_peak['month']} {google_peak['visits']:,}")
    if sum(v["clicks"] for v in spellings.values()) != sum(r["clicks"] for r in brand_rows):
        f.stop("the brand search spellings don't add up to the monthly clicks.")
    OUT.write_text(json.dumps({
        "source_search": f"Google Search Console, {site}, final numbers",
        "source_visits": f"Google Analytics 4, {f.GA_PROPERTY_NAME} (property {f.GA_PROPERTY_ID}), sessions",
        "misspellings": MISSPELLINGS, "spellings": spellings, "left_out": left_out,
        "robots": {"country": ROBOT_COUNTRY, "from": ROBOTS_FROM, "rule": "direct visits that weren't engaged"},
        "search_last_day": gsc_last.isoformat(), "visits_last_day": ga_last.isoformat(),
        "markers": MARKERS, "brand": brand_rows, "visits": visit_rows,
        "brand_weeks": brand_weeks, "opsera_alone": alone_months, "us_clicks": us_months,
        "google_months": google_months, "google_weeks": google_weeks, "google_peak": google_peak, "direct_weeks": direct_weeks, "social_weeks": social_weeks,
        "pulled_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
    }, indent=1) + "\n")
    print(f"Wrote {OUT.name}.")


if __name__ == "__main__":
    main()
