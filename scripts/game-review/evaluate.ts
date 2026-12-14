// Local CLI. Accept a named experiment only. Never load a saved match, serialize
// a replay or emit an error containing identifiers, commands or random inputs.
import { allocation } from './allocation';
import { benchmark, design, smoke } from './benchmark';
import { matches } from './matches';
import { exactComparisons, toyGames } from './oracle';
import { laterPrivacy, privacy } from './privacy';
import { pilotDesign, release } from './release';
import { sensitivity } from './sensitivity';
import { tactics } from './tactics';

function run(args: string[]) {
  if (args.length === 1) {
    switch (args[0]) {
      case '--smoke': return benchmark(smoke);
      case '--benchmark': return benchmark(design);
      case '--allocation': return [allocation('classic'), allocation('no_mercy')];
      case '--exact': return { games: toyGames(), grid: [16, 24, 48].map(n => ({ n, trials: exactComparisons(n) })) };
      case '--privacy': return { openings: privacy(), later: laterPrivacy() };
      case '--tactics': return tactics();
      case '--sensitivity': return sensitivity();
      case '--matches': return matches();
      case '--pilot': return release(pilotDesign);
      case '--release': return release();
    }
  }
  throw new Error('Unknown experiment');
}

try {
  const result = run(process.argv.slice(2));
  console.log(JSON.stringify(result, (_, value) => {
    if (typeof value !== 'number') return value;
    if (!Number.isFinite(value)) throw new Error('Invalid numeric result');
    return Number(value.toFixed(9));
  }, 2));
} catch {
  console.error('Evaluation failed. Use a documented experiment in a compatible local checkout.');
  process.exitCode = 1;
}
