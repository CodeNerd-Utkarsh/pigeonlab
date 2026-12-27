import { describe, expect, it } from 'vitest';
import { parseQuery, withQuery } from './query.js';

const row = (name: string, value: string) => ({ id: name, name, value, enabled: true });

describe('query sync (FR-REQ-2)', () => {
  it('parses and decodes params, keeping row ids while typing', () => {
    const rows = parseQuery('https://a.test/x?q=hello%20world&flag&n=1#top', [row('old', '')]);
    expect(rows.map((r) => [r.name, r.value])).toEqual([
      ['q', 'hello world'],
      ['flag', ''],
      ['n', '1'],
    ]);
    expect(rows[0]!.id).toBe('old');
    expect(parseQuery('https://a.test/x?bad=%E0%A4%A')[0]!.value).toBe('%E0%A4%A');
  });

  it('rewrites the query from rows, keeping the hash and readable variables', () => {
    const url = withQuery('{{base}}/x?old=1#frag', [
      row('q', 'a b&c'),
      row('flag', ''),
      row('t', '{{token}}'),
      row('', ''),
    ]);
    expect(url).toBe('{{base}}/x?q=a%20b%26c&flag&t={{token}}#frag');
    expect(withQuery('https://a.test/x?a=1', [])).toBe('https://a.test/x');
  });
});
