export interface Health {
  ok: boolean;
  name: string;
  engine: string;
}

export function describeHealth(health: Health | 'error' | null): string {
  if (health === null) return 'Connecting to the local server…';
  if (health === 'error' || !health.ok) return 'Could not reach the local server.';
  return `Connected to the local server (engine ${health.engine}).`;
}
