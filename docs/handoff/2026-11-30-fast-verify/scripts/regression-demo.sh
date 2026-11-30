#!/bin/zsh
# Planted regression through the real watcher, with nothing leaving this Mac.
#   regression-demo.sh setup    mirror (master = feature tip), local inbox, watcher config with a 2-test regression subset
#   regression-demo.sh step     one watcher step (a regression chunk, or a report)
#   regression-demo.sh plant    push plant/a-shared-restore to the mirror's master (a "shipped" change that broke saves)
set -e
REPO=/Users/ericcora/Developer/monopolyDeal-fast-verify
D=$HOME/Library/Caches/MonopolyDealReplay/regression-demo
case $1 in
setup)
  rm -rf $D; mkdir -p $D
  git init -q --bare -b main $D/remote.git; git clone -q $D/remote.git $D/seed
  echo '{\n  "reports": {}\n}' > $D/seed/index.json; git -C $D/seed add .; git -C $D/seed commit -qm 'Test inbox'; git -C $D/seed push -q origin main; rm -rf $D/seed
  git clone -q --bare --no-tags $REPO $D/origin.git
  git -C $D/origin.git update-ref refs/heads/master $(git -C $REPO rev-parse feature/fast-verify)
  git clone -q $D/origin.git $D/repo; (cd $D/repo && npm ci --silent --no-audit --no-fund)
  cat > $D/config.json <<CFG
{ "deviceId": "replay-no-device", "reportKey": "regression-demo", "apiBase": "http://127.0.0.1:8796/api/feedback",
  "repo": "$D/repo", "inbox": "$D/inbox", "inboxRemote": "$D/remote.git", "worktrees": "$HOME/Developer/monopolyDeal-replays/regression-demo",
  "base": "origin/master", "push": true, "notify": false, "regression": true, "regressionState": "$D/state",
  "regressionArgs": ["--tests", "GameplayUITests/testDeletingSavesNeedsNoDialogAndUndoBringsThemBack,GameplayUITests/testMenusOpen", "--devices", "phone", "--no-dealkit"] }
CFG
  chmod 600 $D/config.json; echo "set up in $D" ;;
step)
  FEEDBACK_CONFIG=$D/config.json MD_VERIFY_STATE=$D/state node $REPO/scripts/feedback/watcher.mjs --once 2>&1 | tee -a $D/watcher.log | cut -c1-400 ;;
plant)
  git -C $REPO push -q $D/origin.git plant/a-shared-restore:master -f; echo "mirror master is now $(git -C $D/origin.git log --oneline -1 master)" ;;
esac
