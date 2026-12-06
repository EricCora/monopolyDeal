import { execSync } from 'node:child_process';
const { classifyPath, higherTier } = await import(process.cwd() + '/scripts/verify/select.mjs');
const commits = execSync(`git log --first-parent --since=2026-11-22 --format=%H%x09%ad%x09%s --date=short master`, { encoding: 'utf8' }).trim().split('\n');
const count = {}; const lines = [];
for (const c of commits) {
  const [sha, date, subj] = c.split('\t');
  const files = execSync(`git diff --name-only ${sha}^1 ${sha}`, { encoding: 'utf8' }).trim().split('\n').filter(Boolean);
  let tier = 'quality'; const areas = new Set(); let dk = false;
  for (const f of files) { const r = classifyPath(f); tier = higherTier(tier, r.tier); if (r.dealkit) dk = true; if (r.tier === tier) areas.add(r.area); }
  const kinds = { web: files.filter(f=>/^src\/(?!engine)/.test(f)).length, engine: files.filter(f=>/^src\/engine|DealEngine|DealAI/.test(f)).length, iosApp: files.filter(f=>/^apps\/ios\/App\//.test(f)).length, uiTests: files.filter(f=>/AppUITests/.test(f)).length, tooling: files.filter(f=>/^scripts\/(verify|ios_verify|feedback)/.test(f)).length, docs: files.filter(f=>/\.md$/.test(f)).length };
  count[tier] = (count[tier] ?? 0) + 1;
  lines.push(`${date} ${tier.padEnd(8)} ${String(files.length).padStart(3)} files ${JSON.stringify(kinds)} ${subj.slice(0,70)}`);
}
console.log(lines.join('\n')); console.log(count, commits.length);
