"""The "already posted" record (Purav, 16 Dec 2026): data/posts_log.json says which scheduled Slack posts have gone out,
so a late backup run never posts twice, and the late-post check (scripts/late_check.py) knows what went out.
Keys: "weekly:<Sunday>" and "demo:<Sunday>" for the posts, "warned:<what>" for the late-post DMs.
Test posts (to Purav's DM) are never recorded. Times only: no names, emails or message text.
"""
import datetime as dt
import json
from pathlib import Path

LOG = Path(__file__).resolve().parent.parent / "data" / "posts_log.json"


def load():
    return json.loads(LOG.read_text()) if LOG.exists() else {}


def posted(key):
    return load().get(key)


def record(key, **info):
    d = load()
    d[key] = {"at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"), **info}
    LOG.write_text(json.dumps(d, indent=1, sort_keys=True) + "\n")
