import type { FastifyInstance } from 'fastify';

/** FR-SRV-1: the server only ever listens on loopback. */
export const HOST = '127.0.0.1';
/** FR-INS-5: default port, with fallback to the next free one. */
export const DEFAULT_PORT = 5199;
/** How many ports after the first one to try before giving up. */
export const PORT_ATTEMPTS = 20;

export interface PortChoice {
  port: number;
  /** True when the user asked for this port, so we must not silently pick another. */
  explicit: boolean;
}

/** Reads `PIGEONLAB_PORT`; falls back to the default. Throws on an invalid value. */
export function choosePort(env: NodeJS.ProcessEnv = process.env): PortChoice {
  const raw = env.PIGEONLAB_PORT?.trim();
  if (!raw) return { port: DEFAULT_PORT, explicit: false };
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`PIGEONLAB_PORT must be a whole number from 1 to 65535 (got "${raw}").`);
  }
  return { port, explicit: true };
}

function isAddressInUse(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 'EADDRINUSE';
}

/**
 * Listens on the chosen port. If it is busy and was not set explicitly, tries the next ports in turn.
 * Returns the port actually used.
 */
export async function listenWithFallback(app: FastifyInstance, choice: PortChoice): Promise<number> {
  const attempts = choice.explicit ? 1 : PORT_ATTEMPTS + 1;
  for (let i = 0; i < attempts; i++) {
    const port = choice.port + i;
    if (port > 65535) break;
    try {
      await app.listen({ host: HOST, port });
      return port;
    } catch (err) {
      if (!isAddressInUse(err)) throw err;
      if (choice.explicit) {
        throw new Error(`Port ${port} is already in use. Free it, or set PIGEONLAB_PORT to another port.`, {
          cause: err,
        });
      }
    }
  }
  throw new Error(
    `Ports ${choice.port}–${choice.port + PORT_ATTEMPTS} are all in use. Set PIGEONLAB_PORT to a free port.`,
  );
}

/** The line setup.mjs waits for. Keep the format stable: it is parsed. */
export function readyLine(port: number): string {
  return `PigeonLab is running at http://${HOST}:${port}`;
}
