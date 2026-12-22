"""One way to post to Slack for every dashboard post (Purav, 14 Dec 2026): the daily content alert, the Monday numbers
post, the Tuesday demo-requests post and the Monday update-check warning.

- The app's bot token (SLACK_BOT_TOKEN, chat.postMessage) posts, so every post can be deleted later with the
  "Delete a Slack post" workflow (scripts/slack_delete.py). The token is never printed.
- Link previews are off: Slack adds no blog or YouTube cards.
- SLACK_TEST=true (the workflows' "test" option) sends the post to Purav's DM with the app instead of the channel.
- Until the bot token works, the old webhooks stay as a backup: if there's no token, or Slack refuses the bot post,
  the post goes through the webhook in the env var the caller names. In a test, that env var holds only the test
  webhook with "TEST " in front (the workflows set it so), so a test can never reach a channel.
"""
import os
import re
import sys

import requests

CHANNELS = {"core": "C09RQBZMMQ9",     # #core-marketing-team
            "demand": "C0A47KT38A2"}   # #demand-gen-team
TEST_DM = "U0C02CMKW73"   # Purav's Slack member ID: the bot posts in his DM with the app
WEBHOOK = re.compile(r"https://hooks\.slack\.com/services/[A-Za-z0-9/_-]+")


def is_test():
    return (os.environ.get("SLACK_TEST") or "").strip().lower() == "true"


def send(text, where, webhook_env, attachments=None):
    """Post `text` to the channel `where` ("core" or "demand"), or to Purav's DM in a test. Stops the run if it can't.
    `attachments` (22 Dec 2026): Slack attachments, each a section with a coloured left bar, under `text`."""
    extra = {"attachments": attachments} if attachments else {}
    test = is_test()
    webhook_value = os.environ.get(webhook_env) or ""
    if test and not webhook_value.startswith("TEST "):
        sys.exit(f"A test run's {webhook_env} isn't the test webhook, so nothing was posted.")
    token = (os.environ.get("SLACK_BOT_TOKEN") or "").strip()
    if token:
        try:
            r = requests.post("https://slack.com/api/chat.postMessage", timeout=30,
                              headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json; charset=utf-8"},
                              json={"channel": TEST_DM if test else CHANNELS[where], "text": text,
                                    "unfurl_links": False, "unfurl_media": False, **extra})
            reply = r.json() if r.headers.get("content-type", "").startswith("application/json") else {"error": f"HTTP {r.status_code}"}
        except (requests.RequestException, ValueError) as e:
            # No clear answer: the post may have gone out, so the webhook isn't tried (it could post it twice)
            sys.exit(f"Slack didn't answer the bot post clearly ({type(e).__name__}); not retried, to avoid a double post.")
        if reply.get("ok"):
            print(f"Posted with the bot token to {'Purav DM' if test else '#' + where} "
                  f"(channel {reply.get('channel')}, ts {reply.get('ts')}).")
            return
        print(f"The bot token post didn't work ({reply.get('error', 'no answer')}); trying the webhook instead.")
    found = WEBHOOK.search(webhook_value)
    if not found:
        sys.exit(f"{webhook_env} doesn't contain a Slack webhook address and the bot token didn't post, so nothing was posted.")
    try:
        r = requests.post(found.group(0), json={"text": text, "unfurl_links": False, "unfurl_media": False, **extra}, timeout=30)
    except requests.RequestException as e:
        sys.exit(f"Couldn't reach Slack ({type(e).__name__}), so nothing was posted.")
    if r.status_code != 200:
        sys.exit(f"Slack returned {r.status_code}, so nothing was posted.")
    print(f"Posted with the {'test ' if test else ''}webhook (it can't be deleted).")
