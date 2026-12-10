# Threads

Retired on 2026-12-10. The rules for the Claude threads that work on this site (who opens PRs, QA labels, how `next` is
released to `main`) live in `THREADS.md` in the main checkout. It is kept out of git because it changes often and names
local folders. This copy had gone stale: it still said DEPLOY merges straight to `main`.

What a contributor needs from the repo itself:
- PRs go to `next`. `.github/workflows/labels.yml` labels them `needs-qa` (visible changes) or `ok-invisible`.
- Releases: `scripts/release.sh` merges `next` into `main` as the next `v3.0.N`, tags it and checks it is live.
