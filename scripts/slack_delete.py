"""Delete one of the dashboard app's own Slack posts, from its message link (the "Delete a Slack post" workflow).

Usage: SLACK_BOT_TOKEN=... python3 scripts/slack_delete.py "https://<workspace>.slack.com/archives/C0123/p1734160000123456"

Slack only lets a bot token delete its own bot's messages, so a link to anyone else's message is refused by Slack
itself ("cant_delete_message") and nothing happens. Posts sent through the old webhooks may also be refused.
The token is never printed; the run doesn't read the channel.
"""
import os
import re
import sys

import requests

LINK = re.compile(r"/archives/([A-Z0-9]+)/p(\d{10})(\d{6})")
WHY = {"cant_delete_message": "it isn't one of the app's own posts (or it went out through a webhook), so Slack won't let the app delete it",
       "message_not_found": "Slack can't find that message: it may already be deleted, or the link is wrong",
       "channel_not_found": "the app can't see that channel",
       "not_in_channel": "the app isn't in that channel",
       "missing_scope": "the bot token is missing the chat:write scope",
       "invalid_auth": "the bot token isn't valid", "not_authed": "there's no bot token"}


def main():
    link = (sys.argv[1] if len(sys.argv) > 1 else "").strip()
    m = LINK.search(link)
    if not m:
        sys.exit("That doesn't look like a Slack message link (…/archives/<channel>/p<numbers>), so nothing was deleted.")
    channel, ts = m.group(1), f"{m.group(2)}.{m.group(3)}"
    token = (os.environ.get("SLACK_BOT_TOKEN") or "").strip()
    if not token:
        sys.exit("SLACK_BOT_TOKEN isn't set, so nothing was deleted.")
    r = requests.post("https://slack.com/api/chat.delete", timeout=30,
                      headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json; charset=utf-8"},
                      json={"channel": channel, "ts": ts})
    reply = r.json()
    if reply.get("ok"):
        print(f"Deleted the post (channel {channel}, ts {ts}).")
        return
    err = reply.get("error", f"HTTP {r.status_code}")
    sys.exit(f"Not deleted: {WHY.get(err, err)}.")


if __name__ == "__main__":
    main()
