// Entry point for `npm run dev:server`. Lets the Vite dev UI (localhost:5173) call the API; `npm start` never
// sets this, so a real install only accepts its own origin.
process.env['PIGEONLAB_ALLOWED_ORIGINS'] ??= 'http://localhost:5173';
await import('./index.js');
