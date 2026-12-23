"""Email newsletter readers per send (Purav, 23 Dec 2026), from HubSpot's email events, with Yusra's definitions. Written to
data/newsletter_readers.json: counts only, no name, email or company. Runs with the Monday update.

- Real readers: unique people who clicked a link in the email, minus scanner clicks, Opsera staff, students and personal
  addresses with no company (see employer()).
- Scanner clicks: clicks HubSpot flags as bots, clicks in the burst right after delivery (within BURST_MINUTES of that
  person's own delivery) and many clicks from the same company within the same minute (MANY_PEOPLE, MANY_ONE), or one person
  clicking through every link for minutes on end (DRIP). HubSpot's flagged clicks count towards "many". Where a company or
  address has hundreds of scanner clicks (HEAVY), its stray clicks within STRAY_HOURS of them don't count either.
- Engaged companies: unique companies with at least 1 real reader. The north star.
- Director+: Director, Head of, VP, C-level or Founder in the reader's HubSpot job title.
- CTA clicks: real readers who clicked the demo link, and who clicked a gated offer, kept apart.
- Repeat companies: companies engaged in 2 or more sends in the same calendar quarter.
- Open rate: people who opened, bots and Opsera out, out of delivered. Unsubscribe and hard bounce rates: out of delivered,
  as on Yusra's scorecard.
Run: HUBSPOT_TOKEN=... python scripts/fetch_newsletter_readers.py
"""
import collections
import datetime as dt
import json
import os
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).resolve().parent))
import post_demand_gen as p   # noqa: E402  (HubSpot sign-in, the internal-test rule)
from privacy import customer_pattern   # noqa: E402

OUT = Path(__file__).resolve().parent.parent / "data" / "newsletter_readers.json"
SINCE = "2026-11-19"
MIN_DELIVERED = 1000   # the small resends to staff, investors and advisors aren't newsletter sends
NEWSLETTER = re.compile(r"newsletter", re.I)
BURST_MINUTES = 5
MANY_PEOPLE = 2   # people at one company clicking within the same 60 seconds: coworkers don't do that, mail scanners do
MANY_ONE = 5      # clicks within 60 seconds by one person: fewer can be someone opening a few links
DRIP = (10, 10)   # 10 or more clicks by one person with under 10 minutes between each: a scanner working through every link slowly
EASTERN = ZoneInfo("America/New_York")
PERSONAL = re.compile(r"^([a-z0-9]*mail|googlemail|yahoo|ymail|rocketmail|hotmail|outlook|live|msn|aol|icloud|me|mac|proton|protonmail|pm|gmx|mail|zoho|"
                      r"earthlink|comcast|verizon|att|sbcglobal|bellsouth|cox|charter|rediffmail|qq|163|126|naver|hanmail|yandex|web|t-online|"
                      r"libero|orange|free|wanadoo|btinternet|sky|optonline|fastmail|hey|duck|optusnet|bigpond|iinet|tpg|xtra|shaw|rogers|sympatico|telus|"
                      r"videotron|frontier|frontiernet|windstream|centurylink|juno|netzero|virginmedia|ntlworld|talktalk|blueyonder|tiscali|"
                      r"virgilio|alice|laposte|sfr|terra|uol|bol|sina|sohu|foxmail|daum|nate|seznam|wp|o2|freenet|arcor|bluewin|ziggo|kpnmail|"
                      r"telenet|skynet|tutanota|hushmail|inbox|email|usa|mailinator)\.[a-z.]+$", re.I)
STUDENT = re.compile(r"\b(student|undergraduate|graduate assistant|intern)\b", re.I)
DIRECTOR = re.compile(r"\b(director|head of|vp|svp|evp|avp|vice president|chief|c[a-z]{1,2}o|ciso|founder|co-?founder|president)\b", re.I)
NOT_READING = re.compile(r"unsubscribe|preferences|/hs/manage|hs-email|subscription", re.I)
DEMO = re.compile(r"^/demo/?$", re.I)
GATED = re.compile(r"^/(resources/(report|white-papers|whitepapers|ebooks|guides)/|gartner-symposium/free-modernization)|early-access", re.I)
NAMES = customer_pattern()
# Q1 2027 targets from Yusra's "Newsletter Master" page (Purav, 23 Dec 2026). "min": at least, "max": under.
HEAVY = 200       # scanner clicks on one send from one company (or one personal address): "hundreds"
STRAY_HOURS = 4   # a click this close to one of those scanner clicks is a stray, not a reader (Purav, 23 Dec 2026). On the 3
                  # baseline sends the strays sat within 2.4 hours; the one kept click was 6.5 hours clear
GOALS = {"period": "Q1 2027", "engaged_companies": {"min": 20}, "real_readers": {"min": 20}, "real_reader_click_rate_pct": {"min": 0.10},
         "director_plus": {"min": 8}, "repeat_companies": {"min": 10}, "cta_any": {"min": 3}, "open_rate_pct": {"min": 5},
         "unsubscribe_rate_pct": {"max": 0.20}, "hard_bounce_rate_pct": {"max": 0.5}}
# The hand count for the 3 baseline sends, from the same page: real readers, engaged companies, Director+
HAND_COUNT = {"2026-11-19": [15, 15, 6], "2026-12-03": [13, 13, 6], "2026-12-16": [17, 17, 5]}


def get(s, path, params=None):
    for wait in (1, 2, 4, 8, 16, 0):
        r = s.get(f"{p.API}{path}", params=params, timeout=60)
        if r.status_code not in (429, 502, 503) or not wait:
            break
        time.sleep(wait)
    if r.status_code != 200:
        p.stop(f"HubSpot answered {r.status_code} for {path.split('?')[0]}.")
    return r.json()


def events(s, campaign, kind, **extra):
    rows, offset = [], None
    while True:
        j = get(s, "/email/public/v1/events", {"campaignId": campaign, "eventType": kind, "limit": 1000, **extra, **({"offset": offset} if offset else {})})
        rows += j.get("events", [])
        if not j.get("hasMore"):
            return rows
        offset = j["offset"]


def newsletters(s):
    out, after = [], None
    while True:
        j = get(s, "/marketing/v3/emails", {"limit": 100, "includeStats": "true", "sort": "-publishDate", **({"after": after} if after else {})})
        rows = j.get("results", [])
        for e in rows:
            c = (e.get("stats") or {}).get("counters") or {}
            if NEWSLETTER.search(e.get("name") or "") and (e.get("publishDate") or "") >= SINCE and c.get("delivered", 0) >= MIN_DELIVERED:
                out.append({"id": e["id"], "campaign": e.get("primaryEmailCampaignId"), "subject": e.get("subject") or "", "counters": c,
                            "sent": dt.datetime.fromisoformat(e["publishDate"].replace("Z", "+00:00"))})
        after = (j.get("paging") or {}).get("next", {}).get("after")
        if not after or (rows and all((e.get("publishDate") or "") < SINCE for e in rows)):
            return sorted(out, key=lambda x: x["sent"])


def people(s, emails):
    """email -> the contact fields the rules need."""
    out, emails = {}, sorted(emails)
    for i in range(0, len(emails), 100):
        for c in p.search(s, "contacts", [{"propertyName": "email", "operator": "IN", "values": emails[i:i + 100]}],
                          ["email", "firstname", "lastname", "jobtitle", "company", "associatedcompanyid", "hs_lead_status"]):
            out[(c.get("email") or "").lower()] = c
    return out


NO_COMPANY = re.compile(r"\s*(n/?a|none|unknown|self|myself|self[- ]employed|freelance(r)?|independent|personal|-*)\s*", re.I)


def personal(a, c):
    """A personal address: a mail or internet provider's, or a domain with the person's own name in it and no company in
    HubSpot ("Self" and the like count as no company)."""
    host = a.rsplit("@", 1)[-1]
    if PERSONAL.match(host):
        return True
    company = (c.get("company") or "").strip()
    if not NO_COMPANY.fullmatch(company) or (not company and c.get("associatedcompanyid")):
        return False
    names = {(c.get(k) or "").strip().lower().replace(" ", "") for k in ("firstname", "lastname")}
    return any(len(n) > 2 and n in host.split(".")[0].lower() for n in names)


def employer(c):
    """The company behind a personal address (Yusra's rule in full, Purav, 23 Dec 2026). HubSpot fills in a guess for many of
    these, so a company counts only with a job title next to it, and never when it's just a web address or the mail provider."""
    name = (c.get("company") or "").strip()
    guess = NO_COMPANY.fullmatch(name) or re.fullmatch(r"[\w-]+(\.[\w-]+)*\.[a-z]{2,}", name, re.I) or PERSONAL.match(f"{name}.com")
    return "" if guess or not (c.get("jobtitle") or "").strip() else name


def company_keys(a, c):
    """What ties a reader to a company: the work email's domain and the company name on the contact. HubSpot's own company link
    isn't used: it puts some people at the wrong company and splits one company with 2 domains in two."""
    name = employer(c) if personal(a, c) else (c.get("company") or "")
    name = "" if NO_COMPANY.fullmatch(name.strip()) else re.sub(r"[^a-z0-9]", "", re.sub(r"\b(inc|llc|ltd|limited|plc|corp|corporation|co|company|ag|gmbh|group)\b", "", name.lower()))
    return {k for k in ("" if personal(a, c) else "@" + a.rsplit("@", 1)[-1], name) if k}


def same_companies(people_keys):
    """A label per reader: 2 readers share one when their keys meet, directly or through another reader."""
    parent = {}

    def root(k):
        while parent.setdefault(k, k) != k:
            k = parent[k]
        return k
    for keys in people_keys:
        first, *rest = sorted(keys)
        for k in rest:
            parent[root(k)] = root(first)
    return [root(sorted(keys)[0]) for keys in people_keys]


def link(url):
    """A link without its tags: the path on opsera.ai, else the host. Customer names become "a customer"."""
    u = urlsplit(url or "")
    host = u.netloc.lower().replace("www.", "")
    path = u.path.rstrip("/") or "/"
    if host == "opsera.io" and path == "/":
        return "/"   # opsera.io sends people to the opsera.ai homepage
    return NAMES.sub("a customer", path if host.endswith("opsera.ai") else host + ("" if path == "/" else path))


def count_send(s, x):
    with ThreadPoolExecutor(2) as ex:
        clicks, opens = ex.map(lambda k: events(s, x["campaign"], k), ("CLICK", "OPEN"))
    low = lambda e: (e.get("recipient") or "").lower()
    domain = lambda a: a.rsplit("@", 1)[-1]
    clicks = [e for e in clicks if not NOT_READING.search(e.get("url") or "")]
    # clicks per company and minute, HubSpot's flagged ones included: a scanner opens many links, or many people's emails, at once
    group = lambda a: domain(a) if not PERSONAL.match(domain(a)) else a
    by_group = collections.defaultdict(list)
    for e in clicks:
        by_group[group(low(e))].append((e["created"], low(e)))
    for v in by_group.values():
        v.sort()

    by_person = {}
    for v in by_group.values():
        for row in v:
            by_person.setdefault(row[1], []).append(row)

    # a slow drip is dropped whole, so its last few clicks don't pass as a reader
    drips = collections.defaultdict(set)
    for a, rows_ in by_person.items():
        run = []
        for c_ in rows_ + [None]:
            if c_ and (not run or c_[0] - run[-1] < DRIP[1] * 60000):
                run.append(c_[0])
                continue
            if len(run) >= DRIP[0]:
                drips[a].update(run)
            run = [c_[0]] if c_ else []

    def windows(rows, t0, span):
        """Every run of clicks inside `span` ms that includes the click at t0."""
        near = [x for x in rows if abs(x[0] - t0) < span]
        return [[x for x in near if start <= x[0] < start + span] for start in {x[0] for x in near if x[0] <= t0}]

    def scanner(e):
        """One of many clicks from the same company within the same minute (any 60 seconds), or part of a slow drip."""
        t0, mine = e["created"], by_person[low(e)]
        return (any(len({x[1] for x in w}) >= MANY_PEOPLE for w in windows(by_group[group(low(e))], t0, 60000))
                or any(len(w) >= MANY_ONE for w in windows(mine, t0, 60000))
                or t0 in drips[low(e)])
    # where a mail scanner made hundreds of clicks, the odd one that slips past the rules above is a stray too. A click well
    # clear of the scanner (STRAY_HOURS) still counts: that's the person coming back to the email.
    bot_times = collections.defaultdict(list)
    for e in clicks:
        if e.get("filteredEvent"):
            bot_times[group(low(e))].append(e["created"])

    def scanner_gap(e):
        """Hours to the nearest scanner click at this company, or None when it has fewer than HEAVY of them."""
        times = bot_times[group(low(e))]
        return min(abs(x - e["created"]) for x in times) / 3600000 if len(times) >= HEAVY else None

    def stray(e):
        gap = scanner_gap(e)
        return gap is not None and gap < STRAY_HOURS

    human = [e for e in clicks if not e.get("filteredEvent")]
    who = people(s, {low(e) for e in human})
    delivered = {}
    for a in sorted({low(e) for e in human}):
        d = events(s, x["campaign"], "DELIVERED", recipient=a)
        if d:
            delivered[a] = min(e["created"] for e in d)
    readers, rows, why = {}, [], collections.Counter()
    for a in sorted({low(e) for e in human}):
        mine, c = sorted((e for e in human if low(e) == a), key=lambda e: e["created"]), who.get(a, {})
        since = lambda e: (e["created"] - delivered.get(a, int(x["sent"].timestamp() * 1000))) / 60000
        passed = [e for e in mine if since(e) >= BURST_MINUTES and not scanner(e)]
        real = [e for e in passed if not stray(e)]
        if p.internal(a, c):
            reason = "opsera"
        elif passed and not real:
            reason = "stray click next to a scanner"
        elif not real:
            reason = "burst after delivery" if any(since(e) < BURST_MINUTES for e in mine) else "many in one minute"
        elif STUDENT.search(c.get("jobtitle") or ""):
            reason = "student"
        elif personal(a, c) and not employer(c):
            reason = "personal, no company"
        else:
            reason = "real"
            readers[a] = {"company": company_keys(a, c), "director": bool(DIRECTOR.search(c.get("jobtitle") or "")), "links": {link(e["url"]) for e in real}}
        why[reason] += 1
        first, et = (real or passed or mine)[0], lambda e: dt.datetime.fromtimestamp(e["created"] / 1000, EASTERN).strftime("%d%b %H:%M")
        g = by_group[group(a)]
        rows.append((reason, round(since(first), 1), "/".join(dict.fromkeys(et(e) for e in (real or mine))), f"co{sorted(by_group).index(group(a))}",
                     f"clicks {len(g)} by {len({x[1] for x in g})}, bots {len(bot_times[group(a)])}, gaps {[round(scanner_gap(e), 1) for e in passed if scanner_gap(e) is not None]}", "D+" if DIRECTOR.search(c.get("jobtitle") or "") else "", "personal" if personal(a, c) else "", "" if (c.get("company") or c.get("associatedcompanyid")) else "NO COMPANY",
                     "no contact" if not c else "", sorted({link(e["url"]) for e in (real or mine)})[:3]))
    opened = {low(e) for e in opens if not e.get("filteredEvent")}
    opened = {a for a in opened if domain(a) not in p.INTERNAL_DOMAINS}
    c = x["counters"]
    d = c["delivered"]
    links = collections.Counter(k for r in readers.values() for k in r["links"])
    rate = lambda n: round(n / d * 100, 3)
    send = {"date": x["sent"].astimezone(p.PACIFIC).date().isoformat(), "subject": x["subject"], "delivered": d,
            "engaged_companies": None, "real_readers": len(readers), "real_reader_click_rate_pct": rate(len(readers)),
            "director_plus": sum(r["director"] for r in readers.values()),
            "cta_demo": sum(any(DEMO.search(k) for k in r["links"]) for r in readers.values()),
            "cta_gated": sum(any(GATED.search(k) for k in r["links"]) for r in readers.values()),
            "cta_any": sum(any(DEMO.search(k) or GATED.search(k) for k in r["links"]) for r in readers.values()),
            "top_content": [[k, n] for k, n in sorted(links.items(), key=lambda kv: (-kv[1], kv[0]))],
            "open_rate_pct": rate(len(opened)), "unsubscribe_rate_pct": rate(c.get("unsubscribed", 0)), "hard_bounce_rate_pct": rate(c.get("hardbounced", 0)),
            "left_out": {k: v for k, v in sorted(why.items()) if k != "real"}, "clicked_hubspot": len(who.keys() | {low(e) for e in human})}
    return send, [r["company"] for r in readers.values()], rows


def quarter(d):
    return f"Q{(int(d[5:7]) - 1) // 3 + 1} {d[:4]}"


def main():
    s = p.hubspot()
    sends = newsletters(s)
    if not sends:
        p.stop("no newsletter sends found in HubSpot.")
    with ThreadPoolExecutor(3) as ex:
        done = list(ex.map(lambda x: count_send(s, x), sends))
    labels = iter(same_companies([keys for _, readers, _ in done for keys in readers]))   # across every send, so repeats match
    done = [(d, {next(labels) for _ in readers}, rows) for d, readers, rows in done]
    for d, cos, _ in done:
        d["engaged_companies"] = len(cos)
    repeat = {}
    for q in sorted({quarter(d["date"]) for d, _, _ in done}):
        n = collections.Counter(co for d, cos, _ in done if quarter(d["date"]) == q for co in cos)
        repeat[q] = {"sends": sum(quarter(d["date"]) == q for d, _, _ in done), "repeat_companies": sum(v >= 2 for v in n.values())}
    OUT.write_text(json.dumps({
        "source": "HubSpot email events (clicks, opens, deliveries), contacts and send totals", "pulled_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "rules": {"burst_minutes": BURST_MINUTES, "people_in_a_minute": MANY_PEOPLE, "one_person_in_a_minute": MANY_ONE, "drip": DRIP, "heavy_scanner_clicks": HEAVY, "stray_hours": STRAY_HOURS}, "goals": GOALS, "sends": [{**d, "hand_count": HAND_COUNT.get(d["date"])} for d, _, _ in done], "repeat_by_quarter": repeat}, indent=1) + "\n")
    for d, _, rows in done:
        print({k: v for k, v in d.items() if k not in ("subject", "top_content")})
        if os.environ.get("CHECK_ROWS"):   # anonymous: why, minutes after delivery, time (ET), clicks that minute, links
            for r in sorted(rows, key=lambda r: (r[0] != "real", r[0], r[1])):
                print("  ", *r)
    print("Repeat companies:", repeat)


if __name__ == "__main__":
    main()
