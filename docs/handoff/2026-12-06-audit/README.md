# Measurement scripts from the 2026-12-06 verification audit

Run them again a week after the new tiers land, and compare with `docs/verification.md` ("Audit of 2026-12-06").

- `bundles.mjs <out.json>`: per-test result, time and attempts from every Xcode result bundle of the last 10 days in `~/Library/Caches/MonopolyDealBuild/*/results` (pruned to the last few per checkout).
- `tiers.mjs`: run from the repo root. Classifies each first-parent master commit since 2026-11-22 with the current `classifyPath` rules (path level only).

Recorded gates are in `~/Library/Application Support/MonopolyDealVerify/runs.json` (newest per code and base), and flaky passes in `flaky.json` there.
