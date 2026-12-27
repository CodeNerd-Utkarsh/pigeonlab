import { createHash, randomBytes } from 'node:crypto';
import {
  chmod,
  cp,
  lstat,
  mkdir,
  open,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  stat,
  unlink,
} from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';
import {
  COLLECTIONS_DIR,
  ENVIRONMENTS_DIR,
  ENVIRONMENT_SUFFIX,
  COLLECTION_FILE,
  FOLDER_FILE,
  FormatError,
  inheritFrom,
  REQUEST_SUFFIX,
  SECRETS_DIR,
  WORKSPACE_FILE,
  parseFormatFile,
  serializeFormatFile,
  slugify,
  uniqueName,
  type CollectionFile,
  type FolderFile,
  type EnvironmentFile,
  type VariableLevel,
  type Container,
  type Inherited,
  type FormatFile,
  type RequestFile,
  type WorkspaceFile,
  type Variable,
  type BundleFile,
  type BundleItem,
  parseBundle,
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
/** Request and environment files are named `<slug><suffix>`; the rest have fixed names. */
const SUFFIX = { request: REQUEST_SUFFIX, environment: ENVIRONMENT_SUFFIX } as const;
const isNamedFile = (kind: FormatFile['type'] | undefined): kind is 'request' | 'environment' =>
  kind === 'request' || kind === 'environment';

/**
 * The secrets file for a file that may hold secret variables: the globals in pigeonlab.json or an
 * environment (FR-ENV-5). Undefined for other files.
 */
export function secretsPathFor(path: string): string | undefined {
  const segments = pathSegments(path);
  const kind = kindOf(segments);
  if (kind === 'workspace') return `${SECRETS_DIR}/globals.secrets.json`;
  if (kind === 'environment') {
    return `${SECRETS_DIR}/env-${segments.at(-1)!.slice(0, -ENVIRONMENT_SUFFIX.length)}.secrets.json`;
  }
  return undefined;
}

export function kindOf(segments: string[]): FormatFile['type'] | undefined {
  const name = segments.at(-1);
  if (segments.length === 1 && name === WORKSPACE_FILE) return 'workspace';
  if (segments[0] === ENVIRONMENTS_DIR) {
    return segments.length === 2 &&
      name?.endsWith(ENVIRONMENT_SUFFIX) &&
      name.length > ENVIRONMENT_SUFFIX.length
      ? 'environment'
      : undefined;
  }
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
    let data: FormatFile;
    try {
      data = parseFormatFile(JSON.parse(text), kind);
    } catch (err) {
      throw new WorkspaceError(
        'BAD_FORMAT',
        `${path}: ${err instanceof Error ? err.message : 'invalid JSON'}`,
      );
    }
    return { path, revision: revisionOf(text), data: await this.withSecrets(path, data) };
  }

  /** Fills in secret values from `.pigeonlab/` (FR-ENV-5). A missing value reads as empty. */
  private async withSecrets(path: string, data: FormatFile): Promise<FormatFile> {
    const secretsPath = secretsPathFor(path);
    const variables = 'variables' in data ? (data.variables as Variable[] | undefined) : undefined;
    if (!secretsPath || !variables?.some((v) => v.secret)) return data;
    let values: Record<string, unknown> = {};
    try {
      const parsed: unknown = JSON.parse(await readFile(await resolveInside(this.root, secretsPath), 'utf8'));
      if (parsed && typeof parsed === 'object' && 'values' in parsed)
        values = (parsed as { values: Record<string, unknown> }).values;
    } catch {
      // No secrets file yet, or unreadable: the values are simply not set on this machine.
    }
    return {
      ...data,
      variables: variables.map((v) =>
        v.secret ? { ...v, value: typeof values[v.name] === 'string' ? (values[v.name] as string) : '' } : v,
      ),
    } as FormatFile;
  }

  /**
   * Moves secret values out of a file into its secrets file (mode 600, in a folder git ignores), and
   * returns the file to write with those values emptied (FR-ENV-5).
   */
  private async splitSecrets(path: string, file: FormatFile): Promise<FormatFile> {
    const secretsPath = secretsPathFor(path);
    if (!secretsPath) return file;
    const variables = 'variables' in file ? (file.variables as Variable[] | undefined) : undefined;
    const secrets = (variables ?? []).filter((v) => v.secret);
    const full = await resolveInside(this.root, secretsPath);
    if (secrets.length === 0) {
      await unlink(full).catch(() => undefined);
      return file;
    }
    const dir = await resolveInside(this.root, SECRETS_DIR);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    if (!(await exists(join(dir, '.gitignore')))) {
      await writeAtomic(join(dir, '.gitignore'), '# Local secrets and state: never commit.\n*\n');
    }
    const values = Object.fromEntries(secrets.map((v) => [v.name, v.value]));
    await writeAtomic(full, `${JSON.stringify({ values }, null, 2)}\n`, 0o600);
    await chmod(full, 0o600);
    return {
      ...file,
      variables: variables!.map((v) => (v.secret ? { ...v, value: '' } : v)),
    } as FormatFile;
  }

  private async removeSecrets(path: string): Promise<void> {
    const secretsPath = secretsPathFor(path);
    if (secretsPath) await unlink(await resolveInside(this.root, secretsPath)).catch(() => undefined);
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
    const text = serializeFormatFile(await this.splitSecrets(path, file));
    await writeAtomic(full, text);
    if (kind === 'workspace') this.name = file.name;
    return { revision: revisionOf(text) };
  }

  /** Creates a collection (parent `''`), a folder or a request, named from `name`. Returns the new path. */
  async create(
    type: 'collection' | 'folder' | 'request' | 'environment',
    parentPath: string,
    name: string,
    data?: Partial<RequestFile> | Partial<EnvironmentFile>,
  ): Promise<FileRead> {
    const clean = typeof name === 'string' ? name.trim() : '';
    if (!clean) throw new WorkspaceError('BAD_FORMAT', 'A name is required.');
    const parentSegments = pathSegments(parentPath);

    if (type === 'environment') {
      // Parent '' or 'environments' (duplicate passes the file's own folder).
      if (
        parentSegments.length > 1 ||
        (parentSegments.length === 1 && parentSegments[0] !== ENVIRONMENTS_DIR)
      ) {
        throw new WorkspaceError('BAD_PATH', 'Environments live at the top level.');
      }
      const dir = await resolveInside(this.root, ENVIRONMENTS_DIR);
      await mkdir(dir, { recursive: true });
      const slug = uniqueName(slugify(clean, 'environment'), await this.namesIn(dir), ENVIRONMENT_SUFFIX);
      const path = `${ENVIRONMENTS_DIR}/${slug}`;
      // Fixed key order (pigeonlab, type, name first) keeps diffs small.
      const file: EnvironmentFile = {
        pigeonlab: 1,
        type: 'environment',
        name: clean,
        variables: (data as Partial<EnvironmentFile> | undefined)?.variables ?? [],
      };
      const { revision } = await this.write(path, file, null);
      return { path, revision, data: file };
    }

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
    const file: RequestFile = {
      method: 'GET',
      url: '',
      ...(data as Partial<RequestFile> | undefined),
      pigeonlab: 1,
      type: 'request',
      name: clean,
    };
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

  /** Where a collection's or folder's metadata lives: `collection.json` at depth 2, else `folder.json`. */
  private metaPath(dirSegments: string[]): string {
    return [...dirSegments, dirSegments.length === 2 ? COLLECTION_FILE : FOLDER_FILE].join('/');
  }

  /** Reads a collection's or folder's metadata; a folder without `folder.json` gets a default one. */
  private async readMeta(
    dirSegments: string[],
  ): Promise<{ path: string; revision: string | null; data: Container & { type: 'collection' | 'folder' } }> {
    const path = this.metaPath(dirSegments);
    try {
      const read = await this.read(path);
      return { path, revision: read.revision, data: read.data as CollectionFile | FolderFile };
    } catch (err) {
      if (err instanceof WorkspaceError && err.code === 'NOT_FOUND' && dirSegments.length > 2) {
        return {
          path,
          revision: null,
          data: { pigeonlab: 1, type: 'folder', name: dirSegments.at(-1) ?? 'Folder' },
        };
      }
      throw err;
    }
  }

  /** Checks that a path is a collection or folder directory and returns its segments. */
  private async containerDir(path: string): Promise<string[]> {
    const segments = pathSegments(path);
    if (segments[0] !== COLLECTIONS_DIR || segments.length < 2) {
      throw new WorkspaceError('BAD_PATH', 'Not a collection or folder.');
    }
    const full = await resolveInside(this.root, path);
    let info;
    try {
      info = await lstat(full);
    } catch {
      throw new WorkspaceError('NOT_FOUND', `${path} was not found.`);
    }
    if (!info.isDirectory()) throw new WorkspaceError('BAD_PATH', 'Not a collection or folder.');
    if (segments.length === 2 && !(await exists(join(full, COLLECTION_FILE)))) {
      throw new WorkspaceError('BAD_PATH', 'Not a collection.');
    }
    return segments;
  }

  /**
   * Renames a collection, folder or request: the name inside its file and its file or folder name
   * (FR-COL-2). Returns the new path; requests in a renamed folder move with it.
   */
  async rename(path: string, name: string): Promise<{ path: string; revision?: string }> {
    const clean = typeof name === 'string' ? name.trim() : '';
    if (!clean) throw new WorkspaceError('BAD_FORMAT', 'A name is required.');
    const segments = pathSegments(path);

    const fileKind = kindOf(segments);
    if (isNamedFile(fileKind)) {
      const suffix = SUFFIX[fileKind];
      const read = await this.read(path);
      const dir = segments.slice(0, -1);
      const current = segments.at(-1) ?? '';
      const base = slugify(clean, fileKind);
      const taken = await this.namesIn(await resolveInside(this.root, dir.join('/')));
      const file =
        `${base}${suffix}`.toLowerCase() === current.toLowerCase()
          ? current
          : uniqueName(base, taken, suffix);
      const to = [...dir, file].join('/');
      if (to !== path) {
        await rename(await resolveInside(this.root, path), await resolveInside(this.root, to));
      }
      // The name lives in the file, so its revision changes: open tabs need the new one.
      const { revision } = await this.write(to, { ...read.data, name: clean });
      if (to !== path) await this.removeSecrets(path);
      return { path: to, revision };
    }

    const dir = await this.containerDir(path);
    const meta = await this.readMeta(dir);
    const parent = dir.slice(0, -1);
    const current = dir.at(-1) ?? '';
    const base = slugify(clean, dir.length === 2 ? 'collection' : 'folder');
    const taken = await this.namesIn(await resolveInside(this.root, parent.join('/')));
    const slug = base.toLowerCase() === current.toLowerCase() ? current : uniqueName(base, taken);
    const to = [...parent, slug].join('/');
    if (to !== path) await rename(await resolveInside(this.root, path), await resolveInside(this.root, to));
    await this.write(this.metaPath([...parent, slug]), { ...meta.data, name: clean });
    return { path: to };
  }

  /** Copies a request, folder or collection next to itself, named "<name> copy" (FR-COL-2). */
  async duplicate(path: string): Promise<{ path: string }> {
    const segments = pathSegments(path);
    const fileKind = kindOf(segments);
    if (isNamedFile(fileKind)) {
      const read = await this.read(path);
      const created = await this.create(
        fileKind,
        segments.slice(0, -1).join('/'),
        `${read.data.name} copy`,
        read.data as RequestFile | EnvironmentFile,
      );
      return { path: created.path };
    }
    const dir = await this.containerDir(path);
    const meta = await this.readMeta(dir);
    const parent = dir.slice(0, -1);
    const name = `${meta.data.name} copy`;
    const slug = uniqueName(
      slugify(name),
      await this.namesIn(await resolveInside(this.root, parent.join('/'))),
    );
    const to = [...parent, slug].join('/');
    await cp(await resolveInside(this.root, path), await resolveInside(this.root, to), {
      recursive: true,
      errorOnExist: true,
      force: false,
      // Never copy links: they could point outside the workspace.
      filter: async (source) => !(await lstat(source)).isSymbolicLink(),
    });
    await this.write(this.metaPath([...parent, slug]), { ...meta.data, name });
    return { path: to };
  }

  /** Moves a request or folder into another collection or folder (FR-COL-2, drag and drop). */
  async move(path: string, parentPath: string): Promise<{ path: string }> {
    const segments = pathSegments(path);
    const isRequest = kindOf(segments) === 'request';
    if (!isRequest) {
      const dir = await this.containerDir(path);
      if (dir.length === 2) throw new WorkspaceError('BAD_PATH', 'Collections cannot be moved into others.');
    }
    const target = await this.containerDir(parentPath);
    if (parentPath === path || parentPath.startsWith(`${path}/`)) {
      throw new WorkspaceError('BAD_PATH', 'A folder cannot move into itself.');
    }
    if (target.length + (isRequest ? 0 : 1) > MAX_DEPTH)
      throw new WorkspaceError('BAD_PATH', 'Folders are nested too deeply.');
    const current = segments.at(-1) ?? '';
    if (segments.slice(0, -1).join('/') === parentPath) return { path }; // already there
    const taken = await this.namesIn(await resolveInside(this.root, parentPath));
    const name = isRequest
      ? uniqueName(current.slice(0, -REQUEST_SUFFIX.length), taken, REQUEST_SUFFIX)
      : uniqueName(current, taken);
    const to = `${parentPath}/${name}`;
    await rename(await resolveInside(this.root, path), await resolveInside(this.root, to));
    return { path: to };
  }

  /** The headers and auth a request (or a folder) gets from the collection and folders around it (FR-COL-3). */
  async inherited(path: string): Promise<Inherited> {
    const segments = pathSegments(path);
    if (segments[0] !== COLLECTIONS_DIR || segments.length < 2)
      throw new WorkspaceError('BAD_PATH', 'Not inside a collection.');
    // The containers above `path` (a request file or a folder), from the collection inwards.
    const last = segments.length - 1;
    const chain: Container[] = [];
    for (let depth = 2; depth <= last; depth++) {
      try {
        chain.push((await this.readMeta(segments.slice(0, depth))).data);
      } catch (err) {
        if (!(err instanceof WorkspaceError && err.code === 'NOT_FOUND')) throw err;
      }
    }
    return inheritFrom(chain);
  }

  /** The workspace's environments, by name (FR-ENV-1). */
  async environments(): Promise<{ path: string; name: string; error?: string }[]> {
    const list: { path: string; name: string; error?: string }[] = [];
    for (const entry of await this.entries(join(this.root, ENVIRONMENTS_DIR))) {
      if (!entry.isFile() || !entry.name.endsWith(ENVIRONMENT_SUFFIX)) continue;
      const path = `${ENVIRONMENTS_DIR}/${entry.name}`;
      try {
        list.push({ path, name: (await this.read(path)).data.name });
      } catch (err) {
        list.push({
          path,
          name: entry.name.slice(0, -ENVIRONMENT_SUFFIX.length),
          error: err instanceof Error ? err.message : 'Invalid file.',
        });
      }
    }
    return list.sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }),
    );
  }

  /**
   * The variable levels for a request, outermost first: globals, the environment, the collection
   * and each folder (FR-ENV-2). The request's own variables are added by the caller, which has its
   * unsaved edits. `path` may be empty (an unsaved request: globals and environment only).
   */
  async variables(path: string, environmentPath?: string): Promise<VariableLevel[]> {
    const levels: VariableLevel[] = [];
    const workspace = await this.read(WORKSPACE_FILE);
    levels.push({ scope: 'global', name: 'Globals', variables: workspace.data.variables ?? [] });
    if (environmentPath) {
      if (kindOf(pathSegments(environmentPath)) !== 'environment')
        throw new WorkspaceError('BAD_PATH', 'Not an environment.');
      const env = await this.read(environmentPath);
      levels.push({ scope: 'environment', name: env.data.name, variables: env.data.variables ?? [] });
    }
    const segments = pathSegments(path);
    if (segments[0] === COLLECTIONS_DIR && segments.length >= 2) {
      for (let depth = 2; depth < segments.length; depth++) {
        try {
          const meta = await this.readMeta(segments.slice(0, depth));
          levels.push({
            scope: depth === 2 ? 'collection' : 'folder',
            name: meta.data.name,
            variables: meta.data.variables ?? [],
          });
        } catch (err) {
          if (!(err instanceof WorkspaceError && err.code === 'NOT_FOUND')) throw err;
        }
      }
    }
    return levels;
  }

  /** Deletes a request file, or a collection or folder directory with everything in it. */
  async remove(path: string): Promise<void> {
    const segments = pathSegments(path);
    if (kindOf(segments) === 'environment') {
      await unlink(await resolveInside(this.root, path)).catch((err: NodeJS.ErrnoException) => {
        if (err.code !== 'ENOENT') throw err;
      });
      await this.removeSecrets(path);
      return;
    }
    if (segments[0] !== COLLECTIONS_DIR || segments.length < 2) {
      throw new WorkspaceError(
        'BAD_PATH',
        'Only collections, folders, requests and environments can be deleted.',
      );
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
  /** A collection as one bundle file, folders and requests included (FR-IMP-3). */
  async exportBundle(collectionPath: string): Promise<BundleFile> {
    const segments = pathSegments(collectionPath);
    if (segments[0] !== COLLECTIONS_DIR || segments.length !== 2) {
      throw new WorkspaceError('BAD_PATH', 'Only a whole collection can be exported.');
    }
    const node = (await this.tree()).find((n) => n.path === segments.join('/'));
    if (!node) throw new WorkspaceError('NOT_FOUND', 'That collection does not exist.');
    const itemsOf = async (children: TreeNode[] | undefined): Promise<BundleItem[]> => {
      const items: BundleItem[] = [];
      for (const child of children ?? []) {
        if (child.error) continue; // unreadable files are left out, not guessed at
        if (child.type === 'request') {
          items.push((await this.read(child.path)).data as RequestFile);
        } else {
          const meta = await this.readMeta(pathSegments(child.path));
          items.push({ ...(meta.data as FolderFile), items: await itemsOf(child.children) });
        }
      }
      return items;
    };
    const meta = await this.readMeta(segments);
    return {
      pigeonlab: 1,
      type: 'bundle',
      exportedAt: new Date().toISOString(),
      collection: { ...(meta.data as CollectionFile), items: await itemsOf(node.children) },
    };
  }

  /** Adds a bundle as a new collection; its name gets a number if taken (FR-IMP-3). */
  async importBundle(value: unknown): Promise<{ path: string; requests: number }> {
    let bundle: BundleFile;
    try {
      bundle = parseBundle(value);
    } catch (err) {
      throw new WorkspaceError('BAD_FORMAT', err instanceof FormatError ? err.message : 'Invalid bundle.');
    }
    let requests = 0;
    const { items: _items, ...collection } = bundle.collection;
    const created = await this.create('collection', '', collection.name);
    const dir = dirname(created.path).split(sep).join('/');
    await this.write(created.path, { ...collection, name: collection.name.trim() });
    const add = async (items: BundleItem[], parent: string): Promise<void> => {
      for (const item of items) {
        if (item.type === 'folder') {
          const { items: children, ...folder } = item;
          const made = await this.create('folder', parent, folder.name);
          await this.write(made.path, { ...folder, name: folder.name.trim() });
          await add(children, made.path.slice(0, -(FOLDER_FILE.length + 1)));
        } else {
          await this.create('request', parent, item.name, item);
          requests++;
        }
      }
    };
    await add(bundle.collection.items, dir);
    return { path: dir, requests };
  }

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
    await walk(join(this.root, ENVIRONMENTS_DIR), 0);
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
