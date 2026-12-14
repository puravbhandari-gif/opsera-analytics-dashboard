"""Each morning, post one Slack line in #core-marketing-team for every new blog, resource page or YouTube video (agreed with
Purav, 18 Nov 2026). Blogs and resource pages come from Contentful, videos from the channel's public YouTube feed, never
from the sitemap (it can run a day behind).

Needs CONTENTFUL_DELIVERY_TOKEN (a read-only Content Delivery API token) and SLACK_WEBHOOK_URL (the same webhook as the
weekly post). Run with --dry-run to print the lines instead of posting them.

- "New" means not in data/publish_alerts_seen.json. The first run only records what's already live and posts nothing.
- A piece counts once its page opens on opsera.ai. A Contentful entry whose page isn't live yet waits for the next run.
- More than 10 new pieces at once looks like an import, not a launch day, so nothing is posted and the run says so.
  Only pieces dated more than 14 days ago count towards that (an import brings old pieces with their old dates). A launch
  day of fresh pieces goes through, at most 5 lines a run (Purav, 14 Dec 2026: the 9 Dec Flutter launch of 9 posts and
  9 videos tripped the old count and stopped the alert for 5 days).
- No emojis. The webhook address is never printed.
- --catch-up (asked for by Purav each time, by hand): every new live piece goes out in one message, then counts as posted.
  Used once on 14 Dec 2026 for the pieces the alert missed from 10 to 14 Dec.
- Format (Purav, 14 Dec 2026), daily and catch-up: one message with a bold heading, "New on opsera.ai" ("New on opsera.ai,
  9\u201314 Dec" for a catch-up), then a section per kind that has pieces (Blog posts, Resource pages, YouTube videos), one bullet per
  piece, each a linked title cut at its first colon or "|".

Agreed with Purav on 19 Nov 2026, after a blog he had already shared was posted again:
- The alert is the only thing that announces new blogs and videos; nobody posts them by hand. So it doesn't read the
  channel: the already-posted list (data/publish_alerts_seen.json) is what stops repeats.
- Never more than 5 lines in one run. The rest wait for the next run.
- Never run by hand without asking Purav first.
"""
import datetime as dt
import json
import os
import re
import sys
import time
import xml.etree.ElementTree as ET
from pathlib import Path

import requests

SPACE = "f2pywbu2ld1m"
YOUTUBE_CHANNEL = "UCpnT0NdkrOWp8v3bodeCGhQ"
SEEN = Path(__file__).resolve().parent.parent / "data" / "publish_alerts_seen.json"
MAX_NEW = 10
OLD_DAYS = 14   # a new piece dated earlier than this many days ago counts towards the import check
MAX_LINES = 5
# Resource kinds in Contentful and where each one lives on opsera.ai (checked 18 Nov 2026)
RESOURCE_PATHS = {"White paper": ("white-papers", "New white paper"), "Report": ("report", "New report"), "eBook": ("ebooks", "New eBook"),
                  "Webinar": ("webinars", "New webinar"), "Comparison guide": ("comparison-guides", "New comparison guide"),
                  "DevOps Huddle": ("devops-huddles", "New DevOps Huddle episode"), "Video": ("videos", "New video page")}
HEADERS = {"User-Agent": "Mozilla/5.0 (opsera-analytics-dashboard)"}


def contentful(token):
    """Every published blog post and resource page: (id, label, title, link, date)."""
    out = []
    for kind in ("post", "resource"):
        r = requests.get(f"https://cdn.contentful.com/spaces/{SPACE}/environments/master/entries", timeout=60,
                         headers={"Authorization": f"Bearer {token}"},
                         params={"content_type": kind, "limit": 1000, "locale": "en-US",
                                 "select": "sys.id,fields.title,fields.slug,fields.date" + (",fields.kind" if kind == "resource" else "")})
        if r.status_code != 200:
            sys.exit(f"Contentful returned {r.status_code} for {kind}, so nothing was posted.")
        for e in r.json().get("items", []):
            f = e.get("fields", {})
            if not f.get("slug") or not f.get("title"):
                continue
            if kind == "post":
                out.append((f"cf:{e['sys']['id']}", "New blog post", f["title"], f"https://opsera.ai/blog/{f['slug']}", (f.get("date") or "")[:10]))
            elif f.get("kind") in RESOURCE_PATHS:
                path, label = RESOURCE_PATHS[f["kind"]]
                out.append((f"cf:{e['sys']['id']}", label, f["title"], f"https://opsera.ai/resources/{path}/{f['slug']}", (f.get("date") or "")[:10]))
    return out


def youtube():
    """The channel's public videos from its feed (the latest 15): (id, label, title, link, date)."""
    for attempt in range(3):   # the feed sometimes answers 503 for a moment (14 Dec 2026), so it gets 3 tries
        r = requests.get(f"https://www.youtube.com/feeds/videos.xml?channel_id={YOUTUBE_CHANNEL}", headers=HEADERS, timeout=60)
        if r.status_code == 200:
            break
        time.sleep(20 * (attempt + 1))
    if r.status_code != 200:
        return youtube_api()   # GitHub's servers get 503 from the feed at times (14 Dec 2026); the YouTube API still answers
    ns = {"a": "http://www.w3.org/2005/Atom", "yt": "http://www.youtube.com/xml/schemas/2015"}
    return [(f"yt:{e.find('yt:videoId', ns).text}", "New YouTube video", e.find("a:title", ns).text,
             f"https://www.youtube.com/watch?v={e.find('yt:videoId', ns).text}", (e.find("a:published", ns).text or "")[:10])
            for e in ET.fromstring(r.content).findall("a:entry", ns)]


def youtube_api():
    """The latest 15 public videos through the YouTube Data API, with the same login as the weekly YouTube pull
    (YOUTUBE_TOKEN). Private, unlisted and scheduled uploads are left out, as the public feed leaves them out.
    None if there's no login or YouTube doesn't answer: main() decides what to do."""
    if not os.environ.get("YOUTUBE_TOKEN"):
        return None
    try:
        from fetch_youtube import DATA, session
        s = session()
        items = s.get(f"{DATA}/playlistItems", params={"part": "contentDetails", "playlistId": "UU" + YOUTUBE_CHANNEL[2:],
                                                      "maxResults": 15}, timeout=60)
        if items.status_code != 200:
            return None
        ids = [i["contentDetails"]["videoId"] for i in items.json().get("items", [])]
        vids = s.get(f"{DATA}/videos", params={"part": "snippet,status", "id": ",".join(ids)}, timeout=60)
        if vids.status_code != 200:
            return None
    except Exception:
        return None
    print("Videos read through the YouTube API (the public feed didn't answer).")
    return [(f"yt:{v['id']}", "New YouTube video", v["snippet"]["title"], f"https://www.youtube.com/watch?v={v['id']}",
             v["snippet"]["publishedAt"][:10]) for v in vids.json().get("items", []) if v["status"]["privacyStatus"] == "public"]


def is_live(link):
    try:
        return requests.get(link, headers=HEADERS, timeout=30, allow_redirects=True).status_code == 200
    except requests.RequestException:
        return False


def slack(lines):
    secret = os.environ.get("SLACK_WEBHOOK_URL") or ""
    found = re.search(r"https://hooks\.slack\.com/services/[A-Za-z0-9/_-]+", secret)
    if not found:
        sys.exit("SLACK_WEBHOOK_URL doesn't contain a Slack webhook address, so nothing was posted.")
    for line in lines:
        r = requests.post(found.group(0), json={"text": line}, timeout=30)
        if r.status_code != 200:
            sys.exit(f"Slack returned {r.status_code}, so the rest wasn't posted.")


MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]


def short(title):
    """The title up to its first colon or "|" (Purav, 14 Dec 2026), made safe for a Slack link."""
    cut = re.split(r"[:|]", title, maxsplit=1)[0].strip() or title.strip()
    return cut.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def message(pieces, heading):
    """One Slack message: a bold heading, then a section per kind that has pieces, one linked short title per line."""
    blogs = [p for p in pieces if p[1] == "New blog post"]
    videos = [p for p in pieces if p[0].startswith("yt:")]
    pages = [p for p in pieces if p not in blogs and p not in videos]
    parts = [f"*{heading}*"]
    for name, ps in (("Blog posts", blogs), ("Resource pages", pages), ("YouTube videos", videos)):
        if ps:
            parts.append(f"*{name}*\n" + "\n".join(f"\u2022 <{p[3]}|{short(p[2])}>" for p in ps))
    return "\n\n".join(parts)


def span(first, last):
    """"9\u201314 Dec", or "28 Nov\u20133 Dec" across months."""
    a, b = dt.date.fromisoformat(first), dt.date.fromisoformat(last)
    if a == b:
        return f"{b.day} {MONTHS[b.month - 1]}"
    return f"{a.day}\u2013{b.day} {MONTHS[b.month - 1]}" if a.month == b.month else f"{a.day} {MONTHS[a.month - 1]}\u2013{b.day} {MONTHS[b.month - 1]}"


def main():
    dry = "--dry-run" in sys.argv
    catch_up = "--catch-up" in sys.argv
    # --repost ID,ID,...: post these pieces again in the catch-up format, for a post that had to be redone (asked by Purav).
    # The already-posted list doesn't change.
    repost = next((a.split("=", 1)[1] for a in sys.argv if a.startswith("--repost=")), "")
    repost_ids = [x.strip() for x in repost.split(",") if x.strip()]
    # --sample=ID,ID,...: these pieces in the daily format, to Purav's DM only, to show a format (Purav, 14 Dec 2026).
    # Refuses unless the workflow handed over the test webhook; never counts anything as posted.
    sample = next((a.split("=", 1)[1] for a in sys.argv if a.startswith("--sample=")), "")
    sample_ids = [x.strip() for x in sample.split(",") if x.strip()]
    if sample_ids and not dry and not (os.environ.get("SLACK_WEBHOOK_URL") or "").startswith("TEST "):
        sys.exit("A sample only goes to Purav's DM (the test webhook), so nothing was posted.")
    token = os.environ.get("CONTENTFUL_DELIVERY_TOKEN")
    if not token:
        sys.exit("CONTENTFUL_DELIVERY_TOKEN is not set, so nothing was checked or posted.")
    videos = youtube()
    if videos is None:
        if catch_up or repost_ids:
            sys.exit("YouTube isn't answering, so nothing was posted (the catch-up would leave the videos out).")
        print("YouTube isn't answering, so videos wait for the next run. Blogs and resource pages go ahead.")
    pieces = contentful(token) + (videos or [])
    today = dt.datetime.now(dt.timezone(dt.timedelta(hours=5, minutes=30))).date().isoformat()   # the team's day, India time
    if sample_ids:
        by_id = {p[0]: p for p in pieces}
        missing = [i for i in sample_ids if i not in by_id]
        if missing:
            sys.exit(f"{len(missing)} of the sample pieces weren't found ({', '.join(missing)}), so nothing was posted.")
        text = message(sorted((by_id[i] for i in sample_ids), key=lambda p: p[4] or ""), "New on opsera.ai")
        print(text)
        if not dry:
            slack([text])
        return
    if repost_ids:
        by_id = {p[0]: p for p in pieces}
        missing = [i for i in repost_ids if i not in by_id]
        if missing:
            sys.exit(f"{len(missing)} of the pieces to repost weren't found ({', '.join(missing)}), so nothing was posted.")
        to_post = sorted((by_id[i] for i in repost_ids), key=lambda p: p[4] or "")
        text = message(to_post, f"New on opsera.ai, {span(min(p[4] for p in to_post), today)}")
        print(text)
        if not dry:
            slack([text])
        return
    if not SEEN.exists():
        if not dry:
            SEEN.write_text(json.dumps({"seen": sorted(p[0] for p in pieces)}, indent=1) + "\n")
        print(f"First run: recorded {len(pieces)} pieces already live. Nothing posted.")
        return
    seen = set(json.loads(SEEN.read_text())["seen"])
    new = [p for p in pieces if p[0] not in seen]
    cutoff = (dt.date.today() - dt.timedelta(days=OLD_DAYS)).isoformat()
    old = [p for p in new if not p[4] or p[4] < cutoff]   # no date counts as old
    if len(old) > MAX_NEW:
        sys.exit(f"{len(old)} new pieces dated before {cutoff} at once looks like an import, so nothing was posted. "
                 f"Check them, then add them to {SEEN.name}.")
    new.sort(key=lambda p: p[4] or "")   # oldest first, so a backlog goes out in the order it was published
    live = [p for p in new if p[0].startswith("yt:") or is_live(p[3])]
    waiting = len(new) - len(live)
    if waiting:
        print(f"{waiting} new in Contentful but not live on opsera.ai yet; checked again tomorrow.")
    if not live:
        print("Nothing new today.")
        return
    if catch_up:
        to_post = live
        text = message(to_post, f"New on opsera.ai, {span(min(p[4] for p in to_post if p[4]) if any(p[4] for p in to_post) else today, today)}")
    else:
        # One message a run with at most 5 pieces (the old rule of at most 5 lines); the rest wait for the next run
        to_post, later = live[:MAX_LINES], live[MAX_LINES:]
        if later:
            print(f"{len(later)} more wait for the next run (at most {MAX_LINES} pieces a run).")
        text = message(to_post, "New on opsera.ai")
    print(text)
    if dry:
        return
    slack([text])
    SEEN.write_text(json.dumps({"seen": sorted(seen | {p[0] for p in to_post})}, indent=1) + "\n")


if __name__ == "__main__":
    main()
