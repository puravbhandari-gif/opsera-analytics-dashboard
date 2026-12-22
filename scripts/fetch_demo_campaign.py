"""Demo requests, one source everywhere (Purav, 16 Dec 2026): the people added to the Salesforce campaign DG-Demo Requests,
as synced to HubSpot. The same pull and the same rules as the Tuesday #demand-gen-team post (scripts/post_demand_gen.py),
saved as counts per day in data/demo_campaign.json for the weekly numbers post, the Leads tab and the exec card.

- Each person counts once, on the day they were added to the campaign (HubSpot's added_to_campaign).
- The split and meetings use each person's HubSpot contact, as in the Tuesday post. A person with no HubSpot contact
  counts as a request in the "no_contact" group, so the groups always add up to the requests.
- Counts only: no names, emails or companies, also not in the run log, which is public.
- Needs HUBSPOT_TOKEN. If HubSpot doesn't answer, nothing is written and the last file stays.
"""
import collections
import datetime as dt
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import post_demand_gen as p   # noqa: E402

OUT = Path(__file__).resolve().parent.parent / "data" / "demo_campaign.json"
SINCE = dt.date(2025, 1, 1)   # earlier than the campaign's first member, so every member is pulled
GROUPS = ["sales-ready", "hot", "mid-quality", "qualified", "open", "not now", "disqualified", "no contact"]
KEY = {g: g.replace("-", "_").replace(" ", "_") for g in GROUPS}


def stop(msg):
    print(f"Demo requests not updated: {msg}", file=sys.stderr)
    sys.exit(1)


# "How did you hear about us?" (Purav, 22 Dec 2026): the second form shown after the demo form (HubSpot form
# 9660f0d1-6b6b-4a9d-b50b-e4b788ac76af, live since 24 Nov 2026) saves the answer on the contact. Counts only: no names,
# emails or companies in the file. Each answer is dated by when the form set it (Pacific time); internal and test contacts
# are left out, the same rule as demo requests. If HubSpot can't answer, the last counts stay.
HEARD_PROP = "how_did_you_learn_about_us"
HEARD_FROM = "2026-11-24"
HEARD_OPTIONS = ["AI Assistant (e.g. ChatGPT, Perplexity, Gemini)", "Classic Search Engine (e.g. Google, Bing, Yahoo)",
                 "Digital Ad (e.g. Google Ads, LinkedIn Ads)", "Review Site or Directory (e.g. G2, Capterra)",
                 "Online Community (e.g., Slack, Reddit)", "Opsera Email", "Colleague or Peer Referral",
                 "Industry Newsletter or Blog", "Event or Conference", "Other"]


def heard_about(s, first, contacts):
    rows = p.search(s, "contacts", [{"propertyName": HEARD_PROP, "operator": "HAS_PROPERTY"}], ["email", "hs_lead_status", HEARD_PROP, "hs_object_id"])
    answers, answered = [], set()
    for c in rows:
        email = (c.get("email") or "").lower()
        if p.internal(email, c):
            continue
        r = s.get(f"{p.API}/crm/v3/objects/contacts/{c['hs_object_id']}", params={"propertiesWithHistory": HEARD_PROP}, timeout=60)
        hist = (r.json().get("propertiesWithHistory") or {}).get(HEARD_PROP) or [] if r.status_code == 200 else []
        if not hist:
            continue
        when = dt.datetime.fromisoformat(hist[0]["timestamp"].replace("Z", "+00:00")).astimezone(p.PACIFIC).date().isoformat()
        if when < HEARD_FROM:
            continue
        answers.append({"date": when, "answer": c[HEARD_PROP], "demo_request": email in first})
        answered.add(email)
    reqs = collections.Counter()
    ans = collections.Counter()
    for e, day in first.items():
        if day >= HEARD_FROM:
            reqs[day] += 1
            ans[day] += e in answered
    unknown = sorted({a["answer"] for a in answers} - set(HEARD_OPTIONS))
    return {"form": "Second form after the demo form, live since 24 Nov 2026", "from": HEARD_FROM,
            "options": HEARD_OPTIONS + unknown,
            "answers": sorted(answers, key=lambda a: (a["date"], a["answer"])),
            "requests": [{"date": d, "requests": reqs[d], "answered": ans[d]} for d in sorted(reqs)]}


def main():
    s = p.hubspot()
    members = p.search(s, p.MEMBERS, [{"propertyName": "campaignid", "operator": "EQ", "value": p.DEMO_CAMPAIGN},
                                      {"propertyName": "added_to_campaign", "operator": "GTE",
                                       "value": str(int(dt.datetime.combine(SINCE, dt.time(), dt.timezone.utc).timestamp() * 1000))}],
                       ["added_to_campaign", "email", "campaignid"])
    if any((m.get("campaignid") or "")[:15] != p.DEMO_CAMPAIGN[:15] for m in members):
        stop("HubSpot returned members of another campaign.")
    today = dt.datetime.now(p.PACIFIC).date()
    end = (today - dt.timedelta(days=1)).isoformat()   # the last whole day
    first = p.requests_in(members, SINCE.isoformat(), end)   # email -> the day they were added, once each
    if not first:
        stop("HubSpot returned no members.")
    emails = sorted(first)
    contacts = {}
    for i in range(0, len(emails), 100):
        for c in p.search(s, "contacts", [{"propertyName": "email", "operator": "IN", "values": emails[i:i + 100]}], p.CONTACT_PROPS):
            contacts[(c.get("email") or "").lower()] = c
    left_out = len(first)
    first = p.drop_internal(first, contacts)   # internal tests never count (Purav, 21 Dec 2026)
    left_out -= len(first)
    days = collections.defaultdict(lambda: collections.Counter())
    for e, day in first.items():
        c = contacts.get(e)
        g = p.group(c) if c else "no contact"
        days[day]["requests"] += 1
        days[day][KEY[g]] += 1
        days[day]["meetings"] += 1 if c and p.met(c, day) else 0
    daily = []
    for day in sorted(days):
        row = {"date": day, "requests": days[day]["requests"], **{KEY[g]: days[day][KEY[g]] for g in GROUPS}, "meetings": days[day]["meetings"]}
        if sum(row[KEY[g]] for g in GROUPS) != row["requests"]:
            stop(f"the groups don't add up to the requests on {day}.")
        daily.append(row)
    total = sum(r["requests"] for r in daily)
    if total != len(first):
        stop("the days don't add up to the people.")
    try:
        heard = heard_about(s, first, contacts)
    except Exception as e:   # keep last week's counts rather than drop the card
        print(f"How did you hear about us: not updated ({str(e)[:150]})")
        heard = json.loads(OUT.read_text()).get("heard_about") if OUT.exists() else None
    OUT.write_text(json.dumps({
        "source": "Salesforce campaign DG-Demo Requests as synced to HubSpot: people added to the campaign, each once, "
                  "by the day they were added; split and meetings from each person's HubSpot contact; internal tests left out",
        "pulled_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "start_date": daily[0]["date"], "end_date": end, "daily": daily, "heard_about": heard}, indent=1) + "\n")
    print(f"Internal tests left out: {left_out}.")
    print(f"Demo requests: {total} people from {daily[0]['date']} to {end}, {sum(1 for e in first if e not in contacts)} without a HubSpot contact.")


if __name__ == "__main__":
    main()
