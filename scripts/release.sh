#!/usr/bin/env bash
# Release `next` to `main` as the next v3.0.N (JG - DEPLOY only, on Julian's word; THREADS.md "Merging and releasing").
#   bash scripts/release.sh "One sentence for RELEASES.md, for people who use the site."
# Run it from DEPLOY's standing worktree (.claude/worktrees/deploy), which has node_modules for the commit gate.
# Steps: bump PR into next (version.json + RELEASES.md) > CI > merge > merge next into main on release/vX > PR > CI >
# merge > wait for /api/build to show the merge commit > tag > scripts/live-check.mjs.
# Every merge pins the exact head it checked (--match-head-commit). Any red step stops with "STOP <why>".
#
# The booking Worker (worker/, `juliangigola-booking`) ships with the release when the release changes it
# (scripts/worker-changed.mjs: worker/ or any file its bundle imports, since the last tag). It deploys from the
# release commit with that commit's sha stamped (GET /m/build), on this machine's wrangler login:
#   after the site is live, by default;
#   before the main merge (after release CI is green) when a PR in the release has the label or a body line `worker-first`.
# Per-release override: WORKER_DEPLOY=auto (default) | before | after (deploy in that order, changed or not)
#   | force (deploy in the auto order even if unchanged) | skip (never)
#   WORKER_DEPLOY=before bash scripts/release.sh "..."
set -u
R=gigolajulian/juliangigola-com
note=${1:-}
WD=${WORKER_DEPLOY:-auto}
[ -n "$note" ] || { echo "STOP give the RELEASES.md sentence as the first argument"; exit 1; }
case $WD in auto | before | after | force | skip) ;; *) echo "STOP WORKER_DEPLOY is auto, before, after, force or skip"; exit 1 ;; esac
cd "$(git rev-parse --show-toplevel)" || { echo "STOP not in a git worktree"; exit 1; }
git fetch -q --tags origin main next || { echo "STOP fetch"; exit 1; }
if [ "$WD" != skip ]; then # an expired login should stop the release here, not halfway
  npx wrangler whoami 2>/dev/null | grep -q "You are logged in" || { echo "STOP wrangler is not logged in on this machine (Julian: npx wrangler login)"; exit 1; }
fi

prs=$(git log --merges --format=%s origin/main..origin/next | sed -nE 's/^Merge pull request #([0-9]+) from [^/]+\/(.*)$/\1 \2/p' | grep -vE ' (rel|release)/' | cut -d' ' -f1 | sort -n | sed 's/^/#/' | paste -sd' ' -)
[ -n "$prs" ] || { echo "STOP next is level with main"; exit 1; }
cur=$(git show origin/next:version.json | sed -nE 's/.*"version": *"([0-9.]+)".*/\1/p')
ver="${cur%.*}.$(( ${cur##*.} + 1 ))"
echo "release v$ver: $prs"
first=""
for p in $prs; do
  gh pr view "${p#\#}" --repo $R --json body,labels --jq '[.body, .labels[].name]|join(" ")' | grep -qi 'worker-first' && first="$first $p"
done

wdeploy() { # deploys the booking Worker from the checkout of the release commit $c, stamped with it, and waits for /m/build
  git switch -q --detach "$c" || return 1
  out=$(npx wrangler deploy -c worker/wrangler.jsonc --var "BUILD_SHA:$c" --var "BUILD_VERSION:$ver" 2>&1) || { echo "$out" | tail -5; return 1; }
  echo "$out" | grep -E "Uploaded|Current Version ID" | head -2
  for i in $(seq 1 12); do
    case "$(curl -s "https://juliangigola.com/m/build?x=$RANDOM")" in *"\"$c\""*) echo "booking worker live ${c:0:8}"; return 0 ;; esac
    sleep 10
  done
  echo "booking worker deployed but /m/build does not show ${c:0:8}"; return 1
}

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

# Does this release ship the booking Worker, and when? Bundled from the release commit itself.
wk=""
if [ "$WD" != skip ]; then
  git switch -q --detach "$c" || { echo "STOP checkout $c"; exit 1; }
  last=$(git describe --tags --abbrev=0 --match 'v3.0.*' origin/main) || { echo "STOP no v3.0.* tag on main"; exit 1; }
  hits=$(node scripts/worker-changed.mjs "$last" "$c" 2>/dev/null); r=$?
  [ "$r" = 1 ] && { echo "STOP worker-changed failed: node scripts/worker-changed.mjs $last $c"; exit 1; }
  order=after; [ -n "$first" ] && order=before
  case $WD in
    auto) [ "$r" = 0 ] && wk=$order ;;
    force) wk=$order ;;
    *) wk=$WD ;;
  esac
  [ "$r" = 0 ] && echo "booking worker changed since $last: $(echo "$hits" | paste -sd' ' -)"
  echo "booking worker: ${wk:-no deploy}${first:+ (worker-first:$first)}"
fi
git push -q origin "$c:refs/heads/release/v$ver" || { echo "STOP release push"; exit 1; }
url=$(gh pr create --repo $R --base main --head "release/v$ver" --title "v$ver" --body "$(printf 'Release v%s: %s\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)' "$ver" "$prs")") || { echo "STOP release pr"; exit 1; }
n=${url##*/}; echo "release pr $n"
f=$(ci "$n"); [ -z "$f" ] || { echo "STOP release ci: $f"; exit 1; }
if [ "$wk" = before ]; then wdeploy || { echo "STOP booking worker deploy (before); main untouched, the release PR $n is still open"; exit 1; }; fi
gh pr merge "$n" --repo $R --merge --match-head-commit "$c" || { echo "STOP release merge"; exit 1; }

# 3. Wait for live, booking Worker (after), tag, check. The tag waits for both, so a failed Worker deploy
# leaves the release untagged and the next release's diff still sees the Worker change.
m=$(gh pr view "$n" --repo $R --json mergeCommit --jq .mergeCommit.oid)
git fetch -q origin main
for i in $(seq 1 40); do
  case "$(curl -s "https://juliangigola.com/api/build?x=$RANDOM")" in *"${m:0:7}"*) echo "live after $((i * 20))s"; break ;; esac
  [ "$i" = 40 ] && { echo "STOP not live after 13 min"; exit 1; }
  sleep 20
done
if [ "$wk" = after ]; then
  wdeploy || { echo "STOP booking worker deploy (after): site is live, release untagged. Once fixed: git switch --detach $c && npx wrangler deploy -c worker/wrangler.jsonc --var BUILD_SHA:$c --var BUILD_VERSION:$ver && git tag v$ver $m && git push origin v$ver"; exit 1; }
fi
git tag "v$ver" "$m" && git push -q origin "v$ver" && echo "tagged ${m:0:8}"
git switch -q --detach origin/next
out=$(node scripts/live-check.mjs 2>&1); r=$?
echo "$out" | tail -4
[ "$r" = 0 ] || { echo "STOP live-check failed"; exit 1; }
