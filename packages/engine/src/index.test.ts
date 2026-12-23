import { describe, expect, it } from 'vitest';
import { ENGINE_VERSION, defaultUserAgent } from './index.js';

describe('defaultUserAgent', () => {
  it('uses the engine version by default', () => {
    expect(defaultUserAgent()).toBe(`PigeonLab/${ENGINE_VERSION}`);
  });

  it('accepts an explicit version', () => {
    expect(defaultUserAgent('1.2.3')).toBe('PigeonLab/1.2.3');
  });
});
