import sys
root=sys.argv[1]
p=root+'/scripts/verify/run.mjs'; s=open(p).read()
def rep(a,b):
    global s
    assert a in s, a[:80]; s=s.replace(a,b)
rep("""if (dirty && !onlyTests) log('  (uncommitted changes: checked, but the result is not recorded for reuse; commit first so the gate can reuse it)');""",
"""if (dirty && !onlyTests) log('  (uncommitted changes: checked, but the result is not recorded for reuse; commit first so the gate can reuse it)');

// The same checks already running for this exact code (an agent's shell gave up waiting and it ran on in the
// background): wait for that run and take its result, instead of a second run queueing behind it for the lock.
const runningFile = `running-${createHash('sha256').update(checkout).digest('hex').slice(0, 8)}.json`;
const isAlive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const other = recordable ? readJson(runningFile, null) : null;
if (other && other.runKey === runKey && other.plan === planKey && other.pid !== process.pid && isAlive(other.pid)) {
  log(`The same checks are already running for this code (since ${other.at}). Waiting for that run instead of starting another.`);
  while (isAlive(other.pid)) await new Promise((r) => setTimeout(r, 5000));
  const record = readJson('runs.json', {})[runKey];
  if (record?.plan === planKey) {
    log(`That run ${record.ok ? 'passed' : `failed: ${record.reason ?? 'see its output'}`}.`);
    finish({ ok: record.ok, reused: record.at, failures: record.failures ?? {}, preExisting: {}, reason: record.reason });
  }
  log('That run ended without a result; running the checks now.');
}
if (recordable) {
  writeJson(runningFile, { pid: process.pid, runKey, plan: planKey, at: new Date().toISOString() });
  process.on('exit', () => { if (readJson(runningFile, null)?.pid === process.pid) writeJson(runningFile, {}); });
}""")
rep("""    all[runKey] = { ok: summary.ok, plan: planKey, at: new Date().toISOString(), seconds: summary.seconds, tier: plan.tier };""",
"""    all[runKey] = { ok: summary.ok, plan: planKey, at: new Date().toISOString(), seconds: summary.seconds, tier: plan.tier, reason: summary.reason, failures: summary.failures };""")
rep("""  if (recordable && summary.reused === undefined && !summary.infra) {""","""  if (recordable && summary.reused === undefined && !summary.infra && !(summary.ok === false && !summary.reason)) {""")
open(p,'w').write(s)
p=root+'/scripts/feedback/fix-prompt.md'; s=open(p).read()
a="   - When your work is committed, run `npm run verify` once."
assert a in s
s=s.replace(a,"   - When your work is committed, run `npm run verify` once, in the background (it can take 5 to 20 minutes), and wait for its last line, `VERIFY_RESULT`. If you start it again for the same commit, it joins the run in progress instead of starting another.")
open(p,'w').write(s)
print('patched')
