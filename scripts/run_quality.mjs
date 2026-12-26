#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const commands = [
  ['node', ['scripts/build_turn_api.mjs', '--check']],
  ['npm', ['run', 'lint']],
  ['npm', ['run', 'test']],
  ['npm', ['run', 'build']],
];

export function qualityCommands(lane) {
  if (!lane) return commands;
  if (lane === 'static') return commands.filter(([program, args]) => !(program === 'npm' && args[1] === 'test'));
  if (!/^test-[123]$/.test(lane)) throw Error('Unknown CI lane ' + lane);
  return [['npm', ['run', 'test', '--', '--shard=' + lane.slice(-1) + '/3']]];
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  for (const [command, args] of qualityCommands(process.argv[2])) {
    const run = spawnSync(command, args, { stdio: 'inherit' });
    if (run.status !== 0) process.exit(run.status ?? 1);
  }
}
