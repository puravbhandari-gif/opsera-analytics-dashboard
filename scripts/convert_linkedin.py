"""Turn LinkedIn analytics exports into data/linkedin.json for the LinkedIn tab.

The original exports stay private in ~/Desktop/Data and are never added to this
public repo. Only the numbers the tab shows are written out. Run locally:
    .venv/bin/pip install openpyxl xlrd
    .venv/bin/python scripts/convert_linkedin.py

Agreed with Purav on 21 Oct 2026: company and Kumar's numbers stay separate,
reposts are left out (LinkedIn's two sheets disagree: 251 vs 29), unpaid and
paid are shown side by side, and Life page views are left out (0 every day).
Agreed on 22 Oct 2026: Kumar's October exports are shown as LinkedIn gave them,
including 22 Oct while it was still being counted, using the 7-day copy whose
summary matches its daily rows.
27 Oct 2026: exports that overlap are joined with the newer one winning. An older
export may differ only on days LinkedIn was still counting when it was exported
(the company page's last 2 days, Kumar's export day). Anything else stops the update.
3 Nov 2026: the newest export always wins on overlapping days, also when LinkedIn revised a day it had finished
counting. The update stops only if a number changes by more than 5%, measured on each number's total over the
overlapping days (a single day's small count, like 9 to 10 job page views, would swing far more than 5%).
"""
import datetime as dt
import json
import os
import re
import sys
from pathlib import Path

import openpyxl
import xlrd

SRC = Path.home() / "Desktop" / "Data"
OUT = Path(__file__).resolve().parent.parent / "data" / "linkedin.json"
COMPANY = {
    "content": "opsera_content_1792593547678.xls",
    "followers": "opsera_followers_1792593581955.xls",
    "visitors": "opsera_visitors_1792593572597.xls",
}
COMPANY_OCTOBER = {   # 1 to 20 Oct 2026 (LinkedIn's company data runs about 2 days behind)
    "content": "opsera_content_1792662558792.xls",
    "followers": "opsera_followers_1792662636565.xls",
    "visitors": "opsera_visitors_1792662616762.xls",
}
COMPANY_OCTOBER_RANGE = ("2026-10-01", "2026-10-20")
COMPANY_LATE = {   # 11 to 25 Oct 2026, exported 27 Oct
    "content": "opsera_content_1793093858323.xls",
    "followers": "opsera_followers_1793093901379.xls",
    "visitors": "opsera_visitors_1793093889013.xls",
}
COMPANY_LATE_RANGE = ("2026-10-11", "2026-10-25")
COMPANY_NOV = {   # 18 Oct to 1 Nov 2026, exported 3 Nov (2 visitor files came down with the same daily numbers; this one is kept)
    "content": "opsera_content_1793692739089.xls",
    "followers": "opsera_followers_1793692771464.xls",
    "visitors": "opsera_visitors_1793692764754.xls",
}
COMPANY_NOV_RANGE = ("2026-10-18", "2026-11-01")
COMPANY_NOV2 = {   # 24 Oct to 7 Nov 2026, exported 9 Nov (again 2 visitor files with the same daily numbers; this one is kept)
    "content": "opsera_content_1794203290329.xls", "content_start": "2026-10-09",
    "followers": "opsera_followers_1794203321813.xls",
    "visitors": "opsera_visitors_1794203309042.xls",
}
COMPANY_NOV2_RANGE = ("2026-10-24", "2026-11-07")
COMPANY_NOV3 = {   # 2 to 16 Nov 2026, exported 18 Nov (Purav asked for 3 ranges; all 4 content files came down the same 15 days.
                   # 2 visitor files with the same daily numbers; the later one is kept, as before)
    "content": "opsera_content_1794988181719.xls",
    "followers": "opsera_followers_1794988200179.xls",
    "visitors": "opsera_visitors_1794988192056.xls",
}
COMPANY_NOV3_RANGE = ("2026-11-02", "2026-11-16")
COMPANY_NOV4 = {   # 8 to 22 Nov 2026, exported 24 Nov (4 identical content files; 2 visitor files with the same daily numbers, the later one kept)
    "content": "opsera_content_1795527889412.xls",
    "followers": "opsera_followers_1795527915532.xls",
    "visitors": "opsera_visitors_1795527901635.xls",
}
COMPANY_NOV4_RANGE = ("2026-11-08", "2026-11-22")
COMPANY_DEC = {   # 16 to 30 Nov 2026, exported 2 Dec (3 content files with the same daily numbers, the last one kept for post counts;
                  # 2 visitor files with the same daily numbers, the later one kept)
    "content": "opsera_content_1796205725969.xls",
    "followers": "opsera_followers_1796205744507.xls",
    "visitors": "opsera_visitors_1796205738060.xls",
}
COMPANY_DEC_RANGE = ("2026-11-16", "2026-11-30")
COMPANY_DEC2 = {   # 21 Nov to 5 Dec 2026, exported 7 Dec (4 identical content files, the last one kept;
                   # 2 visitor files with the same daily numbers, the later one kept)
    "content": "opsera_content_1796659135976.xls",
    "followers": "opsera_followers_1796659154275.xls",
    "visitors": "opsera_visitors_1796659147392.xls",
}
COMPANY_DEC2_RANGE = ("2026-11-21", "2026-12-05")
COMPANY_DEC3 = {   # 28 Nov to 12 Dec 2026, exported 14 Dec (4 identical content files, the last one kept;
                   # 2 visitor files with the same daily numbers but different breakdowns, the later one kept, as before)
    "content": "opsera_content_1797238586777.xls",
    "followers": "opsera_followers_1797238609154.xls",
    "visitors": "opsera_visitors_1797238600192.xls",
}
COMPANY_DEC3_RANGE = ("2026-11-28", "2026-12-12")
COMPANY_DEC4 = {   # 5 to 19 Dec 2026, exported 21 Dec (4 identical content files, the last one kept;
                   # 2 visitor files with the same daily numbers but different breakdowns, the later one kept, as before)
    "content": "opsera_content_1797845716145.xls",
    "followers": "opsera_followers_1797845732523.xls",
    "visitors": "opsera_visitors_1797845726514.xls",
}
COMPANY_DEC4_RANGE = ("2026-12-05", "2026-12-19")
COMPANY_DELAY_DAYS = 2   # LinkedIn: "Data is delayed by up to 2 days"
EXPORTED_ON = {"company": "2026-12-21"}
KUMAR = "AggregateAnalytics_Kumar Chivukula_2026-07-01_2026-09-30.xlsx"
START, END = "2026-07-01", "2026-09-30"
KUMAR_OCTOBER = [   # (key, label, start, end); each export is its own period, never added together
    ("7d", "21 to 27 Oct", "2026-10-21", "2026-10-27"),
    ("14d", "9 to 22 Oct", "2026-10-09", "2026-10-22"),
    ("oct", "1 to 22 Oct", "2026-10-01", "2026-10-22"),
    # Exported 18 Nov 2026: the month file carries the daily run on; the 2-week and 1-week files matched it on every day
    ("nov7d", "12 to 18 Nov", "2026-11-12", "2026-11-18"),
    ("nov14d", "5 to 18 Nov", "2026-11-05", "2026-11-18"),
    ("nov", "22 Oct to 18 Nov", "2026-10-22", "2026-11-18"),
    # Exported 24 Nov 2026 (each downloaded 3 times, all identical): the 2-week file carries the daily run on
    ("nov2_7d", "18 to 24 Nov", "2026-11-18", "2026-11-24"),
    ("nov2_14d", "11 to 24 Nov", "2026-11-11", "2026-11-24"),
    # Exported 2 Dec 2026 (downloaded 3 and 4 times, all identical): the 2-week file carries the daily run on
    ("dec7d", "26 Nov to 2 Dec", "2026-11-26", "2026-12-02"),
    ("dec14d", "19 Nov to 2 Dec", "2026-11-19", "2026-12-02"),
    # Exported 7 Dec 2026 (downloaded 3 times, same numbers): carries the daily run on; 7 Dec was still being counted
    ("dec2_7d", "1 to 7 Dec", "2026-12-01", "2026-12-07"),
    # Exported 14 Dec 2026 (downloaded 4 times, all identical): carries the daily run on; 14 Dec was still being counted
    ("dec3_7d", "8 to 14 Dec", "2026-12-08", "2026-12-14"),
    # Exported 21 Dec 2026 (downloaded 3 times; the last copy kept, 21 Dec still being counted): carries the daily run on
    ("dec4_14d", "8 to 21 Dec", "2026-12-08", "2026-12-21"),
]
# Every day a new export covers is reloaded from it, not just the new days (Purav, 21 Dec 2026): LinkedIn keeps counting
# for a few days, so the newest export wins on every day it has. (On 21 Dec 14 Dec had stayed at its early count, 241
# seen, against 2,542 in the 21 Dec export.) Leave this empty.
KUMAR_RUN_FROM = {}


def stop(msg):
    print(f"\nSTOPPED: {msg}", file=sys.stderr)
    sys.exit(1)


def iso(us_date):
    m, d, y = (int(x) for x in us_date.split("/"))
    return dt.date(y, m, d).isoformat()


def xls_sheet(name, sheet):
    ws = xlrd.open_workbook(SRC / name).sheet_by_name(sheet)
    return [ws.row_values(i) for i in range(ws.nrows)]


def by_header(rows, header_row):
    head = rows[header_row]
    return [dict(zip(head, r)) for r in rows[header_row + 1:] if any(c != "" for c in r)]


def exported_on(name):
    """The day (UTC) the export was downloaded. A day on or after it was still being counted."""
    return dt.datetime.fromtimestamp(os.path.getmtime(SRC / name), dt.timezone.utc).date().isoformat()


MAX_REVISION = 0.05   # agreed 3 Nov 2026


def join(label, older, newer, key, unsure):
    """One run of days from two exports. The newer one wins where they overlap. Days LinkedIn was still counting
    (`unsure`) may change freely; on the other overlapping days each number's total may change by up to 5%."""
    new = {r[key]: r for r in newer}
    settled = [r for r in older if r[key] in new and r[key] not in unsure]
    for field in (settled[0].keys() if settled else []):
        if field == key or not isinstance(settled[0][field], (int, float)):
            continue
        was, now = sum(r[field] for r in settled), sum(new[r[key]][field] for r in settled)
        if was and abs(now - was) / was > MAX_REVISION:
            stop(f"{label}: LinkedIn changed {field} by {abs(now - was) / was:.1%} over {settled[0][key]} to {settled[-1][key]} "
                 f"({was} to {now}), more than {MAX_REVISION:.0%}.")
    revised = [r[key] for r in settled if r != new[r[key]]]
    if revised:
        print(f"  {label}: LinkedIn revised {len(revised)} counted day(s) ({revised[0]} to {revised[-1]}); the newer export is used.")
    return [r for r in older if r[key] not in new] + newer


def word_index(text):
    """A post's words as short scrambled codes (FNV-1a, 32 bits), so Look up can tell whether a post mentions
    a word without the file holding the post's text, which often names people. Words of 3+ letters, each once."""
    out = []
    for w in dict.fromkeys(re.findall(r"[a-z0-9]+", (text or "").lower())):
        if len(w) < 3:
            continue
        h = 0x811C9DC5
        for b in w.encode():
            h = ((h ^ b) * 0x01000193) & 0xFFFFFFFF
        out.append(f"{h:08x}")
    return out


def check_days(label, dates, start=START, end=END):
    first, last = dt.date.fromisoformat(start), dt.date.fromisoformat(end)
    want = [(first + dt.timedelta(days=i)).isoformat() for i in range((last - first).days + 1)]
    if dates != want:
        stop(f"{label} doesn't cover every day from {start} to {end}.")


def company(files=COMPANY, start=START, end=END):
    metrics = by_header(xls_sheet(files["content"], "Metrics"), 1)
    # The 9 Nov 2026 content export covers 30 days while its other files cover 15: check all its days, keep the export's range
    check_days("Company content sheet", [iso(r["Date"]) for r in metrics], files.get("content_start", start), end)
    metrics = [r for r in metrics if iso(r["Date"]) >= start]
    daily = []
    for r in metrics:
        row = {"date": iso(r["Date"])}
        for key, name in (("seen", "Impressions"), ("clicks", "Clicks"), ("reactions", "Reactions"), ("comments", "Comments")):
            unpaid, paid, total = (int(r[f"{name} ({k})"]) for k in ("organic", "sponsored", "total"))
            if unpaid + paid != total:
                stop(f"{name} on {row['date']}: unpaid {unpaid} + paid {paid} isn't LinkedIn's total {total}.")
            row.update({f"{key}_unpaid": unpaid, f"{key}_paid": paid, f"{key}_total": total})
        daily.append(row)

    posts = []
    for r in by_header(xls_sheet(files["content"], "All posts"), 1):
        title = " ".join(r["Post title"].split())
        posts.append({
            "title": title[:100] + ("..." if len(title) > 100 else ""),
            "link": r["Post link"], "created": iso(r["Created date"]),   # who posted it is left out: the page is public
            "paid": r["Post type"] != "Organic", "video": r["Content Type"] == "Video",
            "seen": int(r["Impressions"]), "clicks": int(r["Clicks"]),
            "likes": int(r["Likes"]), "comments": int(r["Comments"]),
            "words": word_index(r["Post title"]),   # for Look up: whole post, scrambled
        })

    followers = by_header(xls_sheet(files["followers"], "New followers"), 0)
    check_days("Company followers sheet", [iso(r["Date"]) for r in followers], start, end)
    followers_daily = []
    for r in followers:
        parts = int(r["Sponsored followers"]) + int(r["Organic followers"]) + int(r["Auto-invited followers"])
        if parts != int(r["Total followers"]):
            stop(f"New followers on {r['Date']} don't add up.")
        followers_daily.append({"date": iso(r["Date"]), "gained": int(r["Total followers"])})

    breakdowns = {}
    for sheet, key in (("Job function", "job_function"), ("Seniority", "seniority"), ("Location", "location"),
                       ("Industry", "industry"), ("Company size", "company_size")):
        rows = by_header(xls_sheet(files["followers"], sheet), 0)
        rows = sorted(({"name": r[sheet], "followers": int(r["Total followers"])} for r in rows), key=lambda x: -x["followers"])
        breakdowns[key] = {"label": sheet, "adds_up_to": sum(r["followers"] for r in rows), "top": rows[:10]}

    visitors = by_header(xls_sheet(files["visitors"], "Visitor metrics"), 0)
    check_days("Company visitors sheet", [iso(r["Date"]) for r in visitors], start, end)
    visitors_daily = [{
        "date": iso(r["Date"]), "views_total": int(r["Total page views (total)"]),
        "views_overview": int(r["Overview page views (total)"]), "views_jobs": int(r["Jobs page views (total)"]),
    } for r in visitors]
    if any(int(r["Life page views (total)"]) for r in visitors):
        stop("Life page views are no longer 0. Check with Purav before showing or hiding them.")

    posts = [p for p in posts if p["created"] >= start] if files.get("content_start") else posts   # earlier exports hold the rest
    if any(not start <= p["created"] <= end for p in posts):
        stop(f"The company post list has posts created outside {start} to {end}.")
    return {
        "source": "LinkedIn export, Opsera company page",
        "dates_note": "LinkedIn gives these dates in UTC",
        "start_date": start, "end_date": end,
        "daily": daily, "posts": posts, "followers_daily": followers_daily,
        "breakdowns": breakdowns, "visitors_daily": visitors_daily,
    }


def post_name(url):
    slug = url.rstrip("/").split("/")[-1]
    slug = re.sub(r"-(share|ugcPost|activity)-\d+.*$", "", slug.split("_", 1)[-1])
    return slug.replace("-", " ").strip().capitalize()


def us(d):
    y, m, dd = (int(x) for x in d.split("-"))
    return f"{m}/{dd}/{y}"


def kumar(name=KUMAR, start=START, end=END):
    wb = openpyxl.load_workbook(SRC / name, read_only=True, data_only=True)
    sheet = lambda name: [list(r) for r in wb[name].iter_rows(values_only=True) if any(c not in (None, "") for c in r)]

    disc = {r[0]: r[1] for r in sheet("DISCOVERY")}
    if disc.get("Overall Performance") != f"{us(start)} - {us(end)}":
        stop(f"{name} covers {disc.get('Overall Performance')}, not {start} to {end}.")
    seen, reached = int(disc["Impressions"]), int(disc["Members reached"])

    eng = sheet("ENGAGEMENT")
    daily = [{"date": iso(r[0]), "seen": int(r[1]), "engagements": int(r[2])} for r in eng[1:]]
    check_days("Kumar's engagement sheet", [r["date"] for r in daily], start, end)
    if sum(r["seen"] for r in daily) != seen:
        stop(f"Kumar's daily times seen add up to {sum(r['seen'] for r in daily)}, but the summary says {seen}.")

    fol = sheet("FOLLOWERS")
    m = re.match(r"Total followers on (\S+)", fol[0][0])
    if not m or iso(m.group(1)) != end:
        stop(f"Kumar's follower total isn't for {end}: '{fol[0][0]}'.")
    followers_daily = [{"date": iso(r[0]), "gained": int(r[1])} for r in fol[2:]]
    check_days("Kumar's followers sheet", [r["date"] for r in followers_daily], start, end)

    top = sheet("TOP POSTS")[2:]
    by_eng = [{"name": post_name(r[0]), "link": r[0], "published": iso(r[1]), "engagements": int(r[2])} for r in top if r[0]]
    by_seen = [{"name": post_name(r[4]), "link": r[4], "published": iso(r[5]), "seen": int(r[6])} for r in top if len(r) > 6 and r[4]]

    # Each recent post with "Visits to links", the clicks on the link in the post (exports from 24 Nov 2026 have this sheet column)
    recent = []
    if "MOST RECENT POSTS" in wb.sheetnames:
        rows = sheet("MOST RECENT POSTS")
        head = rows[0] if rows else []
        col = {h: i for i, h in enumerate(head)}
        for r in rows[1:]:
            if not r[0]:
                continue
            visits = r[col["Visits to links"]] if "Visits to links" in col and col["Visits to links"] < len(r) else None
            recent.append({"name": post_name(r[0]), "link": r[0], "published": iso(r[1]), "type": r[col.get("Post type", 2)],
                           "seen": int(r[col["Impressions"]]) if r[col.get("Impressions", 3)] not in (None, "") else None,
                           "link_visits": int(visits) if visits not in (None, "") else None})

    return {
        "recent_posts": recent,
        "source": "LinkedIn export, Kumar Chivukula's profile",
        "start_date": start, "end_date": end,
        "seen": seen, "reached": reached, "total_followers": int(fol[0][1]), "total_followers_date": end,
        "daily": daily, "followers_daily": followers_daily,
        "top_by_engagements": by_eng, "top_by_seen": by_seen,
    }


def main():
    oct_files = {key: f"AggregateAnalytics_Kumar Chivukula_{a}_{b}.xlsx" for key, _, a, b in KUMAR_OCTOBER}
    missing = [n for n in [*COMPANY.values(), *COMPANY_OCTOBER.values(), *COMPANY_LATE.values(), *COMPANY_NOV.values(), *(v for k, v in COMPANY_NOV2.items() if k != "content_start"), *COMPANY_NOV3.values(), *COMPANY_NOV4.values(), *COMPANY_DEC.values(), *COMPANY_DEC2.values(), *COMPANY_DEC3.values(), *COMPANY_DEC4.values(), KUMAR, *oct_files.values()]
               if not (SRC / n).exists()]
    if missing:
        stop(f"Can't find these in {SRC}: {missing}")
    october = []
    for key, label, a, b in KUMAR_OCTOBER:
        period = {"key": key, "label": label, **kumar(oct_files[key], a, b)}
        period["still_counting"] = [b] if exported_on(oct_files[key]) <= b else []
        october.append(period)

    # The company page: July to September, then 1 to 20 Oct, 11 to 25 Oct and 18 Oct to 1 Nov joined into one run of
    # days, each newer export winning where they overlap
    q3 = company()
    exports = [company(COMPANY_OCTOBER, *COMPANY_OCTOBER_RANGE), company(COMPANY_LATE, *COMPANY_LATE_RANGE), company(COMPANY_NOV, *COMPANY_NOV_RANGE),
               company(COMPANY_NOV2, *COMPANY_NOV2_RANGE), company(COMPANY_NOV3, *COMPANY_NOV3_RANGE),
               company(COMPANY_NOV4, *COMPANY_NOV4_RANGE), company(COMPANY_DEC, *COMPANY_DEC_RANGE),
               company(COMPANY_DEC2, *COMPANY_DEC2_RANGE), company(COMPANY_DEC3, *COMPANY_DEC3_RANGE), company(COMPANY_DEC4, *COMPANY_DEC4_RANGE)]
    latest_co = exports[-1]
    co = {**q3, "end_date": latest_co["end_date"], "breakdowns": latest_co["breakdowns"], "breakdowns_as_of": EXPORTED_ON["company"]}
    for key in ("daily", "followers_daily", "visitors_daily"):
        run = exports[0][key]
        for older, newer in zip(exports, exports[1:]):
            older_end = dt.date.fromisoformat(older["end_date"])
            unsure = {(older_end - dt.timedelta(days=i)).isoformat() for i in range(COMPANY_DELAY_DAYS)}
            run = join(f"Company {key}", run, newer[key], "date", unsure)
        co[key] = q3[key] + run
        check_days(f"Company joined {key}", [r["date"] for r in co[key]], START, latest_co["end_date"])
    posts = q3["posts"]
    for e in exports:   # a newer export has the up-to-date counts for posts in both
        newer_posts = {p["link"] for p in e["posts"]}
        posts = [p for p in posts if p["link"] not in newer_posts] + e["posts"]
    co["posts"] = posts

    # Kumar: July to September, then 1 to 22 Oct and 21 to 27 Oct joined into one run of days
    # then 22 Oct to 18 Nov (exported 18 Nov 2026) carries the run on, each newer export winning where they overlap
    by = {p["key"]: p for p in october}
    latest = by["dec4_14d"]
    k = kumar()
    k_daily, k_followers = by["oct"]["daily"], by["oct"]["followers_daily"]
    for older, newer in ((by["oct"], by["7d"]), (by["7d"], by["nov"]), (by["nov"], by["nov2_14d"]), (by["nov2_14d"], by["dec14d"]), (by["dec14d"], by["dec2_7d"]), (by["dec2_7d"], by["dec3_7d"]), (by["dec3_7d"], by["dec4_14d"])):
        frm = KUMAR_RUN_FROM.get(newer["key"])
        if frm:
            newer = {**newer, "daily": [r for r in newer["daily"] if r["date"] >= frm], "followers_daily": [r for r in newer["followers_daily"] if r["date"] >= frm]}
        k_daily = join("Kumar's days", k_daily, newer["daily"], "date", set(older["still_counting"]))
        k_followers = join("Kumar's followers", k_followers, newer["followers_daily"], "date", set(older["still_counting"]))
    k_daily, k_followers = k["daily"] + k_daily, k["followers_daily"] + k_followers
    check_days("Kumar's joined days", [r["date"] for r in k_daily], START, latest["end_date"])
    still = sorted({d for p in october for d in p["still_counting"]})
    out = {"start_date": START, "end_date": END, "company": co, "kumar": k,
           "kumar_october": {"periods": october, "still_counting": still},
           "kumar_all": {"start_date": START, "end_date": latest["end_date"], "daily": k_daily, "followers_daily": k_followers,
                         "still_counting": latest["still_counting"]}}
    OUT.write_text(json.dumps(out, indent=1))
    c, k = out["company"], out["kumar"]
    print(f"Company: seen {sum(r['seen_total'] for r in c['daily'])}, posts {len(c['posts'])}, "
          f"followers gained {sum(r['gained'] for r in c['followers_daily'])}")
    print(f"Kumar: seen {k['seen']}, reached {k['reached']}, engagements {sum(r['engagements'] for r in k['daily'])}, "
          f"followers gained {sum(r['gained'] for r in k['followers_daily'])}, total {k['total_followers']}")
    for o in out["kumar_october"]["periods"]:
        print(f"Kumar {o['label']} ({o['start_date']} to {o['end_date']}): seen {o['seen']}, reached {o['reached']}, "
              f"engagements {sum(r['engagements'] for r in o['daily'])}, followers gained {sum(r['gained'] for r in o['followers_daily'])}")


if __name__ == "__main__":
    main()
