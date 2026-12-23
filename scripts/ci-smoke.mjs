// Starts PigeonLab through setup.mjs (the real start path) and checks it answers. Used by CI on every OS.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const port = 5299;
const base = `http://127.0.0.1:${port}`;
const dataDir = join(mkdtempSync(join(tmpdir(), 'pigeonlab-smoke-')), 'data');

const setup = spawn(process.execPath, ['scripts/setup.mjs', 'start', '--no-open'], {
  env: { ...process.env, PIGEONLAB_PORT: String(port), PIGEONLAB_DATA_DIR: dataDir },
  stdio: 'inherit',
});

function stop() {
  // On Windows, kill() ends only setup.mjs; end the server it started too.
  if (process.platform === 'win32')
    spawnSync('taskkill', ['/pid', String(setup.pid), '/T', '/F'], { stdio: 'ignore' });
  else setup.kill('SIGTERM');
}

async function waitForHealth(timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${base}/api/health`);
      if (res.ok) return res.json();
    } catch {
      // not listening yet
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Server did not answer within ${timeoutMs} ms`);
}

let failed = false;
try {
  const health = await waitForHealth();
  if (!health.ok) throw new Error(`Unexpected health: ${JSON.stringify(health)}`);

  const page = await fetch(`${base}/`).then((r) => r.text());
  if (!page.includes('<title>PigeonLab</title>')) throw new Error('UI was not served at /');

  if (!existsSync(dataDir)) throw new Error(`Data folder was not created: ${dataDir}`);

  console.log('Smoke test passed');
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  failed = true;
} finally {
  stop();
  rmSync(dataDir, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
