// Starts the built server and checks it answers. Used by CI on every OS.
import { spawn } from 'node:child_process';

const port = 5299;
const base = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ['apps/server/dist/index.js'], {
  env: { ...process.env, PIGEONLAB_PORT: String(port) },
  stdio: 'inherit',
});

async function waitForHealth(timeoutMs = 15_000) {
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

  console.log('Smoke test passed');
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  failed = true;
} finally {
  server.kill();
}
process.exit(failed ? 1 : 0);
