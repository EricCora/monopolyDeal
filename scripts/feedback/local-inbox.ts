// A local stand-in for the Vercel report function (api/feedback.source.ts), for replays and tests of the
// whole report path without production: the same request handling (apps/server/src/feedbackInbox.ts),
// over a local git inbox instead of the private GitHub repo.
//
//   node --import tsx/esm scripts/feedback/local-inbox.ts --remote <bare inbox.git> --key <report key> [--port 8787]
//
// Point a build at it with DEAL_REPORT_API=http://localhost:<port>/api/feedback and DEAL_REPORT_KEY=<key>,
// and a watcher config at the same bare repo ("inboxRemote") with "push": false.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { handleFeedbackRequest, type FeedbackStore } from '../../apps/server/src/feedbackInbox.ts';

const arg = (name: string) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : undefined; };
const remote = arg('--remote');
const key = arg('--key');
const port = Number(arg('--port') ?? 8787);
if (!remote || !key) throw new Error('usage: local-inbox.ts --remote <bare.git> --key <key> [--port n]');
if (/github\.com/.test(remote)) throw new Error('local-inbox is for local inboxes only');

const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim();

export function gitStore(bare: string): FeedbackStore {
  const work = mkdtempSync(join(tmpdir(), 'md-local-inbox-'));
  execFileSync('git', ['clone', '-q', bare, work]);
  const branch = git(work, 'rev-parse', '--abbrev-ref', 'HEAD');
  const sync = () => { git(work, 'fetch', '-q', 'origin'); git(work, 'reset', '-q', '--hard', `origin/${branch}`); };
  return {
    async read(path) {
      sync();
      const file = join(work, path);
      return existsSync(file) ? readFileSync(file, 'utf8') : null;
    },
    async list(dir) {
      sync();
      const path = join(work, dir);
      return existsSync(path) ? readdirSync(path).filter((name) => !name.startsWith('.')) : [];
    },
    async create(files, message) {
      for (let attempt = 0; attempt < 4; attempt += 1) {
        sync();
        for (const file of files) {
          const path = join(work, file.path);
          if (existsSync(path)) throw new Error(`exists: ${file.path}`);
          mkdirSync(dirname(path), { recursive: true });
          writeFileSync(path, file.base64 ? Buffer.from(file.content, 'base64') : file.content);
        }
        git(work, 'add', '-A');
        git(work, '-c', 'user.name=local-inbox', '-c', 'user.email=local-inbox@localhost', 'commit', '-q', '-m', message);
        try { git(work, 'push', '-q', 'origin', `HEAD:${branch}`); return; } catch { /* the watcher pushed in between: retry */ }
      }
      throw new Error('could not commit to the local inbox');
    },
  };
}

async function body(req: IncomingMessage) {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk as Uint8Array));
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) as Record<string, unknown> : {};
}

const store = gitStore(remote);
createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const rest = url.pathname.replace(/^\/api\/feedback/, '') || '/';
  let status = 500;
  let json: unknown = { error: 'server_error' };
  try {
    const header = req.headers['x-report-key'];
    ({ status, json } = await handleFeedbackRequest({ method: req.method ?? 'GET', path: rest, key: typeof header === 'string' ? header : null, body: req.method === 'POST' ? await body(req) : {} }, store, key));
  } catch (error) {
    console.error(error);
  }
  console.log(new Date().toISOString(), req.method, rest, status);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, X-Report-Key' });
  res.end(JSON.stringify(json));
}).listen(port, '127.0.0.1', () => console.log(`local inbox on http://localhost:${port}/api/feedback → ${remote}`));
