#!/usr/bin/env bash
# Prints `newer=<sha>` when a commit that comes after $GITHUB_SHA has already been deployed, else
# `newer=`. An API error stops the script, so the deploy job fails instead of guessing.
# Needs GH_TOKEN, GITHUB_REPOSITORY and GITHUB_SHA. To go back to an older version, revert on main.
set -euo pipefail
api="repos/$GITHUB_REPOSITORY"

deployments=$(gh api "$api/deployments?environment=production&per_page=10" --jq '.[] | "\(.id) \(.sha)"')
while read -r id sha; do
  if [[ -z "$id" || "$sha" == "$GITHUB_SHA" ]]; then continue; fi
  # Past successes read "inactive, success, …" once a later deployment replaces them.
  succeeded=$(gh api "$api/deployments/$id/statuses" --jq 'any(.[]; .state == "success")')
  if [[ "$succeeded" != true ]]; then continue; fi
  relation=$(gh api "$api/compare/$GITHUB_SHA...$sha" --jq .status)
  if [[ "$relation" == ahead ]]; then
    echo "::notice::$sha is newer and already live, so this version is not deployed." >&2
    echo "newer=$sha"
    exit 0
  fi
done <<< "$deployments"
echo 'newer='
