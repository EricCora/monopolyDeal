// Policy fixed before opening the release split. Not an in-app switch: an
// independent reviewer must check the privacy, integrity and UI gates too.
interface Result {
  n: number;
  minusFair: { brierInterval: number[]; logInterval: number[] };
  model: { ece: number; bins?: ({ n: number; predicted: number; observed: number } | null)[] };
}

export function qualify(before: Result | null, eligible: number) {
  const issues: string[] = [];
  const failures: string[] = [];
  if (!before || !before.model.bins || !eligible || before.n > eligible) {
    return { tier: 'withhold', failures: ['No valid cell'], issues };
  }
  if (before.n < 200) failures.push('Fewer than 200 scores');
  if (before.n / eligible < 0.90) failures.push('Coverage below 90%');
  const gap = Math.max(0, ...before.model.bins.map(b => b && b.n >= 30 ? Math.abs(b.observed - b.predicted) : 0));
  if (gap > 0.20 + 1e-12) failures.push('Populated bin gap above 20 pp');
  else if (gap > 0.10 + 1e-12) issues.push('Populated bin gap above 10 pp');
  if (before.model.ece > 0.10 + 1e-12) failures.push('ECE above 10 pp');
  else if (before.model.ece > 0.05 + 1e-12) issues.push('ECE above 5 pp');
  for (const loss of ['brierInterval', 'logInterval'] as const) {
    const [low, high] = before.minusFair[loss];
    const name = loss === 'brierInterval' ? 'Brier' : 'Log loss';
    if (low > 0) failures.push(name + ' worse than equal seats');
    else if (high >= 0) issues.push(name + ' gain unconfirmed');
  }
  return { tier: failures.length ? 'withhold' : issues.length ? 'illustrative' : 'conditional', failures, issues, gap };
}
