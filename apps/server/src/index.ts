import { buildApp } from './app.js';
import { choosePort, listenWithFallback, readyLine } from './listen.js';

try {
  const choice = choosePort();
  const app = await buildApp();
  const port = await listenWithFallback(app, choice);
  if (port !== choice.port) console.log(`Port ${choice.port} is busy; using ${port} instead.`);
  console.log(readyLine(port));

  const shutdown = () => {
    void app.close().then(() => process.exit(0));
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
}
