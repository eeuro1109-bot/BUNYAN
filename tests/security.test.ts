import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { readConfig } from '../apps/api/src/config.ts';
import { createHandler } from '../apps/api/src/handler.ts';
import { isAllowed } from '../packages/validation/src/index.ts';
import { defaultLocale, language } from '../packages/i18n/src/index.ts';

const handle = createHandler({});
const get = (path: string) => handle(new Request('https://example.test' + path));

test('only approved settings reach immutable config; production is the default', () => {
  const config = readConfig({ BUNYAN_KEY: 'unrelated' });
  assert.deepEqual(config, { mode: 'production' });
  assert.ok(Object.isFrozen(config));
  assert.deepEqual(readConfig({ BUNYAN_ENV: 'test' }), { mode: 'test' });
});

test('invalid settings fail closed without exposing their values', () => {
  for (const env of [
    { BUNYAN_ENV: 'bad-value' },
    { BUNYAN_ENV: '' },
    { NEXT_PUBLIC_BUNYAN_KEY: 'bad-value' },
    { VITE_BUNYAN_KEY: 'bad-value' },
  ]) {
    assert.throws(() => createHandler(env), (err: Error) =>
      /^Invalid BUNYAN_ENV$|^Public BUNYAN settings are not allowed$/.test(err.message));
  }
});

test('allowlists never coerce non-string values', () => {
  for (const value of [null, undefined, 1, true, ['ar'], { toString: () => 'ar' }]) {
    assert.equal(isAllowed(value, ['ar']), false);
  }
});

test('health returns only a fixed localized response', async () => {
  assert.equal(language[defaultLocale].direction, 'rtl');
  assert.equal(language.en.direction, 'ltr');
  for (const [query, lang, message] of [
    ['', 'ar', 'جاهز'], ['?lang=ar', 'ar', 'جاهز'], ['?lang=en', 'en', 'Ready'],
  ]) {
    const response = get('/health' + query);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-language'), lang);
    assert.deepEqual(await response.json(), { status: 'ok', message });
  }
});

test('invalid, repeated, oversized and unexpected input is never echoed', async () => {
  for (const query of [
    'lang=', 'lang=fr', 'lang=ar&lang=en', 'lang=ar&extra=1', 'unexpected=en',
    'lang=ar%00', 'lang=%3Cb%3E', 'lang=%27', 'lang=en' + '&'.repeat(80),
  ]) {
    const response = get('/health?' + query);
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: 'invalid_query' });
  }
});

test('unknown paths are private by default even with client identity headers', () => {
  const response = handle(new Request('https://example.test/projects', {
    headers: { 'X-Role': 'admin', 'X-User': '1' },
  }));
  assert.equal(response.status, 404);
});

test('state changes and CORS preflights are denied even with cookies', () => {
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD']) {
    const response = handle(new Request('https://example.test/health', {
      method, headers: { Origin: 'https://other.test', Cookie: 'session=dummy' },
    }));
    assert.equal(response.status, 405);
    assert.equal(response.headers.get('allow'), 'GET');
    assert.equal(response.headers.has('access-control-allow-origin'), false);
  }
});

test('success and error responses share restrictive JSON headers', () => {
  for (const path of ['/health', '/health?lang=xx', '/unknown']) {
    const headers = get(path).headers;
    assert.match(headers.get('content-type')!, /^application\/json/);
    assert.match(headers.get('content-security-policy')!, /default-src 'none'/);
    assert.match(headers.get('content-security-policy')!, /frame-ancestors 'none'/);
    assert.equal(headers.get('x-content-type-options'), 'nosniff');
    assert.equal(headers.get('cache-control'), 'no-store');
    assert.equal(headers.get('referrer-policy'), 'no-referrer');
    assert.equal(headers.has('strict-transport-security'), true);
    assert.equal(headers.has('set-cookie'), false);
  }
  assert.equal(handle(new Request('http://localhost/health')).headers.has('strict-transport-security'), false);
});

test('private files stay out of Git at root and in nested packages', () => {
  const paths = ['.env', 'apps/api/.env.local', 'apps/api/.env.production',
    '.npmrc', 'secrets/db', 'apps/api/server.key', 'cert.pem', 'credentials.json'];
  const ignored = execFileSync('git', ['check-ignore', '--no-index', '--', ...paths], { encoding: 'utf8' });
  assert.deepEqual(ignored.trim().split('\n'), paths);
});
