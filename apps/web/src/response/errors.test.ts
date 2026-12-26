import { describe, expect, it } from 'vitest';
import { explainError } from './errors.js';

describe('explainError (FR-UI-4)', () => {
  it('prefers the system code, then the engine code, then the raw message', () => {
    expect(explainError({ code: 'REQUEST_FAILED', message: 'x', systemCode: 'ECONNREFUSED' }).title).toBe(
      'Connection refused',
    );
    expect(
      explainError({ code: 'REQUEST_FAILED', message: 'x', systemCode: 'HPE_INVALID_CONSTANT' }).title,
    ).toBe('Invalid HTTP response');
    expect(explainError({ code: 'TIMEOUT', message: 'x' }).title).toBe('Request timed out');
    expect(explainError({ code: 'SOMETHING_NEW', message: 'raw text' })).toMatchObject({
      title: 'Request failed',
      explanation: 'raw text',
    });
  });
});
