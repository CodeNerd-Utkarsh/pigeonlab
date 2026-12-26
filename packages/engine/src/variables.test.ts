import { describe, expect, it } from 'vitest';
import { resolveRequest, resolveText, variableScope, variablesIn } from './variables.js';

const scope = variableScope([
  {
    scope: 'global',
    name: 'Globals',
    variables: [
      { name: 'host', value: 'global.example' },
      { name: 'team', value: 'g' },
    ],
  },
  {
    scope: 'environment',
    name: 'Staging',
    variables: [
      { name: 'host', value: 'staging.example' },
      { name: 'base', value: 'https://{{host}}/v1' },
    ],
  },
  {
    scope: 'collection',
    name: 'Shop',
    variables: [
      { name: 'token', value: 'abc' },
      { name: 'off', value: 'x', enabled: false },
    ],
  },
  {
    scope: 'request',
    name: 'List',
    variables: [
      { name: 'team', value: 'r' },
      { name: 'loop', value: '{{loop}}' },
    ],
  },
]);

describe('variables (FR-ENV-2, FR-ENV-3)', () => {
  it('applies precedence, follows references, and reports what is missing', () => {
    expect(scope.get('host')).toEqual({ value: 'staging.example', scope: 'environment', from: 'Staging' });
    expect(scope.get('team')?.scope).toBe('request');
    const missing = new Set<string>();
    expect(resolveText('{{ base }}/items?t={{team}}&x={{nope}}&o={{off}}', scope, missing)).toBe(
      'https://staging.example/v1/items?t=r&x={{nope}}&o={{off}}',
    );
    expect(resolveText('{{loop}}', scope, missing)).toBe('{{loop}}');
    expect([...missing]).toEqual(['nope', 'off', 'loop']);
    expect(variablesIn('{{a}} {{ b }} {{a}}')).toEqual(['a', 'b']);
  });

  it('resolves the URL, params, headers, body and auth, but not disabled rows or files', () => {
    const { request, unresolved } = resolveRequest(
      {
        url: '{{base}}/orders',
        params: [{ name: 'team', value: '{{team}}' }],
        headers: [
          { name: 'X-{{team}}', value: '{{token}}' },
          { name: 'Off', value: '{{gone}}', enabled: false },
        ],
        body: { type: 'raw', text: '{"host":"{{host}}"}' },
        auth: { type: 'bearer', token: '{{token}}' },
      },
      scope,
    );
    expect(request.url).toBe('https://staging.example/v1/orders');
    expect(request.params).toEqual([{ name: 'team', value: 'r' }]);
    expect(request.headers?.[0]).toEqual({ name: 'X-r', value: 'abc' });
    expect(request.headers?.[1]?.value).toBe('{{gone}}');
    expect(request.body).toEqual({ type: 'raw', text: '{"host":"staging.example"}' });
    expect(request.auth).toEqual({ type: 'bearer', token: 'abc' });
    expect(unresolved).toEqual([]);

    const multipart = resolveRequest(
      {
        url: 'x',
        body: {
          type: 'multipart',
          fields: [
            { kind: 'text', name: 'n', value: '{{host}}' },
            { kind: 'file', name: '{{team}}', value: '{{host}}' },
          ],
        },
      },
      scope,
    ).request.body?.fields;
    expect(multipart).toEqual([
      { kind: 'text', name: 'n', value: 'staging.example' },
      { kind: 'file', name: 'r', value: '{{host}}' },
    ]);
  });
});
