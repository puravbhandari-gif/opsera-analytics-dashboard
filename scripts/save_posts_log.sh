#!/usr/bin/env bash
# Commit data/posts_log.json to main after a real post or a late-post DM (16 Dec 2026). "[skip ci]" so it doesn't republish.
# $1 is the commit message. Tries 3 times, in case another run pushed at the same moment.
set -e
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git add data/posts_log.json
if git diff --cached --quiet; then echo "Nothing new in the posted record."; exit 0; fi
git commit -q -m "$1 [skip ci]"
for i in 1 2 3; do
  if git pull --rebase -q origin main && git push -q origin HEAD:main; then echo "Saved the posted record."; exit 0; fi
  sleep 5
done
echo "::error::Couldn't save the posted record, so a backup run might post again."
exit 1
