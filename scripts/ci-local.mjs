#!/usr/bin/env node
// Runs the CI workflow's steps on this machine, in the same order, stopping at the first failure.
// Run it before opening a PR: `npm run ci:local`. Keep it in step with .github/workflows/ci.yml.
// It also runs actionlint on the workflow files, which CI itself does not.
//
// Options:
//   --skip-install   skip `npm ci` (faster when dependencies are already installed)
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const IS_WINDOWS = process.platform === 'win32';
const args = new Set(process.argv.slice(2));
const results = [];

function hasCommand(name) {
  const probe = IS_WINDOWS ? spawnSync('where', [name]) : spawnSync('sh', ['-c', `command -v ${name}`]);
  return probe.status === 0;
}

/** Runs one command; returns true on success. npm needs a shell on Windows. */
function exec(command, commandArgs, options = {}) {
  const useShell = IS_WINDOWS && command === 'npm';
  const result = useShell
    ? spawnSync([command, ...commandArgs].join(' '), { cwd: ROOT, stdio: 'inherit', shell: true, ...options })
    : spawnSync(command, commandArgs, { cwd: ROOT, stdio: 'inherit', ...options });
  return result.status === 0;
}

function summary() {
  console.log('\n── ci:local summary ──');
  for (const r of results) console.log(`  ${r.ok ? '✔' : '✘'} ${r.name}${r.note ? ` (${r.note})` : ''}`);
}

function step(name, fn) {
  console.log(`\n▶ ${name}`);
  const started = Date.now();
  const ok = fn();
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  results.push({ name, ok, note: `${seconds}s` });
  if (!ok) {
    summary();
    console.error(`\n✘ "${name}" failed. Fix it before opening a PR.`);
    process.exit(1);
  }
}

function skip(name, reason) {
  console.log(`\n○ ${name}: skipped (${reason})`);
  results.push({ name, ok: true, note: `skipped: ${reason}` });
}

// Tools CI has that a fresh machine may not.
const missing = [
  'actionlint',
  ...(existsSync(join(ROOT, 'scripts/install.sh')) ? ['shellcheck'] : []),
].filter((tool) => !hasCommand(tool));
if (missing.length > 0) {
  console.error(
    `Missing tools: ${missing.join(', ')}.\n` +
      '  macOS:   brew install actionlint shellcheck\n' +
      '  Linux:   install shellcheck with your package manager; actionlint from https://github.com/rhysd/actionlint\n' +
      '  Windows: winget install koalaman.shellcheck; actionlint from https://github.com/rhysd/actionlint',
  );
  process.exit(1);
}

if (args.has('--skip-install')) skip('npm ci', '--skip-install');
else step('npm ci', () => exec('npm', ['ci']));

step('actionlint (workflow files)', () => exec('actionlint', []));
step('lint (ESLint)', () => exec('npm', ['run', 'lint']));
step('format (Prettier)', () => exec('npm', ['run', 'format:check']));
if (existsSync(join(ROOT, 'scripts/install.sh'))) {
  step('shellcheck install.sh', () => exec('shellcheck', ['scripts/install.sh']));
}
step('typecheck', () => exec('npm', ['run', 'typecheck']));
step('test', () => exec('npm', ['test']));
step('build', () => exec('npm', ['run', 'build']));
step('smoke test', () => exec(process.execPath, ['scripts/ci-smoke.mjs']));

// Same as the CI `install` job: a real install from this commit, the way users run it.
if (!existsSync(join(ROOT, 'scripts/install.sh'))) {
  skip('install from this commit', 'no scripts/install.sh on this branch');
} else if (IS_WINDOWS) {
  skip('install from this commit', 'install.sh is for macOS and Linux; install.ps1 runs in CI');
} else {
  const branch = spawnSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
    cwd: ROOT,
    encoding: 'utf8',
  }).stdout.trim();
  const dirty = spawnSync('git', ['status', '--porcelain'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim();
  if (dirty)
    console.warn('\n! Uncommitted changes: the install test clones the last commit, not your working tree.');

  const temp = mkdtempSync(join(tmpdir(), 'pigeonlab-ci-'));
  const installDir = join(temp, 'pigeonlab');
  const env = {
    ...process.env,
    PIGEONLAB_REPO: ROOT,
    PIGEONLAB_REF: branch,
    PIGEONLAB_DIR: installDir,
    PIGEONLAB_DATA_DIR: join(temp, 'data'),
    PIGEONLAB_NO_START: '1',
  };
  try {
    step(
      'install (cat install.sh | bash)',
      () => branch !== 'HEAD' && exec('bash', ['-c', 'cat scripts/install.sh | bash'], { env }),
    );
    step('installed copy starts and answers', () =>
      exec(process.execPath, ['scripts/ci-smoke.mjs'], { cwd: installDir, env }),
    );
    step(
      'refuses to install over an existing install',
      () => !exec('bash', ['-c', 'cat scripts/install.sh | bash'], { env, stdio: 'ignore' }),
    );
    step('uninstall removes the folder and data', () => {
      const ok = exec(
        process.execPath,
        [join(installDir, 'scripts/setup.mjs'), 'uninstall', '--purge', '--yes'],
        {
          cwd: temp,
          env,
        },
      );
      return ok && !existsSync(installDir) && !existsSync(env.PIGEONLAB_DATA_DIR);
    });
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

summary();
console.log('\n✔ All local CI steps passed. Windows-only steps still run in CI.');
