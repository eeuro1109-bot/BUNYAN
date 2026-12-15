import { defaultLocale, language, locales } from '@bunyan/i18n';
import { isAllowed, optionalSingleField } from '@bunyan/validation';
import { readConfig } from './config.ts';

// A Fetch-compatible boundary for tests and future server adapters. No listener.
export function createHandler(env: Readonly<NodeJS.ProcessEnv>) {
  const config = readConfig(env);

  return function handle(request: Request): Response {
    const url = new URL(request.url);
    const headers = new Headers({
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      'Cross-Origin-Resource-Policy': 'same-origin',
    });
    if (config.mode === 'production' && url.protocol === 'https:') {
      headers.set('Strict-Transport-Security', 'max-age=31536000');
    }

    const respond = (status: number, body: Record<string, string>) =>
      Response.json(body, { status, headers });

    // The sole public operation is read-only. Deny everything else by default.
    if (url.pathname !== '/health') return respond(404, { error: 'not_found' });
    if (request.method !== 'GET') {
      headers.set('Allow', 'GET');
      return respond(405, { error: 'method_not_allowed' });
    }
    if (url.search.length > 64) return respond(400, { error: 'invalid_query' });

    const field = optionalSingleField(url.searchParams, 'lang');
    const locale = field === undefined ? defaultLocale : field;
    if (!isAllowed(locale, locales)) return respond(400, { error: 'invalid_query' });

    headers.set('Content-Language', locale);
    return respond(200, { status: 'ok', message: language[locale].ready });
  };
}
