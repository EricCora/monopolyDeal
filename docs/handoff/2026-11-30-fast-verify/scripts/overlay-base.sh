#!/bin/zsh
# Usage: overlay-base.sh <old commit> <new branch name>
# Makes <branch> = <old commit> + one commit carrying the fast-verify tooling, so a report can be
# replayed from the commit it was made on with the new verification method.
set -e
REPO=/Users/ericcora/Developer/monopolyDeal-fast-verify
OLD=$1; BRANCH=$2
WT=/Users/ericcora/Developer/monopolyDeal-replay-bases/$BRANCH:t
git -C $REPO worktree remove --force $WT 2>/dev/null || true
git -C $REPO branch -D $BRANCH 2>/dev/null || true
git -C $REPO worktree add -q -b $BRANCH $WT $OLD
cd $WT
git checkout feature/fast-verify -- scripts/verify scripts/ios_verify.mjs src/test/verify-select.test.ts src/test/scripts-syntax.test.ts apps/ios/AppUITests/ScreenLook.swift docs/specs/2026-11-29-fast-verify.md
git diff ff2ab61 feature/fast-verify -- apps/ios/AppUITests/SmokeTests.swift apps/ios/AppUITests/PlaytestRoundTests.swift | git apply -3 --whitespace=nowarn
node -e "const f='package.json';const p=JSON.parse(require('fs').readFileSync(f));p.scripts.verify='node scripts/verify/run.mjs';require('fs').writeFileSync(f,JSON.stringify(p,null,2)+'\n')"
perl -0pi -e 's/\*\*Verification command:\*\*[^\n]*/'"$(git -C $REPO show feature/fast-verify:CLAUDE.md | grep '^\*\*Verification command' | sed 's/[\/&]/\\&/g')"'/' CLAUDE.md
git add -A
git commit -qm "Replay base: $OLD with the fast-verify tooling (scripts/verify, ios_verify, game-test snapshots, fix prompt, CLAUDE.md)"
echo "$BRANCH at $(git rev-parse --short HEAD) in $WT"
