#!/usr/bin/env node
// PigeonLab setup: install, start, update and uninstall on Windows, macOS and Linux (FR-INS-3..5).
// No dependencies: this runs before `npm install`.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import {
  INSTALL_MARKER,
  MIN_NODE_MAJOR,
  canRemoveAppDir,
  dataDir,
  nodeVersionOk,
  openCommand,
  parseArgs,
  parseReadyUrl,
  shouldOpenBrowser,
} from './lib/setup-lib.mjs';

const APP_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WORKSPACES = ['packages/engine', 'apps/server', 'apps/web'];
const BUILD_OUTPUTS = ['packages/engine/dist', 'apps/server/dist', 'apps/web/dist'];
const IS_WINDOWS = process.platform === 'win32';

const HELP = `PigeonLab setup

Usage: node scripts/setup.mjs [command] [options]

Commands:
  install     Install dependencies, build, create the data folder, then start
  start       Start PigeonLab and open it in your browser (default; builds first if needed)
  update      Pull the latest version, reinstall and rebuild
  uninstall   Remove installed dependencies and build output (your data is kept)
  help        Show this help

Options:
  --no-open   Do not open the browser
  --no-start  With install: do not start afterwards
  --purge     With uninstall: also delete your data folder
  --yes       With uninstall: do not ask for confirmation

Used by the installers (install.sh, install.ps1):
  --mark-installed  With install: record that the installer created this folder, so uninstall
                    may delete it

Environment:
  PIGEONLAB_PORT      Port to use (default 5199, or the next free one)
  PIGEONLAB_DATA_DIR  Data folder (default ~/.pigeonlab, or %APPDATA%\\PigeonLab on Windows)
`;

function log(message) {
  console.log(`[pigeonlab] ${message}`);
}

function fail(message) {
  console.error(`[pigeonlab] ${message}`);
  process.exit(1);
}

/** Runs a fixed command and stops setup if it fails. Never pass user input here. */
function run(command, args) {
  log(`> ${command} ${args.join(' ')}`);
  // npm is a .cmd script on Windows, which Node only runs through a shell.
  const useShell = IS_WINDOWS && command === 'npm';
  const result = useShell
    ? spawnSync([command, ...args].join(' '), { cwd: APP_DIR, stdio: 'inherit', shell: true })
    : spawnSync(command, args, { cwd: APP_DIR, stdio: 'inherit' });
  if (result.error) fail(`Could not run ${command}: ${result.error.message}`);
  if (result.status !== 0) fail(`${command} ${args.join(' ')} failed (exit code ${result.status}).`);
}

function checkNode() {
  if (!nodeVersionOk(process.versions.node)) {
    fail(
      `PigeonLab needs Node.js ${MIN_NODE_MAJOR} or later; you have ${process.versions.node}.\n` +
        '  Install the LTS version from https://nodejs.org/en/download',
    );
  }
}

function installDependencies() {
  run('npm', [existsSync(join(APP_DIR, 'package-lock.json')) ? 'ci' : 'install']);
}

function build() {
  run('npm', ['run', 'build']);
}

function isInstalled() {
  return existsSync(join(APP_DIR, 'node_modules'));
}

function isBuilt() {
  return (
    existsSync(join(APP_DIR, 'apps/server/dist/index.js')) &&
    existsSync(join(APP_DIR, 'apps/web/dist/index.html'))
  );
}

function ensureDataDir() {
  const dir = dataDir({ platform: process.platform, env: process.env, home: homedir() });
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

function openBrowser(url) {
  const command = openCommand(process.platform, url);
  if (!command) return;
  try {
    const child = spawn(command.cmd, command.args, { stdio: 'ignore', detached: true });
    child.on('error', () => log(`Open ${url} in your browser.`));
    child.unref();
  } catch {
    log(`Open ${url} in your browser.`);
  }
}

function start(flags) {
  if (!isInstalled()) installDependencies();
  if (!isBuilt()) build();
  const data = ensureDataDir();

  const server = spawn(process.execPath, [join(APP_DIR, 'apps/server/dist/index.js')], {
    cwd: APP_DIR,
    env: { ...process.env, PIGEONLAB_DATA_DIR: data },
    stdio: ['inherit', 'pipe', 'inherit'],
  });

  const openWanted = shouldOpenBrowser(flags, process.env);
  const lines = createInterface({ input: server.stdout });
  lines.on('line', (line) => {
    console.log(line);
    const url = parseReadyUrl(line);
    if (url) {
      log('Press Ctrl+C to stop.');
      if (openWanted) openBrowser(url);
    }
  });

  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => server.kill(signal));
  }
  server.on('exit', (code, signal) => process.exit(code ?? (signal ? 0 : 1)));
}

function update() {
  if (!existsSync(join(APP_DIR, '.git'))) {
    fail('This copy of PigeonLab is not a git clone, so it cannot update itself. Download it again instead.');
  }
  run('git', ['pull', '--ff-only']);
  installDependencies();
  build();
  log('Updated. Run `node scripts/setup.mjs start` to start PigeonLab.');
}

async function confirm(question) {
  if (!process.stdin.isTTY) return false;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(`${question} [y/N] `);
  rl.close();
  return /^y(es)?$/i.test(answer.trim());
}

function readMarker() {
  try {
    return readFileSync(join(APP_DIR, INSTALL_MARKER), 'utf8');
  } catch {
    return null;
  }
}

async function uninstall(flags) {
  const home = homedir();
  const data = dataDir({ platform: process.platform, env: process.env, home });
  const removeAppDir = canRemoveAppDir({ appDir: APP_DIR, home, markerContent: readMarker() });
  const purge = flags.has('--purge');

  const targets = removeAppDir
    ? [APP_DIR]
    : [
        join(APP_DIR, 'node_modules'),
        ...WORKSPACES.map((w) => join(APP_DIR, w, 'node_modules')),
        ...BUILD_OUTPUTS.map((p) => join(APP_DIR, p)),
      ];
  if (purge) targets.push(data);

  log('This will delete:');
  for (const target of targets) console.log(`  ${target}`);
  if (!purge) log(`Your data in ${data} is kept (use --purge to delete it).`);
  if (!removeAppDir)
    log(`The folder ${APP_DIR} itself is kept; delete it yourself if you no longer need it.`);

  if (!flags.has('--yes')) {
    if (!process.stdin.isTTY) fail('Refusing to uninstall without confirmation. Re-run with --yes.');
    if (!(await confirm('Continue?'))) fail('Cancelled. Nothing was deleted.');
  }

  if (removeAppDir) process.chdir(home); // cannot delete the folder we are standing in on Windows
  for (const target of targets) rmSync(target, { recursive: true, force: true });
  log('PigeonLab has been uninstalled.');
}

async function main() {
  const parsed = parseArgs(process.argv.slice(2));
  if (parsed.error) {
    console.error(`${parsed.error}\n`);
    console.error(HELP);
    process.exit(2);
  }
  const { command, flags } = parsed;
  if (command === 'help') {
    console.log(HELP);
    return;
  }

  checkNode();

  switch (command) {
    case 'install':
      if (flags.has('--mark-installed')) writeFileSync(join(APP_DIR, INSTALL_MARKER), `${APP_DIR}\n`);
      installDependencies();
      build();
      log(`Data folder: ${ensureDataDir()}`);
      if (flags.has('--no-start')) log('Installed. Run `node scripts/setup.mjs start` to start PigeonLab.');
      else start(flags);
      break;
    case 'start':
      start(flags);
      break;
    case 'update':
      update();
      break;
    case 'uninstall':
      await uninstall(flags);
      break;
  }
}

await main();
