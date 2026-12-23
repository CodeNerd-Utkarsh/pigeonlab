import { buildApp } from './app.js';

// FR-SRV-1: loopback only. Port fallback and opening the browser come with setup.mjs (#5).
const HOST = '127.0.0.1';
const DEFAULT_PORT = 5199;

const port = Number(process.env.PIGEONLAB_PORT ?? DEFAULT_PORT);

const app = await buildApp();
try {
  await app.listen({ host: HOST, port });
  console.log(`PigeonLab is running at http://${HOST}:${port}`);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
}
