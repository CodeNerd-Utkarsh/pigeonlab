/**
 * PigeonLab request engine.
 *
 * This package must not depend on any UI or server code, so a future desktop app can reuse it
 * (spec §4, ADR 0001). Request sending lands in M1 (#7–#10).
 */

export const ENGINE_VERSION = '0.0.0';

/** Default `User-Agent` sent with every request unless the user overrides it (FR-UI-5). */
export function defaultUserAgent(version: string = ENGINE_VERSION): string {
  return `PigeonLab/${version}`;
}
