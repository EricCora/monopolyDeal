#!/bin/zsh
# drag-repeat.sh <checkout> <n> <device>: runs the drag test n times alone, prints pass/fail per run.
cd $1
for i in $(seq 1 $2); do
  node scripts/verify/run.mjs --only TurnOrderUITests/testTheHostHoldsABotAndDragsItToTheTop --device $3 > $SCRATCH/drag-run-$i.log 2>&1
  echo "run $i: $(grep -oE 's  (Passed|Failed)' $SCRATCH/drag-run-$i.log | head -1) $(grep -oE '\(([0-9.]+) s,' $SCRATCH/drag-run-$i.log | head -1)"
done
