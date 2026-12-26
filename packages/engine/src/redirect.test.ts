import { describe, expect, it } from 'vitest';
import { isRedirect, redirectRequest, redirectTarget } from './redirect.js';
import { prepareRequest } from './request.js';

describe('isRedirect', () => {
  it('knows the redirect statuses', () => {
    expect([300, 301, 302, 303, 304, 305, 307, 308].filter(isRedirect)).toEqual([301, 302, 303, 307, 308]);
  });
});

describe('redirectTarget', () => {
  const from = new URL('https://a.test/dir/page?x=1#frag');

  it('resolves relative and absolute locations', () => {
    expect(redirectTarget(from, 'next')?.href).toBe('https://a.test/dir/next#frag');
    expect(redirectTarget(from, '/root?y=2')?.href).toBe('https://a.test/root?y=2#frag');
    expect(redirectTarget(from, '//b.test/p')?.href).toBe('https://b.test/p#frag');
    expect(redirectTarget(from, 'http://c.test/#own')?.href).toBe('http://c.test/#own');
  });

  it('cannot follow a missing location or another scheme, and strips credentials', () => {
    expect(redirectTarget(from, undefined)).toBeUndefined();
    expect(redirectTarget(from, '  ')).toBeUndefined();
    expect(redirectTarget(from, 'ftp://files.test/x')).toBeUndefined();
    expect(redirectTarget(from, 'javascript:alert(1)')).toBeUndefined();
    expect(redirectTarget(from, 'https://u:p@d.test/')?.href).toBe('https://d.test/#frag');
  });
});

describe('redirectRequest', () => {
  const post = prepareRequest(
    {
      method: 'POST',
      url: 'https://a.test/form',
      headers: [
        { name: 'Cookie', value: 'session=1' },
        { name: 'X-Keep', value: 'yes' },
      ],
      body: { type: 'raw', language: 'json', text: '{}' },
      auth: { type: 'apikey', name: 'X-Api-Key', value: 'secret', in: 'header' },
    },
    'ua',
  );

  it.each([
    [301, 'GET'],
    [302, 'GET'],
    [303, 'GET'],
    [307, 'POST'],
    [308, 'POST'],
  ])('after %i, POST becomes %s', (status, method) => {
    const next = redirectRequest(post, status, new URL('https://a.test/done'));
    expect(next.method).toBe(method);
    if (method === 'GET') {
      expect(next.body).toBeUndefined();
      expect(next.headers['Content-Type']).toBeUndefined();
      expect(next.headers['Content-Length']).toBeUndefined();
    } else {
      expect(next.body).toBe(post.body);
      expect(next.headers['Content-Type']).toEqual(['application/json']);
    }
  });

  it('keeps PUT on 301/302 and HEAD on 303', () => {
    const put = { ...post, method: 'PUT' };
    expect(redirectRequest(put, 302, new URL('https://a.test/x')).method).toBe('PUT');
    const { body: _body, ...rest } = post;
    const head = { ...rest, method: 'HEAD' };
    expect(redirectRequest(head, 303, new URL('https://a.test/x')).method).toBe('HEAD');
  });

  it('keeps credentials on the same origin', () => {
    const next = redirectRequest(post, 307, new URL('https://a.test/other'));
    expect(next.headers['Cookie']).toEqual(['session=1']);
    expect(next.headers['X-Api-Key']).toEqual(['secret']);
  });

  it('drops credentials and Host when moving to another origin, but keeps other headers', () => {
    const withHost = { ...post, headers: { ...post.headers, host: ['a.test'], Authorization: ['Bearer t'] } };
    const next = redirectRequest(withHost, 307, new URL('https://evil.test/'));
    expect(Object.keys(next.headers).sort()).toEqual(
      ['Content-Length', 'Content-Type', 'User-Agent', 'X-Keep'].sort(),
    );
    // A scheme or port change is a different origin too.
    expect(redirectRequest(post, 307, new URL('http://a.test/form')).headers['Cookie']).toBeUndefined();
  });

  it('does not change the request it was given', () => {
    redirectRequest(post, 303, new URL('https://b.test/'));
    expect(post.method).toBe('POST');
    expect(post.headers['Cookie']).toEqual(['session=1']);
  });
});
