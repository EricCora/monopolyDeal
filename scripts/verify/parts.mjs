// A check divided into parts for the AgentRunner network, and how the parts are judged together. Pure, for tests.
import { DEVICES, RUNNER_SELF_TESTS, skippedEverywhere } from './select.mjs';

/** The names in agentrunner.json. Everything but the UI tests is in the first. */
export const PARTS = ['checks', 'phone-1', 'phone-2', 'pad-1', 'pad-2'];
const HALVES = 2;

/** What one part does of the plan. Every part works out the same plan from the same commit. */
export function shareOf(plan, part) {
  if (!PARTS.includes(part)) throw Error('Expected --part ' + PARTS.join(', '));
  const none = Object.fromEntries(Object.keys(DEVICES).map(kind => [kind, []]));
  if (part === 'checks') return { ...plan, ui: none, required: none, runnerCheck: false };
  const [kind, half] = part.split('-'), tests = plan.ui?.[kind] ?? [], own = tests.filter(t => !RUNNER_SELF_TESTS.includes(t)).sort();
  // The runner's check on itself needs its two planted tests in one run.
  const mine = [...own.filter((_, i) => i % HALVES === half - 1), ...(half === '1' ? tests.filter(t => RUNNER_SELF_TESTS.includes(t)) : [])];
  return { ...plan, preflight: 'none', replay: false, planDiff: false, dealkit: false, runnerCheck: false,
    ui: { ...none, [kind]: mine }, required: { ...none, [kind]: (plan.required?.[kind] ?? []).filter(t => mine.includes(t)) } };
}

/** The result of the whole check. `summaries` holds what run.mjs wrote for each part. Anything unaccounted for fails it. */
export function combine({ plan, head, selection, summaries }) {
  const problems = [], result = { ok: true, parts: PARTS, selection, tier: plan.tier, head, base: summaries.checks?.base, steps: [], uiTests: {}, failures: {}, preExisting: {}, flaky: {} };
  for (const name of Object.keys(summaries)) if (!PARTS.includes(name)) problems.push(`${name} is not a part of this check`);
  for (const part of PARTS) {
    const s = summaries[part], bad = why => problems.push(`${part}: ${why}`);
    if (!s) { bad('no result'); continue; }
    if (s.part !== part) { bad(`has the result of ${s.part}`); continue; }
    if (!s.ok) { bad(s.reason ?? 'did not pass'); continue; }
    if (s.head !== head) { bad('checked another commit'); continue; }
    if (s.selection !== selection) { bad('planned different checks'); continue; }
    const share = shareOf(plan, part), done = name => s.steps?.some(x => x.ok === true && x.name.startsWith(name) && (!/^DealKit/.test(name) || x.tests > 0));
    for (const [wanted, name] of [[share.preflight !== 'none', share.preflight], [share.preflight !== 'none' && share.replay, 'replay'], [share.preflight !== 'none' && share.planDiff, 'plan diff'], [share.dealkit, 'DealKit Swift tests']])
      if (wanted && !done(name)) bad(`no passing result for ${name}`);
    for (const [kind, tests] of Object.entries(share.ui)) {
      const device = DEVICES[kind], results = s.uiTests?.[device] ?? {}, all = result.uiTests[device] ??= {}, known = s.preExisting?.[device] ?? [];
      if (tests.some(t => RUNNER_SELF_TESTS.includes(t)) && !done(`the runner's check on itself, ${device}`)) bad(`no check of the runner itself on ${device}`);
      for (const test of tests) if (!RUNNER_SELF_TESTS.includes(test) && !results[test]) bad(`${test} did not run on ${device}`);
      for (const [test, r] of Object.entries(results)) {
        if (!tests.includes(test)) bad(`${test} ran on ${device} but belongs to another part`);
        if (r.result !== 'Passed' && r.result !== 'Skipped' && !known.includes(test)) bad(`${test} ended as ${r.result} on ${device}`);
        all[test] = r;
      }
      for (const field of ['preExisting', 'flaky']) if (s[field]?.[device]?.length) result[field][device] = [...(result[field][device] ?? []), ...s[field][device]];
    }
    result.steps.push(...(s.steps ?? []).map(x => ({ ...x, name: `${part}: ${x.name}` })));
  }
  const never = skippedEverywhere(plan.ui ?? {}, Object.fromEntries(Object.entries(DEVICES).map(([kind, name]) => [kind, result.uiTests[name]])), plan.devices);
  if (never.length) problems.push(`Skipped on every device they are for, so nothing tested them: ${never.join(', ')}`);
  return problems.length ? { ...result, ok: false, reason: problems.join('; ') } : result;
}
