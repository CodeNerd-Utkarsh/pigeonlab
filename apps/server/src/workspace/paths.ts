import { lstat, realpath } from 'node:fs/promises';
import { dirname, join, sep } from 'node:path';

export type WorkspaceErrorCode =
  | 'BAD_PATH'
  | 'NOT_ABSOLUTE'
  | 'NOT_FOUND'
  | 'NOT_A_WORKSPACE'
  | 'NOT_EMPTY'
  | 'NOT_OPEN'
  | 'BAD_FORMAT'
  | 'CONFLICT'
  | 'EXISTS';

const STATUS: Record<WorkspaceErrorCode, number> = {
  BAD_PATH: 400,
  NOT_ABSOLUTE: 400,
  NOT_FOUND: 404,
  NOT_A_WORKSPACE: 400,
  NOT_EMPTY: 400,
  NOT_OPEN: 404,
  BAD_FORMAT: 400,
  CONFLICT: 409,
  EXISTS: 409,
};

export class WorkspaceError extends Error {
  readonly status: number;
  constructor(
    readonly code: WorkspaceErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'WorkspaceError';
    this.status = STATUS[code];
  }
}

const MAX_PATH = 1024;
// Windows: drive letters, alternate data streams and reserved device names never appear in our paths.
// Control characters (U+0000–U+001F) are refused too: see `hasControl`.
const BAD_SEGMENT = /[\\:*?"<>|]|^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)|[. ]$/i;
const hasControl = (s: string) => [...s].some((c) => c.charCodeAt(0) < 0x20);

/**
 * Splits a workspace-relative path such as `collections/payments/list.request.json` into safe
 * segments. Refuses absolute paths, `..`, backslashes, drive letters and names Windows cannot hold.
 */
export function pathSegments(relative: unknown): string[] {
  if (typeof relative !== 'string' || relative.length > MAX_PATH)
    throw new WorkspaceError('BAD_PATH', 'Invalid path.');
  if (relative === '') return [];
  if (relative.startsWith('/')) throw new WorkspaceError('BAD_PATH', 'Paths are relative to the workspace.');
  const segments = relative.split('/');
  for (const segment of segments) {
    if (
      segment === '' ||
      segment === '.' ||
      segment === '..' ||
      BAD_SEGMENT.test(segment) ||
      hasControl(segment)
    ) {
      throw new WorkspaceError('BAD_PATH', `Invalid path: ${relative}`);
    }
  }
  return segments;
}

const inside = (root: string, target: string) =>
  target === root || target.startsWith(root.endsWith(sep) ? root : root + sep);

/**
 * Resolves a workspace-relative path to an absolute one that is guaranteed to stay inside `root`
 * (FR-SRV-3), following symlinks: the nearest existing ancestor's real path must be inside the
 * root, and the target itself must not be a symlink. `root` must already be a real path.
 */
export async function resolveInside(root: string, relative: unknown): Promise<string> {
  const target = join(root, ...pathSegments(relative));
  if (!inside(root, target)) throw new WorkspaceError('BAD_PATH', 'Path escapes the workspace.');

  let existing = target;
  for (;;) {
    try {
      const real = await realpath(existing);
      if (!inside(root, real))
        throw new WorkspaceError('BAD_PATH', 'Path escapes the workspace through a link.');
      break;
    } catch (err) {
      if (err instanceof WorkspaceError) throw err;
      const parent = dirname(existing);
      if (parent === existing) throw new WorkspaceError('BAD_PATH', 'Path escapes the workspace.');
      existing = parent;
    }
  }
  try {
    if ((await lstat(target)).isSymbolicLink())
      throw new WorkspaceError('BAD_PATH', 'Links are not followed.');
  } catch (err) {
    if (err instanceof WorkspaceError) throw err; // a missing target is fine: it is about to be created
  }
  return target;
}
