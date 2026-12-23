// Pure helpers for setup.mjs. No dependencies: this runs before `npm install`.
import { isAbsolute, parse, posix, resolve, win32 } from 'node:path';

export const MIN_NODE_MAJOR = 22;
export const INSTALL_MARKER = '.pigeonlab-install';
export const COMMANDS = ['install', 'start', 'update', 'uninstall', 'help'];

const FLAGS = new Set(['--no-open', '--no-start', '--purge', '--yes', '--help', '--mark-installed']);

/** Parses `[command] [flags]`. Unknown input becomes an error, never a guess. */
export function parseArgs(argv) {
  const flags = new Set();
  let command;
  for (const arg of argv) {
    if (arg.startsWith('-')) {
      if (arg === '-h') flags.add('--help');
      else if (FLAGS.has(arg)) flags.add(arg);
      else return { error: `Unknown option: ${arg}` };
    } else if (command === undefined) {
      if (!COMMANDS.includes(arg)) return { error: `Unknown command: ${arg}` };
      command = arg;
    } else {
      return { error: `Unexpected argument: ${arg}` };
    }
  }
  if (flags.has('--help')) command = 'help';
  return { command: command ?? 'start', flags };
}

/** Whether this Node version is supported. */
export function nodeVersionOk(version, min = MIN_NODE_MAJOR) {
  const major = Number(String(version).replace(/^v/, '').split('.')[0]);
  return Number.isInteger(major) && major >= min;
}

/** The user data folder (spec §6): history and settings live here, never in a workspace. */
export function dataDir({ platform, env, home }) {
  if (env.PIGEONLAB_DATA_DIR) return resolve(env.PIGEONLAB_DATA_DIR);
  // Use the target platform's path rules, not the host's, so the result is right for `platform`.
  if (platform === 'win32')
    return win32.join(env.APPDATA || win32.join(home, 'AppData', 'Roaming'), 'PigeonLab');
  return posix.join(home, '.pigeonlab');
}

/** Finds the URL in the server's ready line (`PigeonLab is running at http://…`). */
export function parseReadyUrl(line) {
  const match = /PigeonLab is running at (http:\/\/127\.0\.0\.1:\d+)\b/.exec(line);
  return match ? match[1] : null;
}

/** The command that opens a URL in the default browser, or null if we should not try. */
export function openCommand(platform, url) {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/?$/.test(url)) return null; // only ever our own URL
  if (platform === 'darwin') return { cmd: 'open', args: [url] };
  if (platform === 'win32') return { cmd: 'rundll32', args: ['url.dll,FileProtocolHandler', url] };
  return { cmd: 'xdg-open', args: [url] };
}

/** Whether to skip opening the browser. */
export function shouldOpenBrowser(flags, env) {
  return !flags.has('--no-open') && !env.CI && env.PIGEONLAB_NO_OPEN !== '1';
}

/**
 * Whether `uninstall` may delete the whole app folder. Only folders the installer created qualify:
 * the marker must exist and name this exact folder, and the folder must not be a home or root folder.
 */
export function canRemoveAppDir({ appDir, home, markerContent }) {
  if (!isAbsolute(appDir) || markerContent == null) return false;
  const dir = resolve(appDir);
  if (dir === resolve(home) || dir === parse(dir).root) return false;
  return resolve(String(markerContent).trim()) === dir;
}
