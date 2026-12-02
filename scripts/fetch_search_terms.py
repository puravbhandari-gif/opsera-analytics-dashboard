"""Google clicks and times shown for a few exact searches, by day, into data/search_terms.json (asked for by Purav,
2 Dec 2026, for David's and Anand's Team tiles).

Each term is an exact search: "software factory" counts only people who searched exactly that, so it never overlaps
"opsera software factory". Search Console's final numbers only (its default), from 1 Apr 2026. Search Console leaves out
rare searches it keeps private, so small numbers can read low.
Needs the Google key, like fetch_data.py. Run: python scripts/fetch_search_terms.py
"""
import datetime as dt
import json
import sys
from pathlib import Path
from urllib.parse import quote

sys.path.insert(0, str(Path(__file__).resolve().parent))
import fetch_data as f   # noqa: E402  (the same Google sign-in)

OUT = Path(__file__).resolve().parent.parent / "data" / "search_terms.json"
TERMS = ["software factory", "opsera software factory", "opsera forge"]


def main():
    s = f.session()
    site = f.find_gsc_site(s)
    end = (dt.date.today() - dt.timedelta(days=1)).isoformat()
    url = f"https://searchconsole.googleapis.com/webmasters/v3/sites/{quote(site, safe='')}/searchAnalytics/query"
    out = {"source": "Google Search Console, exact searches, final numbers", "start_date": f.START_DATE, "terms": {}}
    last = ""
    for term in TERMS:
        body = {"startDate": f.START_DATE, "endDate": end, "dimensions": ["date"], "rowLimit": 25000,
                "dimensionFilterGroups": [{"filters": [{"dimension": "query", "operator": "equals", "expression": term}]}]}
        rows = f.call(s, "POST", url, body).get("rows", [])
        out["terms"][term] = [{"date": r["keys"][0], "clicks": r["clicks"], "times_shown": r["impressions"]} for r in rows]
        last = max([last] + [r["keys"][0] for r in rows])
        print(f"{term}: {len(rows)} days, clicks {sum(r['clicks'] for r in rows)}, times shown {sum(r['impressions'] for r in rows)}")
    # the last day Search Console has final numbers for, from the site-wide pull
    gsc = json.loads((OUT.parent / "search_console.json").read_text())
    out["end_date"] = gsc.get("last_final_day") or gsc["last_day_with_data"]
    if last > out["end_date"]:
        out["end_date"] = last
    out["pulled_at"] = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ")
    OUT.write_text(json.dumps(out, indent=1) + "\n")


if __name__ == "__main__":
    main()
