// Judges the parts of a full check on the AgentRunner network. It plans the check again from this commit and passes
// only if the parts together did exactly that (parts.mjs). The combined result has the shape of run.mjs's own.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { baseOf, baseSourcesFor, changesSince, git, readSources } from './changes.mjs';
import { digest } from './overflow.mjs';
import { combine } from './parts.mjs';
import { plan as makePlan, planned, withRequests } from './select.mjs';

const checkout = process.cwd(), from = process.env.AGENTRUNNER_PARTS, base = baseOf(checkout), changes = changesSince(checkout, base);
const plan = withRequests(makePlan({ changes, ...readSources(checkout), baseSources: baseSourcesFor(checkout, base, changes) }), { full: process.argv.includes('--full') });
const read = file => { try { return JSON.parse(readFileSync(join(from, file), 'utf8')); } catch { return null; } };
const summaries = Object.fromEntries((read('parts.json') ?? []).map(({ name }) => [name, read(join(name, 'verify.json'))]));
const result = combine({ plan, head: git(checkout, 'rev-parse', 'HEAD'), selection: digest(planned(plan)), summaries });
writeFileSync(join(process.env.AGENTRUNNER_OUT, 'verify.json'), JSON.stringify(result, null, 1) + '\n');
for (const step of result.steps) console.log(`${step.ok ? 'ok    ' : 'FAILED'} ${step.name}${step.seconds === undefined ? '' : ` (${step.seconds} s)`}`);
for (const [device, tests] of Object.entries(result.uiTests)) console.log(`${Object.keys(tests).length} UI tests on ${device}`);
console.log(result.ok ? 'All parts together: verify passed' : 'All parts together: verify FAILED: ' + result.reason);
process.exit(result.ok ? 0 : 1);
