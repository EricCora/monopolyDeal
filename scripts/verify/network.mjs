// What a Mac on the AgentRunner network runs (agentrunner.json). It has only this commit, so master comes first,
// and what is worth keeping goes into the results folder. The arguments are run.mjs's own.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const out = process.env.AGENTRUNNER_OUT;
const { AGENTRUNNER_PART: part, AGENTRUNNER_PARTS: parts } = process.env;
if (!out || !(parts || process.env.AGENTRUNNER_SIMULATORS)) {
  console.error('This is for the AgentRunner network. On your own Mac, use: npm run verify');
  process.exit(2);
}
const run = (command, args, env) => spawnSync(command, args, { stdio: 'inherit', env: { ...process.env, ...env } }).status ?? 2;
const url = 'https://github.com/EricCora/monopolyDeal.git';
if (run('git', ['fetch', '-q', '--no-tags', '--unshallow', url, '+refs/heads/master:refs/remotes/origin/master'])) {
  console.error('Could not fetch master to compare with');
  process.exit(2);
}
// The parts are done and this is the judge: it looks at what they left.
if (parts) process.exit(run(process.execPath, ['scripts/verify/judge.mjs', ...process.argv.slice(2)]));
const state = join(tmpdir(), 'verify-state');
const status = run(process.execPath, ['scripts/verify/run.mjs', '--local', '--json', join(out, 'verify.json'), ...(part ? ['--part', part] : []), ...process.argv.slice(2)], { MD_VERIFY_STATE: state });
if (existsSync(join(state, 'failures'))) cpSync(join(state, 'failures'), join(out, 'failures'), { recursive: true });
process.exit(status);
