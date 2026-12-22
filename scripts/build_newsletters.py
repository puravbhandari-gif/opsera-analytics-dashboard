"""Newsletters tab (Purav, 22 Dec 2026): Kumar's LinkedIn newsletter by issue and the brand email newsletter by send,
written to data/newsletters.json. Run by hand on this Mac after loading Kumar's LinkedIn exports or refreshing the
Email tab (the LinkedIn exports stay in ~/Desktop/Data and never go in the repo):
    .venv/bin/python scripts/build_newsletters.py

LinkedIn newsletter: each issue is a "Newsletter" row in the "MOST RECENT POSTS" sheet of Kumar's exports. The newest
export that lists an issue gives its numbers, and the issue counts as "still counting" when that export ends under 7
days after it went out (LinkedIn keeps counting a post for a while). LinkedIn's exports have no subscriber count;
"email sends" (how many subscribers LinkedIn emailed the issue to) is the closest figure. They leave "Visits to links"
empty for newsletter issues, and the issues carry no link tag, so visits to opsera.ai and demo requests can't be told
apart from other LinkedIn visits: those stay empty, never 0.

Brand email newsletter: the Email tab's sends with the topic "Newsletter" (data/email_sends.json, HubSpot and Google
Analytics, robots and link checkers out). A resend of an earlier issue to a small list is shown but left out of the
comparison at the top of the tab.
"""
import datetime as dt
import glob
import json
import re
import sys
from pathlib import Path

import openpyxl

ROOT = Path(__file__).resolve().parent.parent
SRC = Path.home() / "Desktop" / "Data"
OUT = ROOT / "data" / "newsletters.json"
STILL_COUNTING_DAYS = 7


def us(d):
    m, day, y = (int(x) for x in str(d).split("/"))
    return dt.date(y, m, day)


def num(v):
    v = "" if v is None else str(v).strip().replace(",", "")
    return int(float(v)) if v not in ("", "-") else None


def pct(v):
    v = "" if v is None else str(v).strip().rstrip("%")
    return float(v) if v not in ("", "-") else None


def linkedin_issues():
    issues = {}
    files = [f for f in glob.glob(str(SRC / "AggregateAnalytics_Kumar Chivukula_*.xlsx")) if "(" not in Path(f).name]
    for f in files:
        m = re.search(r"_(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})\.xlsx$", f)
        if not m:
            continue
        end = dt.date.fromisoformat(m.group(2))
        wb = openpyxl.load_workbook(f, read_only=True, data_only=True)
        if "MOST RECENT POSTS" not in wb.sheetnames:
            continue
        rows = list(wb["MOST RECENT POSTS"].values)
        head = next((r for r in rows if r and r[0] == "Post URL"), None)
        if not head:
            continue
        for r in rows[rows.index(head) + 1:]:
            d = dict(zip(head, r))
            if d.get("Post type") != "Newsletter" or not d.get("Post URL"):
                continue
            key = re.search(r"(\d{19})", d["Post URL"]).group(1)
            if key in issues and issues[key]["read_on"] >= end.isoformat():
                continue   # the newest export wins
            went_out = us(d["Post Publish Date"])
            sends = num(d.get("Email sends"))
            issues[key] = {
                "date": went_out.isoformat(), "link": d["Post URL"],
                "title": re.sub(r"-+", " ", re.sub(r"^.*?kumar-chivukula_|-ugcPost-.*$|-activity-.*$|-share-.*$", "", d["Post URL"])).strip().capitalize(),
                "seen": num(d.get("Impressions")), "reached": num(d.get("Members reached")), "views": num(d.get("Views")),
                "reactions": num(d.get("Reactions")), "comments": num(d.get("Comments")), "reposts": num(d.get("Reposts")),
                "link_clicks": num(d.get("Visits to links")),   # empty in every export so far
                "email_sends": sends if sends else None,   # 0 on the first issue: it wasn't emailed
                "email_open_rate_pct": pct(d.get("Email open rate")) if sends else None,
                "followers_gained": num(d.get("Followers gained")),
                "read_on": end.isoformat(), "days_counted": (end - went_out).days,
                "visits": None, "demo_requests": None,
            }
    today = dt.date.today()
    for x in issues.values():
        # still counting: under 7 days old today (Purav, 22 Dec 2026). An older issue whose newest export ended under 7 days
        # after it went out is "read early": its numbers stop there, as no later export lists it.
        x["still_counting"] = (today - dt.date.fromisoformat(x["date"])).days < STILL_COUNTING_DAYS
        x["read_early"] = not x["still_counting"] and x["days_counted"] < STILL_COUNTING_DAYS
    return sorted(issues.values(), key=lambda x: x["date"])


def email_sends():
    es = json.loads((ROOT / "data" / "email_sends.json").read_text())
    rows = sorted((r for r in es["rows"] if r["topic"] == "Newsletter"), key=lambda r: r["sent_on"])
    out, seen_subjects = [], {}
    for r in rows:
        resend = r["subject"] in seen_subjects
        seen_subjects.setdefault(r["subject"], r["sent_on"])
        # rates from the counts, not the Email tab's rounded figures, so the comparison at the top isn't thrown by rounding
        rate = lambda k: round(r[k] / r["delivered"] * 100, 3) if r["delivered"] else None
        out.append({"date": r["sent_on"], "subject": r["subject"], "delivered": r["delivered"], "opens": r["opens"], "clicks": r["clicks"],
                    "open_rate_pct": rate("opens"), "click_rate_pct": rate("clicks"), "unsubscribes": r["unsubscribes"], "people": r["ga_people"],
                    "demo_people": r["ga_demo_people"], "resend_of": seen_subjects[r["subject"]] if resend else None})
    return out, es


def main():
    li = linkedin_issues()
    if not li:
        sys.exit(f"No LinkedIn newsletter issues found in Kumar's exports in {SRC}. Nothing was written.")
    em, es = email_sends()
    # Goals are typed in by hand in data/newsletters.json ("goal" under linkedin and email); a rebuild keeps them
    old = json.loads(OUT.read_text()) if OUT.exists() else {}
    goal = lambda k: (old.get(k) or {}).get("goal")
    OUT.write_text(json.dumps({
        "built": dt.date.today().isoformat(),
        "linkedin": {
            "source": "LinkedIn exports, Kumar Chivukula's profile, MOST RECENT POSTS (the newest export that lists each issue)",
            "subscribers_note": "LinkedIn's exports have no subscriber count. Emailed to is LinkedIn's \"email sends\": the subscribers it emailed the issue to. The first issue wasn't emailed.",
            "visits_note": "LinkedIn leaves link clicks empty for newsletter issues, and the issues carry no link tag, so visits to opsera.ai and demo requests from them can't be told apart from other LinkedIn visits.",
            "still_counting_days": STILL_COUNTING_DAYS,
            "goal": goal("linkedin"),
            "issues": li,
        },
        "email": {
            "source": "HubSpot marketing emails with the topic Newsletter (the Email tab), with Google Analytics for people and demo requests",
            "hubspot_pulled": es.get("hubspot_pulled"), "ga_to": es.get("ga_to"),
            "goal": goal("email"),
            "sends": em,
        },
    }, indent=1) + "\n")
    for x in li:
        print(f"LinkedIn {x['date']}: seen {x['seen']}, reactions {x['reactions']}, comments {x['comments']}, reposts {x['reposts']}, "
              f"emailed to {x['email_sends']}, read {x['read_on']} ({x['days_counted']} days){' still counting' if x['still_counting'] else ''}{' read early' if x['read_early'] else ''}")
    for x in em:
        print(f"Email {x['date']}: delivered {x['delivered']}, opens {x['open_rate_pct']}%, clicks {x['click_rate_pct']}%, unsubscribes {x['unsubscribes']}, "
              f"people {x['people']}, demo {x['demo_people']}{' (resend)' if x['resend_of'] else ''}")


if __name__ == "__main__":
    main()
