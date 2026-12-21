"""Work out the Team metrics tab from team.json and the data the dashboard already has, into
data/team_metrics.json. Makes no calls to Google, HubSpot or LinkedIn. Runs every Monday after the pulls:
    python3 scripts/build_team_metrics.py

For each metric: the baseline (the monthly average over the months in team.json), the month shown (the last full month
until the current month has 2 weeks of data, agreed 2 Dec 2026),
the goal (null shows as "To set", never a guess) and how far along it is.
Agreed with Purav on 27 Oct 2026. His baselines were checked against what he sent: 11,142 visits,
3,749 search and AI visits, 41 asset downloads, 8 demo requests, 22,862 unpaid impressions,
449 LinkedIn visits and 3 LinkedIn asset downloads.
"""
import calendar
import datetime as dt
import json
import re
import sys
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
ASSET_PAGES = ("/resources/report/", "/resources/white-papers/", "/resources/ebooks/", "/resources/comparison-guides/")
# Anand's content pages (2 Dec 2026): reports, white papers and webinar pages (resources, old /webinars and /events webinar pages)
CONTENT_FORM_PAGES = re.compile(r"^/(resources/reports?/|resources/white-papers/|resources/webinars/|webinars/|events/[^/]*webinar)")
load = lambda name: json.loads((DATA / name).read_text())


def stop(msg):
    print(f"\nSTOPPED: {msg}", file=sys.stderr)
    sys.exit(1)


def last_full_day_pacific(end, pulled_at):
    """The same rule as the page: Google Analytics days follow US Pacific time."""
    pt = dt.datetime.fromisoformat(pulled_at).astimezone(ZoneInfo("America/Los_Angeles")).date().isoformat()
    return end if pt > end else (dt.date.fromisoformat(end) - dt.timedelta(days=1)).isoformat()


def metrics():
    """Every metric a person can track: label, source, first day, last full day and its daily rows (date, value)."""
    ga, leads, li, look = load("analytics.json"), load("leads.json"), load("linkedin.json"), load("lookup.json")
    dc = load("demo_campaign.json") if (DATA / "demo_campaign.json").exists() else {"start_date": leads["start_date"], "end_date": leads["start_date"], "daily": []}
    hub, terms, ans = load("hubspot.json"), load("search_terms.json"), load("ai_answers.json")
    def answers(named, count):
        """Checks a day for one half of the questions: count "1" for answers naming Opsera, "01" for every check that ran."""
        first = dt.date.fromisoformat(ans["first_check"])
        days = {}
        for q in ans["prompts"]:
            if q["names_opsera"] != named:
                continue
            for checks in q["checks"].values():
                for i, c in enumerate(checks):
                    if c in count:
                        d = (first + dt.timedelta(days=i)).isoformat()
                        days[d] = days.get(d, 0) + 1
        return sorted(days.items())
    hub_last = min(hub["end_date"], dt.date.fromisoformat(hub["pulled_at"][:10]).isoformat())
    ai_tool = lambda tool: [(r["date"], r["visits"]) for r in ga["ai"]["daily"] if tool is None or r["tool"] == tool]
    ga_last = last_full_day_pacific(ga["end_date"], ga["pulled_at"])
    start = dt.date.fromisoformat(look["start_date"])
    asset = lambda page: (page + "/").startswith(ASSET_PAGES)
    co = li["company"]
    return {
        # The goal counts visits without email robots, the same as everywhere else (Purav, 21 Dec 2026; it counted all visits)
        "website_visits": ("Website visits, without email robots", "Google Analytics", ga["start_date"], ga_last,
                           [(r["date"], r["sessions"]) for r in ga["daily"]] + [(r["date"], -r["robots"]) for r in ga.get("email_robots_daily", [])]),
        # Search engines are Google Analytics' Organic Search group. AI tools are counted by source, as on the AEO tab.
        "search_and_ai_visits": ("Visits from search engines and AI tools", "Google Analytics", ga["start_date"], ga_last,
                                 [(r["date"], r["sessions"]) for r in ga["channel_daily"] if r["sessionDefaultChannelGroup"] == "Organic Search"]
                                 + [(r["date"], r["visits"]) for r in ga["ai"]["daily"]]),
        "asset_downloads": ("Asset downloads (reports, white papers, ebooks, comparison guides)", "Google Analytics", look["start_date"], ga_last,
                            [((start + dt.timedelta(days=r[0])).isoformat(), r[3]) for r in look["forms"] if asset(look["pages"][r[1]])]),
        # one source everywhere (Purav, 16 Dec 2026): people added to the DG-Demo Requests campaign in HubSpot
        "demo_requests": ("Demo requests", "HubSpot, DG-Demo Requests campaign", dc["start_date"], dc["end_date"],
                          [(r["date"], r["requests"]) for r in dc["daily"]]),
        "linkedin_unpaid_impressions": ("Impressions, unpaid", "LinkedIn exports", co["start_date"], co["end_date"],
                                        [(r["date"], r["seen_unpaid"]) for r in co["daily"]]),
        "linkedin_visits": ("Visits to opsera.ai from LinkedIn", "Google Analytics", ga["start_date"], ga_last,
                            [(r["date"], r["visits"]) for r in ga["linkedin"]["daily"]]),
        "linkedin_asset_downloads": ("Asset downloads from LinkedIn visits", "Google Analytics", ga["start_date"], ga_last,
                                     [(r["date"], r["count"]) for r in ga["linkedin"]["forms"] if r.get("asset")]),
        # Added 2 Dec 2026 for Yusra, David, Aarushi and Anand, from numbers already on the dashboard
        "demo_requests_google": ("Demo form sends from Google search", "Google Analytics", ga["start_date"], ga_last,
                                 [(r["date"], r["demo_form"]) for r in ga["journey"] if r["channel"] == "search"]),
        "demo_requests_forge": ("Demo form sends, Forge", "Google Analytics", leads["start_date"], ga_last,
                                [(r["date"], r["forge"]) for r in leads["demo_by_product"]]),
        "demo_requests_insights": ("Demo form sends, Insights", "Google Analytics", leads["start_date"], ga_last,
                                   [(r["date"], r["insights"]) for r in leads["demo_by_product"]]),
        "ai_visits": ("AI tool visits", "Google Analytics", ga["start_date"], ga_last, ai_tool(None)),
        "ai_visits_chatgpt": ("AI tool visits, ChatGPT", "Google Analytics", ga["start_date"], ga_last, ai_tool("chatgpt")),
        "ai_visits_gemini": ("AI tool visits, Gemini", "Google Analytics", ga["start_date"], ga_last, ai_tool("gemini")),
        "ai_visits_claude": ("AI tool visits, Claude", "Google Analytics", ga["start_date"], ga_last, ai_tool("claude")),
        "meetings_held": ("Meetings held with marketing contacts", "HubSpot", hub["start_date"], hub_last,
                          [(r["date"], r["count"]) for r in hub["meetings_daily"] if r["kind"] == "booked"]),
        "content_form_fills": ("Form fills on report, white paper and webinar pages", "Google Analytics", look["start_date"], ga_last,
                               [((start + dt.timedelta(days=r[0])).isoformat(), r[3]) for r in look["forms"] if CONTENT_FORM_PAGES.match(look["pages"][r[1]])]),
        # Search Console, exact searches (2 Dec 2026): scripts/fetch_search_terms.py
        **{f"gsc_{k}_{t.replace(' ', '_')}": (f'Google {lbl}, "{t}"', "Search Console", terms["start_date"], terms["end_date"],
                                              [(r["date"], r[k]) for r in terms["terms"][t]])
           for t in terms["terms"] for k, lbl in (("clicks", "clicks"), ("times_shown", "times shown"))},
        # AI answers (Ahrefs Brand Radar), checks naming Opsera out of all checks; from 26 Oct 2026, so no baseline
        "ai_answers_without_name": ('AI answers naming Opsera, questions without "Opsera" in them', "Ahrefs Brand Radar", ans["first_check"], ans["last_check"],
                                    answers(False, "1"), answers(False, "01")),
        "ai_answers_with_name": ('AI answers naming Opsera, questions with "Opsera" in them', "Ahrefs Brand Radar", ans["first_check"], ans["last_check"],
                                 answers(True, "1"), answers(True, "01")),
    }, ga_last


def main():
    team = json.loads((ROOT / "team.json").read_text())
    known, ga_last = metrics()
    ga = load("analytics.json")
    base = team["baseline"]
    months = []
    m = dt.date.fromisoformat(base["start"])
    while m.isoformat() <= base["end"]:
        months.append(m.isoformat()[:7])
        m = (m.replace(day=28) + dt.timedelta(days=4)).replace(day=1)
    # The month shown (Purav, 2 Dec 2026): the last full month, until the current month has at least 2 weeks of data
    if int(ga_last[8:]) >= 14:
        this_month, full = ga_last[:7], False
    else:
        this_month, full = (dt.date.fromisoformat(ga_last[:8] + "01") - dt.timedelta(days=1)).isoformat()[:7], True
    month_start = f"{this_month}-01"
    days_in_month = calendar.monthrange(int(this_month[:4]), int(this_month[5:]))[1]
    month_end = f"{this_month}-{days_in_month:02d}"
    out = {"baseline": {**base, "months": months}, "month": this_month, "month_days": days_in_month, "full_month": full, "people": []}
    for person in team["people"]:
        sections = []
        for sec in person["sections"]:
            rows = []
            for item in sec["metrics"]:
                if item["metric"] not in known:
                    stop(f"{person['name']} has a metric the dashboard doesn't know: {item['metric']}. Known: {', '.join(known)}")
                label, source, first, last, daily, *of = known[item["metric"]]
                has_base = first <= base["start"] and last >= base["end"]
                if not has_base and not item.get("no_baseline"):
                    stop(f"{label} only has data from {first} to {last}, which doesn't cover the baseline months.")
                by_month = {mo: sum(v for d, v in daily if d[:7] == mo) for mo in months} if has_base else None
                end = min(last, month_end)
                so_far = sum(v for d, v in daily if month_start <= d <= end) if end >= month_start else None
                out_of = sum(v for d, v in of[0] if month_start <= d <= end) if of and end >= month_start else None
                goal = item.get("goal")
                rows.append({"metric": item["metric"], "label": label, "source": source, "note": item.get("note", ""),
                             "baseline": round(sum(by_month.values()) / len(months), 1) if has_base else None, "baseline_by_month": by_month,
                             "data_from": first, "so_far": so_far, "out_of": out_of, "so_far_start": month_start, "so_far_end": end if end >= month_start else None,
                             "days_counted": int(end[8:]) if end >= month_start else 0,
                             "goal": goal, "goal_share_pct": round(so_far / goal * 100, 1) if goal and so_far is not None else None})
                if item["metric"] == "website_visits":
                    # all visits, robots included, shown as a second line (the goal itself counts visits without email robots)
                    allv = lambda a, b: sum(r["sessions"] for r in ga["daily"] if a <= r["date"] <= b)
                    rows[-1]["all_visits"] = {"baseline": round(allv(base["start"], base["end"]) / len(months), 1),
                                              "so_far": allv(month_start, min(last, month_end)) if last >= month_start else None}
            sections.append({"title": sec["title"], "metrics": rows})
        out["people"].append({"name": person["name"], "sections": sections})
    (DATA / "team_metrics.json").write_text(json.dumps(out, indent=1))
    for p in out["people"]:
        print(p["name"])
        for s in p["sections"]:
            for r in s["metrics"]:
                print(f"  {r['label'][:45]:45} baseline {r['baseline'] if r['baseline'] is not None else '-':>9}  so far {r['so_far'] if r['so_far'] is not None else '-':>7}  "
                      f"goal {r['goal'] or 'To set'}  {str(r['goal_share_pct']) + '%' if r['goal_share_pct'] is not None else ''}")


if __name__ == "__main__":
    main()
