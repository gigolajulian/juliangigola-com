#!/usr/bin/env bash
# Release `next` to `main` as the next v3.0.N (JG - DEPLOY only, on Julian's word; THREADS.md "Merging and releasing").
#   bash scripts/release.sh "One sentence for RELEASES.md, for people who use the site."
# Run it from DEPLOY's standing worktree (.claude/worktrees/deploy), which has node_modules for the commit gate.
# Steps: bump PR into next (version.json + RELEASES.md) > CI > merge > merge next into main on release/vX > PR > CI >
# merge > tag > wait for /api/build to show the merge commit > scripts/live-check.mjs.
# Every merge pins the exact head it checked (--match-head-commit). Any red step stops with "STOP <why>".
set -u
R=gigolajulian/juliangigola-com
note=${1:-}
[ -n "$note" ] || { echo "STOP give the RELEASES.md sentence as the first argument"; exit 1; }
cd "$(git rev-parse --show-toplevel)" || { echo "STOP not in a git worktree"; exit 1; }
git fetch -q origin main next || { echo "STOP fetch"; exit 1; }

prs=$(git log --merges --format=%s origin/main..origin/next | sed -nE 's/^Merge pull request #([0-9]+) from [^/]+\/(.*)$/\1 \2/p' | grep -vE ' (rel|release)/' | cut -d' ' -f1 | sort -n | sed 's/^/#/' | paste -sd' ' -)
[ -n "$prs" ] || { echo "STOP next is level with main"; exit 1; }
cur=$(git show origin/next:version.json | sed -nE 's/.*"version": *"([0-9.]+)".*/\1/p')
ver="${cur%.*}.$(( ${cur##*.} + 1 ))"
echo "release v$ver: $prs"

ci() { # prints the failing checks of PR $1, empty when all green
  sleep 30
  gh pr checks "$1" --repo $R --watch --interval 20 >/dev/null 2>&1
  gh pr view "$1" --repo $R --json statusCheckRollup --jq '[.statusCheckRollup[]|select((.conclusion//.state)!="SUCCESS" and (.conclusion//.state)!="SKIPPED")|(.name//.context)+"="+(.conclusion//.state)]|join(" ")'
}

# 1. Bump PR into next.
git switch -q --detach origin/next
git switch -q -C "rel/v$ver"
printf '{ "version": "%s" }\n' "$ver" > version.json
node -e '
  const fs = require("fs"), [v, note] = process.argv.slice(1)
  const s = fs.readFileSync("RELEASES.md", "utf8").replace(/\r\n/g, "\n"), at = "## Unreleased\n\n"
  if (!s.includes(at)) { console.error("STOP RELEASES.md has no Unreleased heading"); process.exit(1) }
  fs.writeFileSync("RELEASES.md", s.replace(at, `${at}## v${v}\n\n${note}\n\n`))
' "$ver" "$note" || exit 1
git add version.json RELEASES.md
git commit -q -m "Release v$ver: version.json and RELEASES.md" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" || { echo "STOP bump commit (gate?)"; exit 1; }
git push -q -u origin "rel/v$ver" || { echo "STOP bump push"; exit 1; }
url=$(gh pr create --repo $R --base next --head "rel/v$ver" --title "Release v$ver: version.json and RELEASES.md" --body "$(printf 'Version bump for v%s: %s\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)' "$ver" "$prs")") || { echo "STOP bump pr"; exit 1; }
b=${url##*/}; echo "bump pr $b"
f=$(ci "$b"); [ -z "$f" ] || { echo "STOP bump ci: $f"; exit 1; }
h=$(gh pr view "$b" --repo $R --json headRefOid --jq .headRefOid)
gh pr merge "$b" --repo $R --merge --match-head-commit "$h" || { echo "STOP bump merge"; exit 1; }
echo "bump merged"

# 2. Release PR into main: a merge of next into main, built without touching any checkout.
git fetch -q origin main next
t=$(git merge-tree --write-tree origin/main origin/next) || { echo "STOP conflict between main and next"; exit 1; }
c=$(git commit-tree "$t" -p origin/main -p origin/next -m "Merge next into main for v$ver" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>")
git push -q origin "$c:refs/heads/release/v$ver" || { echo "STOP release push"; exit 1; }
url=$(gh pr create --repo $R --base main --head "release/v$ver" --title "v$ver" --body "$(printf 'Release v%s: %s\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)' "$ver" "$prs")") || { echo "STOP release pr"; exit 1; }
n=${url##*/}; echo "release pr $n"
f=$(ci "$n"); [ -z "$f" ] || { echo "STOP release ci: $f"; exit 1; }
gh pr merge "$n" --repo $R --merge --match-head-commit "$c" || { echo "STOP release merge"; exit 1; }

# 3. Tag, wait for live, check.
m=$(gh pr view "$n" --repo $R --json mergeCommit --jq .mergeCommit.oid)
git fetch -q origin main
git tag "v$ver" "$m" && git push -q origin "v$ver" && echo "tagged ${m:0:8}"
git switch -q --detach origin/next
for i in $(seq 1 40); do
  case "$(curl -s "https://juliangigola.com/api/build?x=$RANDOM")" in *"${m:0:7}"*) echo "live after $((i * 20))s"; break ;; esac
  [ "$i" = 40 ] && { echo "STOP not live after 13 min"; exit 1; }
  sleep 20
done
node scripts/live-check.mjs 2>&1 | tail -3
