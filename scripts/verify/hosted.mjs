// Entrypoint for the repository's read-only, standard public macOS job.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { git } from './changes.mjs';
import { verificationToolchain } from './ios.mjs';
import { argumentsFor, repository } from './overflow.mjs';

const env = process.env;
const { task, payload } = JSON.parse(Buffer.from(env.AR_REQUEST, 'base64url').toString());
const { flags, toolchain } = payload;
const args = argumentsFor(flags);
const sha = git('.', 'rev-parse', 'HEAD');
const key = createHash('sha256').update(JSON.stringify([repository, sha, task, payload])).digest('hex');
if (env.GITHUB_ACTIONS !== 'true' || env.GITHUB_REPOSITORY !== repository || env.GITHUB_SHA !== sha
    || !['workflow_dispatch', 'push'].includes(env.GITHUB_EVENT_NAME) || process.arch !== 'arm64' || process.platform !== 'darwin'
    || !/^[0-9a-f]{24}$/.test(env.AR_NONCE) || key !== env.AR_KEY || git('.', 'rev-parse', 'HEAD^{tree}') !== payload.tree
    || git('.', 'merge-base', flags.base, sha) !== flags.base) throw Error('Mismatched verification request');
if (!/^27(?:\.\d+){0,2}$/.test(toolchain.version)) throw Error('Unsupported Xcode');
const developer = '/Applications/Xcode_' + toolchain.version + '.app/Contents/Developer';
if (existsSync(developer)) env.DEVELOPER_DIR = developer;
const actual = verificationToolchain(toolchain.devices);
if (JSON.stringify(actual) !== JSON.stringify(toolchain)) throw Error('Incompatible Xcode, runtime or device');
if (process.argv.includes('--preflight')) {
  console.log('Exact toolchain:', actual);
  process.exit(0);
}
const state = mkdtempSync(join(tmpdir(), 'verify-public-'));
const file = join(state, 'summary.json');
if (!flags.ios) args.push('--json', file);
const result = spawnSync(process.execPath, args, { stdio: 'inherit',
  env: { ...env, MD_VERIFY_STATE: state, MD_IOS_RECEIPT: file } });
if (![0, 1, 2].includes(result.status) || !existsSync(file)) throw Error('Verifier ended without evidence');
const summary = JSON.parse(readFileSync(file, 'utf8'));
if (summary.ok !== (result.status === 0) || summary.head !== sha || summary.selection !== payload.plan)
  throw Error('The verifier selected different work');
const receipt = { schema: 1, key, nonce: env.AR_NONCE, sha, task, run: Number(env.GITHUB_RUN_ID),
  attempt: Number(env.GITHUB_RUN_ATTEMPT), toolchain: actual, selection: summary.selection, summary };
console.log('AR_FREE_RESULT ' + Buffer.from(JSON.stringify(receipt)).toString('base64url'));
process.exit(result.status);
