import { spawnSync, execSync } from 'node:child_process';
import { writeFileSync, statSync } from 'node:fs';
const files = execSync(`find "${process.env.HOME}/Library/Caches/MonopolyDealBuild" -maxdepth 3 -name "*.xcresult" -mtime -10`, { encoding: 'utf8' }).trim().split('\n').filter(Boolean).sort((a,b)=>a.split('/').pop().localeCompare(b.split('/').pop()));
const rows = [];
const dur = (s) => { if (typeof s !== 'string') return 0; let t = 0; for (const m of s.matchAll(/([\d.]+)\s*(h|m|s)/g)) t += Number(m[1]) * ({ h: 3600, m: 60, s: 1 })[m[2]]; return t; };
for (const f of files) {
  const r = spawnSync('xcrun', ['xcresulttool', 'get', 'test-results', 'tests', '--path', f], { encoding: 'utf8', maxBuffer: 64e6 });
  if (r.status) { rows.push({ bundle: f, error: r.stderr.slice(0,200) }); continue; }
  const walk = (n, cls) => {
    if (n.nodeType === 'Test Suite') cls = n.name;
    if (n.nodeType === 'Test Case') {
      const runs = (n.children ?? []).filter((c) => c.nodeType === 'Repetition');
      rows.push({ bundle: f.split('/').pop(), cache: f.split('/').at(-3), test: `${cls}/${n.name.replace(/\(\)$/, '')}`, result: n.result, seconds: n.durationInSeconds ?? dur(n.duration), reps: runs.length });
      return;
    }
    for (const c of n.children ?? []) walk(c, cls);
  };
  for (const n of JSON.parse(r.stdout).testNodes) walk(n);
}
writeFileSync(process.argv[2], JSON.stringify(rows, null, 1));
console.log(rows.length, 'rows from', files.length, 'bundles');
