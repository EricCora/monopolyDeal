#!/bin/zsh
# The bug button, for real: a simulator build pointed at the local inbox sends a report through the app's own UI.
set -e
REPO=/Users/ericcora/Developer/monopolyDeal-fast-verify
D=$HOME/Library/Caches/MonopolyDealReplay/submit-e2e
rm -rf $D; mkdir -p $D
git init -q --bare -b main $D/remote.git; git clone -q $D/remote.git $D/seed
echo '{\n  "reports": {}\n}' > $D/seed/index.json; git -C $D/seed add .; git -C $D/seed commit -qm 'Test inbox'; git -C $D/seed push -q origin main; rm -rf $D/seed
cd $REPO
node --import tsx/esm scripts/feedback/local-inbox.ts --remote $D/remote.git --key e2e-key --port 8797 > $D/inbox.log 2>&1 &
SERVER=$!
trap "kill $SERVER" EXIT
sleep 3
UDID=$(xcrun simctl list devices available | grep 'iPhone 18 Pro Max (' | head -1 | grep -oE '[0-9A-F-]{36}')
NOTE="E2E $(date +%s): See All opens an empty list"
cd apps/ios
START=$(date +%s)
TEST_RUNNER_REPORT_E2E_NOTE="$NOTE" xcodebuild -project MonopolyDeal.xcodeproj -scheme MonopolyDeal -destination id=$UDID \
  -derivedDataPath $D/dd DEAL_REPORT_API=http://127.0.0.1:8797/api/feedback DEAL_REPORT_KEY=e2e-key \
  test -only-testing:MonopolyDealUITests/ReportUITests/testButtonOpensTheReportSheetOverTheTable -quiet > $D/xcodebuild.log 2>&1 && echo "UI test passed" || echo "UI test FAILED (see $D/xcodebuild.log)"
echo "took $(( $(date +%s) - START )) s"
cat $D/inbox.log
git -C $D/remote.git log --oneline main | head -3
ID=$(git -C $D/remote.git ls-tree --name-only main reports/ | head -1)
[ -n "$ID" ] && git -C $D/remote.git show main:$ID/report.json | python3 -c 'import json,sys; r=json.load(sys.stdin); print("report:", r["id"], "|", r["platform"], "|", r["note"], "| screenshot:", r["hasScreenshot"], "| commit:", r.get("meta",{}).get("commit"))' || echo "NO REPORT ARRIVED"
xcrun simctl shutdown $UDID || true
