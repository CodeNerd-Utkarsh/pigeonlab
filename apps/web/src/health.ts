/** Response of the local server's `GET /api/health`. */
export interface Health {
  ok: boolean;
  name: string;
  engine: string;
}
