import { describe, expect, it } from 'vitest';
import {
  canRemoveAppDir,
  dataDir,
  nodeVersionOk,
  openCommand,
  parseArgs,
  parseReadyUrl,
  shouldOpenBrowser,
} from './setup-lib.mjs';

describe('parseArgs', () => {
  it('defaults to start', () => {
    expect(parseArgs([])).toEqual({ command: 'start', flags: new Set() });
  });

  it('reads a command and flags', () => {
    const { command, flags } = parseArgs(['uninstall', '--purge', '--yes']);
    expect(command).toBe('uninstall');
    expect([...flags]).toEqual(['--purge', '--yes']);
  });

  it('accepts --mark-installed for the installers', () => {
    expect(parseArgs(['install', '--mark-installed']).flags.has('--mark-installed')).toBe(true);
  });

  it('maps -h and --help to help', () => {
    expect(parseArgs(['start', '-h']).command).toBe('help');
  });

  it.each([['bogus'], ['--force'], ['start', 'extra']])('rejects %j', (...argv) => {
    expect(parseArgs(argv).error).toBeTruthy();
  });
});

describe('nodeVersionOk', () => {
  it.each([
    ['v22.0.0', true],
    ['24.8.0', true],
    ['v20.18.1', false],
    ['nonsense', false],
  ])('%s → %s', (version, ok) => {
    expect(nodeVersionOk(version)).toBe(ok);
  });
});

describe('dataDir', () => {
  it('uses ~/.pigeonlab on macOS and Linux', () => {
    expect(dataDir({ platform: 'linux', env: {}, home: '/home/ada' })).toBe('/home/ada/.pigeonlab');
  });

  it('uses %APPDATA%\\PigeonLab on Windows', () => {
    const env = { APPDATA: 'C:\\Users\\ada\\AppData\\Roaming' };
    expect(dataDir({ platform: 'win32', env, home: 'C:\\Users\\ada' })).toBe(
      'C:\\Users\\ada\\AppData\\Roaming\\PigeonLab',
    );
  });

  it('falls back to the home folder on Windows when APPDATA is missing', () => {
    expect(dataDir({ platform: 'win32', env: {}, home: 'C:\\Users\\ada' })).toBe(
      'C:\\Users\\ada\\AppData\\Roaming\\PigeonLab',
    );
  });

  it('honours PIGEONLAB_DATA_DIR', () => {
    expect(dataDir({ platform: 'linux', env: { PIGEONLAB_DATA_DIR: '/tmp/pl' }, home: '/home/ada' })).toMatch(
      /pl$/,
    );
  });
});

describe('parseReadyUrl', () => {
  it('finds the URL', () => {
    expect(parseReadyUrl('PigeonLab is running at http://127.0.0.1:5200')).toBe('http://127.0.0.1:5200');
  });

  it('ignores other lines and non-loopback URLs', () => {
    expect(parseReadyUrl('Port 5199 is busy; using 5200 instead.')).toBeNull();
    expect(parseReadyUrl('PigeonLab is running at http://0.0.0.0:5199')).toBeNull();
  });
});

describe('openCommand', () => {
  const url = 'http://127.0.0.1:5199';
  it.each([
    ['darwin', 'open'],
    ['win32', 'rundll32'],
    ['linux', 'xdg-open'],
  ])('%s uses %s', (platform, cmd) => {
    expect(openCommand(platform, url)?.cmd).toBe(cmd);
  });

  it('refuses anything but our own loopback URL', () => {
    expect(openCommand('darwin', 'https://example.com')).toBeNull();
    expect(openCommand('win32', 'http://127.0.0.1:5199 & calc')).toBeNull();
  });
});

describe('shouldOpenBrowser', () => {
  it('opens by default and not in CI or with --no-open', () => {
    expect(shouldOpenBrowser(new Set(), {})).toBe(true);
    expect(shouldOpenBrowser(new Set(['--no-open']), {})).toBe(false);
    expect(shouldOpenBrowser(new Set(), { CI: 'true' })).toBe(false);
  });
});

describe('canRemoveAppDir', () => {
  const home = '/home/ada';
  it('allows the folder the installer recorded', () => {
    expect(
      canRemoveAppDir({ appDir: '/home/ada/pigeonlab', home, markerContent: '/home/ada/pigeonlab\n' }),
    ).toBe(true);
  });

  it('refuses without a marker, with a marker for another folder, or for home and root', () => {
    expect(canRemoveAppDir({ appDir: '/home/ada/pigeonlab', home, markerContent: null })).toBe(false);
    expect(canRemoveAppDir({ appDir: '/home/ada/pigeonlab', home, markerContent: '/home/ada/other' })).toBe(
      false,
    );
    expect(canRemoveAppDir({ appDir: home, home, markerContent: home })).toBe(false);
    expect(canRemoveAppDir({ appDir: '/', home, markerContent: '/' })).toBe(false);
  });
});
