#!/bin/bash
NSCL_PATH="$(dirname "$(realpath "$0")")"
PARENT_PATH="$NSCL_PATH/../"
commit_range=$(git -C "$PARENT_PATH" diff -- "$NSCL_PATH" | grep 'Subproject commit' | sed -r -e's/\+.* /../' -e's/.*commit //' | tr -d '\n')
if ! [[ $commit_range ]]; then
  echo >&2 "nscl commits already in sync."
  exit
fi
if [[ $commit_range =~ -dirty$ ]]; then
  echo >&2 "Dirty tree: $commit_range"
  echo >&2 "Please work on a clean nscl tree!"
  exit 2
fi
commits=$(git -C "$NSCL_PATH" log --oneline "$commit_range")
echo "$commits"
git -C "$NSCL_PATH" push || exit 1
if [[ $(echo "$commits" | wc -l) == 1 ]]; then
  msg="${commits#* }"
else
  msg=$'Updated to latest NoScript Commons Library.\n\n'"$commits"
fi
echo "$msg"
git -C "$PARENT_PATH" commit -m"[nscl] $msg" "$NSCL_PATH"

