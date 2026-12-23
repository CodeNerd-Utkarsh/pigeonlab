import { describe, expect, it } from 'vitest';
import { describeHealth } from './health.js';

describe('describeHealth', () => {
  it('describes each state', () => {
    expect(describeHealth(null)).toMatch(/Connecting/);
    expect(describeHealth('error')).toMatch(/Could not reach/);
    expect(describeHealth({ ok: true, name: 'PigeonLab', engine: '0.0.0' })).toMatch(/engine 0\.0\.0/);
  });
});
