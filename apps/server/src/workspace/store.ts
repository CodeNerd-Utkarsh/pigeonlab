import { createHash, randomBytes } from 'node:crypto';
import { lstat, mkdir, open, readFile, readdir, realpath, rename, rm, stat, unlink } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';
import {
  COLLECTIONS_DIR,
  COLLECTION_FILE,
  FOLDER_FILE,
  FormatError,
  REQUEST_SUFFIX,
  WORKSPACE_FILE,
  parseFormatFile,
  serializeFormatFile,
  slugify,
  uniqueName,
  type CollectionFile,
  type FolderFile,
  type FormatFile,
  type RequestFile,
  type WorkspaceFile,
} from '@pigeonlab/engine';
import { WorkspaceError, pathSegments, resolveInside } from './paths.js';

export interface TreeNode {
  type: 'collection' | 'folder' | 'request';
  /** Workspace-relative, `/`-separated. For a collection or folder, its directory. */
  path: string;
  name: string;
  method?: string;
  /** Set when the file could not be read as format v1. */
  error?: string;
  children?: TreeNode[];
}

export interface FileRead {
  path: string;
  revision: string;
  data: FormatFile;
}

const MAX_DEPTH = 16;
const MAX_NODES = 20_000;
/** Folders a non-empty directory may already hold and still become a workspace. */
const IGNORABLE = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini', '.git', '.gitignore', 'README.md']);

const revisionOf = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 16);
const toPosix = (p: string) => p.split(sep).join('/');

/** The kind of format file a workspace-relative path holds, or undefined if it holds none. */
export function kindOf(segments: string[]): FormatFile['type'] | undefined {
  const name = segments.at(-1);
  if (segments.length === 1 && name === WORKSPACE_FILE) return 'workspace';
  if (segments[0] !== COLLECTIONS_DIR) return undefined;
  if (segments.length === 3 && name === COLLECTION_FILE) return 'collection';
  if (segments.length >= 4 && name === FOLDER_FILE) return 'folder';
  if (segments.length >= 3 && name?.endsWith(REQUEST_SUFFIX) && name.length > REQUEST_SUFFIX.length)
    return 'request';
  return undefined;
}

async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch {
    return false;
  }
}

/** Writes a file atomically: a temp file in the same folder, flushed, then renamed over (FR-COL-5). */
export async function writeAtomic(path: string, text: string, mode = 0o644): Promise<void> {
  const temp = join(dirname(path), `.${basename(path)}.${randomBytes(6).toString('hex')}.tmp`);
  const handle = await open(temp, 'wx', mode);
  try {
    await handle.writeFile(text, 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
  try {
    await rename(temp, path);
  } catch (err) {
    await unlink(temp).catch(() => undefined);
    throw err;
  }
}

/** One open workspace folder. Every path it takes is relative and checked to stay inside (FR-SRV-3). */
export class Workspace {
  private constructor(
    readonly id: string,
    readonly root: string,
    public name: string,
  ) {}

  static idFor(root: string): string {
    return createHash('sha256').update(root).digest('hex').slice(0, 12);
  }

  /** Opens a workspace folder, or with `create`, makes one in a new or empty folder (FR-COL-1). */
  static async open(path: string, options: { create?: boolean; name?: string } = {}): Promise<Workspace> {
    if (typeof path !== 'string' || !isAbsolute(path)) {
      throw new WorkspaceError('NOT_ABSOLUTE', 'Give the full path of the workspace folder.');
    }
    const marker = join(path, WORKSPACE_FILE);
    if (options.create && !(await exists(marker))) {
      if (await exists(path)) {
        if (!(await stat(path)).isDirectory())
          throw new WorkspaceError('NOT_A_WORKSPACE', 'That path is a file.');
        const entries = (await readdir(path)).filter((entry) => !IGNORABLE.has(entry));
        if (entries.length > 0) {
          throw new WorkspaceError(
            'NOT_EMPTY',
            'That folder already has files. Choose a new or empty folder.',
          );
        }
      }
      await mkdir(join(path, COLLECTIONS_DIR), { recursive: true });
      const name = options.name?.trim() || basename(path) || 'Workspace';
      const file: WorkspaceFile = { pigeonlab: 1, type: 'workspace', name };
      await writeAtomic(marker, serializeFormatFile(file));
      if (!(await exists(join(path, '.gitignore')))) {
        await writeAtomic(
          join(path, '.gitignore'),
          '# Secrets and local state, never committed\n.pigeonlab/\n',
        );
      }
    }

    let text: string;
    try {
      text = await readFile(marker, 'utf8');
    } catch {
      throw new WorkspaceError(
        'NOT_A_WORKSPACE',
        'That folder is not a PigeonLab workspace (no pigeonlab.json).',
      );
    }
    let data: FormatFile;
    try {
      data = parseFormatFile(JSON.parse(text), 'workspace');
    } catch (err) {
      throw new WorkspaceError(
        'BAD_FORMAT',
        `pigeonlab.json: ${err instanceof Error ? err.message : 'invalid'}`,
      );
    }
    const root = await realpath(path);
    return new Workspace(Workspace.idFor(root), root, data.name);
  }

  info() {
    return { id: this.id, name: this.name, path: this.root };
  }

  async read(path: string): Promise<FileRead> {
    const segments = pathSegments(path);
    const kind = kindOf(segments);
    if (!kind) throw new WorkspaceError('BAD_PATH', 'Not a PigeonLab file.');
    const full = await resolveInside(this.root, path);
    let text: string;
    try {
      text = await readFile(full, 'utf8');
    } catch {
      throw new WorkspaceError('NOT_FOUND', `${path} was not found.`);
    }
    try {
      return { path, revision: revisionOf(text), data: parseFormatFile(JSON.parse(text), kind) };
    } catch (err) {
      throw new WorkspaceError(
        'BAD_FORMAT',
        `${path}: ${err instanceof Error ? err.message : 'invalid JSON'}`,
      );
    }
  }

  private async revisionAt(full: string): Promise<{ revision: string; text: string } | undefined> {
    try {
      const text = await readFile(full, 'utf8');
      return { revision: revisionOf(text), text };
    } catch {
      return undefined;
    }
  }

  /**
   * Saves a format file. `baseRevision` is the revision the caller last read: if the file has
   * changed since (for example by `git pull`), nothing is written and CONFLICT carries the current
   * contents (FR-COL-5). `null` means the file must not exist yet; omit it to overwrite.
   */
  async write(path: string, data: unknown, baseRevision?: string | null): Promise<{ revision: string }> {
    const segments = pathSegments(path);
    const kind = kindOf(segments);
    if (!kind) throw new WorkspaceError('BAD_PATH', 'Only PigeonLab files can be written.');
    let file: FormatFile;
    try {
      file = parseFormatFile(data, kind);
    } catch (err) {
      throw new WorkspaceError('BAD_FORMAT', err instanceof FormatError ? err.message : 'Invalid file.');
    }
    const full = await resolveInside(this.root, path);
    const parent = await resolveInside(this.root, segments.slice(0, -1).join('/'));
    if (!(await exists(parent)))
      throw new WorkspaceError('NOT_FOUND', 'The folder for this file does not exist.');

    if (baseRevision !== undefined) {
      const current = await this.revisionAt(full);
      if (baseRevision === null ? current : current?.revision !== baseRevision) {
        let currentData: unknown;
        try {
          currentData = current ? JSON.parse(current.text) : undefined;
        } catch {
          currentData = undefined;
        }
        throw new WorkspaceError(
          'CONFLICT',
          current ? `${path} changed on disk since it was opened.` : `${path} was deleted on disk.`,
          current ? { revision: current.revision, data: currentData } : { deleted: true },
        );
      }
    }
    const text = serializeFormatFile(file);
    await writeAtomic(full, text);
    if (kind === 'workspace') this.name = file.name;
    return { revision: revisionOf(text) };
  }

  /** Creates a collection (parent `''`), a folder or a request, named from `name`. Returns the new path. */
  async create(
    type: 'collection' | 'folder' | 'request',
    parentPath: string,
    name: string,
    data?: Partial<RequestFile>,
  ): Promise<FileRead> {
    const clean = typeof name === 'string' ? name.trim() : '';
    if (!clean) throw new WorkspaceError('BAD_FORMAT', 'A name is required.');
    const parentSegments = pathSegments(parentPath);

    if (type === 'collection') {
      if (parentSegments.length !== 0)
        throw new WorkspaceError('BAD_PATH', 'Collections live at the top level.');
      const dir = await resolveInside(this.root, COLLECTIONS_DIR);
      await mkdir(dir, { recursive: true });
      const slug = uniqueName(slugify(clean, 'collection'), await this.namesIn(dir));
      await mkdir(join(dir, slug));
      const path = `${COLLECTIONS_DIR}/${slug}/${COLLECTION_FILE}`;
      const file: CollectionFile = { pigeonlab: 1, type: 'collection', name: clean };
      const { revision } = await this.write(path, file, null);
      return { path, revision, data: file };
    }

    if (parentSegments[0] !== COLLECTIONS_DIR || parentSegments.length < 2) {
      throw new WorkspaceError('BAD_PATH', 'Folders and requests go inside a collection.');
    }
    if (parentSegments.length >= MAX_DEPTH)
      throw new WorkspaceError('BAD_PATH', 'Folders are nested too deeply.');
    const dir = await resolveInside(this.root, parentPath);
    if (!(await exists(dir)) || !(await stat(dir)).isDirectory()) {
      throw new WorkspaceError('NOT_FOUND', 'That collection or folder does not exist.');
    }

    if (type === 'folder') {
      const slug = uniqueName(slugify(clean, 'folder'), await this.namesIn(dir));
      await mkdir(join(dir, slug));
      const path = `${parentPath}/${slug}/${FOLDER_FILE}`;
      const file: FolderFile = { pigeonlab: 1, type: 'folder', name: clean };
      const { revision } = await this.write(path, file, null);
      return { path, revision, data: file };
    }

    const slug = uniqueName(slugify(clean, 'request'), await this.namesIn(dir), REQUEST_SUFFIX);
    const path = `${parentPath}/${slug}`;
    const file: RequestFile = { method: 'GET', url: '', ...data, pigeonlab: 1, type: 'request', name: clean };
    const { revision } = await this.write(path, file, null);
    return { path, revision, data: file };
  }

  /** The names in a folder, lowercased, so new slugs never clash even on macOS or Windows. */
  private async namesIn(dir: string): Promise<(candidate: string) => boolean> {
    let names: Set<string>;
    try {
      names = new Set((await readdir(dir)).map((n) => n.toLowerCase()));
    } catch {
      names = new Set();
    }
    return (candidate) => names.has(candidate.toLowerCase());
  }

  /** Deletes a request file, or a collection or folder directory with everything in it. */
  async remove(path: string): Promise<void> {
    const segments = pathSegments(path);
    if (segments[0] !== COLLECTIONS_DIR || segments.length < 2) {
      throw new WorkspaceError('BAD_PATH', 'Only collections, folders and requests can be deleted.');
    }
    const full = await resolveInside(this.root, path);
    let info;
    try {
      info = await lstat(full);
    } catch {
      return; // already gone
    }
    if (info.isDirectory()) {
      // Only a collection directory or a folder inside one: never an arbitrary path.
      if (segments.length === 2 && !(await exists(join(full, COLLECTION_FILE)))) {
        throw new WorkspaceError('BAD_PATH', 'Not a collection.');
      }
      await rm(full, { recursive: true });
    } else if (info.isFile() && kindOf(segments) === 'request') {
      await unlink(full);
    } else {
      throw new WorkspaceError('BAD_PATH', 'Only collections, folders and requests can be deleted.');
    }
  }

  /** Collections, folders and requests, sorted folders first then by name. Links are not followed. */
  async tree(): Promise<TreeNode[]> {
    const budget = { nodes: 0 };
    const top = join(this.root, COLLECTIONS_DIR);
    const collections: TreeNode[] = [];
    for (const entry of await this.entries(top)) {
      if (!entry.isDirectory()) continue;
      const dir = join(top, entry.name);
      const path = toPosix(relative(this.root, dir));
      const meta = await this.meta(dir, COLLECTION_FILE, 'collection');
      if (!meta) continue; // not a collection: leave it alone
      collections.push({ type: 'collection', path, ...meta, children: await this.children(dir, 1, budget) });
    }
    return collections.sort(byName);
  }

  private async entries(dir: string) {
    try {
      return (await readdir(dir, { withFileTypes: true })).filter((e) => !e.name.startsWith('.'));
    } catch {
      return [];
    }
  }

  private async meta(dir: string, file: string, kind: 'collection' | 'folder') {
    let text: string;
    try {
      text = await readFile(join(dir, file), 'utf8');
    } catch {
      return kind === 'folder' ? { name: basename(dir) } : undefined;
    }
    try {
      return { name: parseFormatFile(JSON.parse(text), kind).name };
    } catch (err) {
      return { name: basename(dir), error: err instanceof Error ? err.message : 'Invalid file.' };
    }
  }

  private async children(dir: string, depth: number, budget: { nodes: number }): Promise<TreeNode[]> {
    if (depth > MAX_DEPTH) return [];
    const nodes: TreeNode[] = [];
    for (const entry of await this.entries(dir)) {
      if (++budget.nodes > MAX_NODES) break;
      const full = join(dir, entry.name);
      const path = toPosix(relative(this.root, full));
      if (entry.isDirectory()) {
        const meta = (await this.meta(full, FOLDER_FILE, 'folder')) ?? { name: entry.name };
        nodes.push({ type: 'folder', path, ...meta, children: await this.children(full, depth + 1, budget) });
      } else if (entry.isFile() && entry.name.endsWith(REQUEST_SUFFIX)) {
        try {
          const file = parseFormatFile(JSON.parse(await readFile(full, 'utf8')), 'request') as RequestFile;
          nodes.push({ type: 'request', path, name: file.name, method: file.method.toUpperCase() });
        } catch (err) {
          const name = entry.name.slice(0, -REQUEST_SUFFIX.length);
          nodes.push({
            type: 'request',
            path,
            name,
            error: err instanceof Error ? err.message : 'Invalid file.',
          });
        }
      }
    }
    return nodes.sort(byName);
  }

  /**
   * A cheap hash of every format file's path, size and modification time. The UI polls it and
   * offers to reload when it changes without the UI having saved anything (FR-COL-5).
   */
  async fingerprint(): Promise<string> {
    const hash = createHash('sha256');
    const walk = async (dir: string, depth: number): Promise<void> => {
      if (depth > MAX_DEPTH) return;
      for (const entry of await this.entries(dir)) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
          hash.update(`d:${full}\n`);
          await walk(full, depth + 1);
        } else if (entry.isFile() && entry.name.endsWith('.json')) {
          try {
            const info = await stat(full);
            hash.update(`f:${full}:${info.size}:${info.mtimeMs}\n`);
          } catch {
            // vanished mid-walk: the next poll sees it
          }
        }
      }
    };
    try {
      const marker = await stat(join(this.root, WORKSPACE_FILE));
      hash.update(`w:${marker.size}:${marker.mtimeMs}\n`);
    } catch {
      hash.update('w:missing\n');
    }
    await walk(join(this.root, COLLECTIONS_DIR), 0);
    return hash.digest('hex').slice(0, 16);
  }
}

const ORDER = { folder: 0, request: 1, collection: 0 } as const;
function byName(a: TreeNode, b: TreeNode): number {
  return (
    ORDER[a.type] - ORDER[b.type] ||
    a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }) ||
    a.path.localeCompare(b.path)
  );
}
