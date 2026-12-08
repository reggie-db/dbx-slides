import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { postgresConnectionOptions } from './postgres-connection.ts';

const response = (
  password: string,
  overrides: Partial<{
    host: string;
    port: number;
    database: string;
    user: string;
    sslmode: 'verify-full' | 'require' | 'disable';
  }> = {},
) => {
  const value = {
    host: 'ep-example.database.example.com',
    port: 5432,
    database: 'app_data',
    user: 'app-service-principal',
    sslmode: 'verify-full' as const,
    ...overrides,
  };
  const uri = new URL('postgresql://placeholder@ep-example.database.example.com:5432/app_data');
  uri.hostname = value.host;
  uri.port = String(value.port);
  uri.username = encodeURIComponent(value.user);
  uri.password = encodeURIComponent(password);
  uri.pathname = `/${encodeURIComponent(value.database)}`;
  uri.searchParams.set('sslmode', value.sslmode);
  return { ...value, password, uri: uri.toString() };
};

describe('PostgreSQL connection endpoint', () => {
  let root: string;
  let bearerTokenFile: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'turboslide-postgres-connection-'));
    bearerTokenFile = join(root, 'broker.token');
    await writeFile(bearerTokenFile, 'broker-one\n');
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    await rm(root, { recursive: true, force: true });
  });

  test('rereads the token file and resolves a password for every connection', async () => {
    const calls: Array<{ headers: Headers; body: string | null }> = [];
    const passwords = ['startup', 'connection-one', 'connection-two'];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
        calls.push({
          headers: new Headers(init?.headers),
          body: typeof init?.body === 'string' ? init.body : null,
        });
        return Response.json(response(passwords[calls.length - 1]!));
      }),
    );
    const connection = await postgresConnectionOptions({
      url: 'http://127.0.0.1:8000/api/lakebase/connection',
      bearerTokenFile,
    });

    expect(connection.url.toString()).toBe(
      'postgresql://app-service-principal@ep-example.database.example.com:5432/app_data?sslmode=verify-full',
    );
    expect(connection.database).toBe('app_data');
    expect(await connection.password()).toBe('connection-one');
    await writeFile(bearerTokenFile, 'broker-two\n');
    expect(await connection.password()).toBe('connection-two');
    expect(calls).toHaveLength(3);
    expect(calls[0]!.body).toBe('{}');
    expect(calls[0]!.headers.get('Authorization')).toBe('Bearer broker-one');
    expect(calls[2]!.headers.get('Authorization')).toBe('Bearer broker-two');
    expect(calls.every((call) => !call.headers.has('X-Dbx-Tools-Lakebase-Authorization'))).toBe(
      true,
    );
  });

  test('uses Authorization with a token passed directly by the parent', async () => {
    const fetch = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      expect(headers.get('Authorization')).toBe('Bearer parent-generated-token');
      expect(headers.has('X-Dbx-Tools-Lakebase-Authorization')).toBe(false);
      return Response.json(response('password'));
    });
    vi.stubGlobal('fetch', fetch);
    const connection = await postgresConnectionOptions({
      url: 'http://localhost:8000/api/lakebase/connection',
      bearerToken: 'parent-generated-token',
    });
    expect(await connection.password()).toBe('password');
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  test('rejects missing, conflicting, or invalid tokens without sending a request', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const url = 'http://localhost:8000/api/lakebase/connection';
    await expect(
      // @ts-expect-error JavaScript callers must also provide authentication.
      postgresConnectionOptions({ url }),
    ).rejects.toThrow('Specify exactly one');
    await expect(
      // @ts-expect-error JavaScript callers cannot select both token sources.
      postgresConnectionOptions({ url, bearerToken: 'parent-token', bearerTokenFile }),
    ).rejects.toThrow('Specify exactly one');
    for (const bearerToken of ['', '   ', 'parent-token\r\ninjected-header']) {
      await expect(postgresConnectionOptions({ url, bearerToken })).rejects.toThrow(
        'PostgreSQL connection bearer token is empty or invalid',
      );
    }
    await expect(postgresConnectionOptions({ url, bearerTokenFile: ' ' })).rejects.toThrow(
      'token file path is required',
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  test('rejects insecure endpoints and invalid or changing connection identities', async () => {
    await expect(
      postgresConnectionOptions({
        url: 'http://app.example.com/api/lakebase/connection',
        bearerTokenFile,
      }),
    ).rejects.toThrow('must use HTTPS');

    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(Response.json(response('first')))
        .mockResolvedValueOnce(Response.json(response('second', { database: 'another_database' }))),
    );
    const connection = await postgresConnectionOptions({
      url: 'https://app.example.com/api/lakebase/connection',
      bearerTokenFile,
    });
    await expect(connection.password()).rejects.toThrow('PostgreSQL connection identity changed');
  });

  test('does not expose endpoint or response details in failures', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('secret provider failure', { status: 503 })),
    );
    await expect(
      postgresConnectionOptions({
        url: 'https://app.example.com/api/lakebase/connection',
        bearerTokenFile,
      }),
    ).rejects.toThrow('PostgreSQL connection endpoint returned 503');

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ password: 'secret' })),
    );
    await expect(
      postgresConnectionOptions({
        url: 'https://app.example.com/api/lakebase/connection',
        bearerTokenFile,
      }),
    ).rejects.toThrow('Invalid PostgreSQL connection endpoint response');
  });

  test('rejects an inconsistent URI, extra fields, redirects, and blank token files', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({ ...response('correct-password'), uri: response('wrong-password').uri }),
      ),
    );
    const config = {
      url: 'https://app.example.com/api/lakebase/connection',
      bearerTokenFile,
    };
    await expect(postgresConnectionOptions(config)).rejects.toThrow(
      'Invalid PostgreSQL connection endpoint response',
    );

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ ...response('password'), expiresAt: 1 })),
    );
    await expect(postgresConnectionOptions(config)).rejects.toThrow(
      'Invalid PostgreSQL connection endpoint response',
    );

    const redirected = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      expect(init?.redirect).toBe('error');
      throw new TypeError('Redirect rejected');
    });
    vi.stubGlobal('fetch', redirected);
    await expect(postgresConnectionOptions(config)).rejects.toThrow(
      'PostgreSQL connection endpoint unavailable',
    );

    await writeFile(bearerTokenFile, '  \n');
    await expect(postgresConnectionOptions(config)).rejects.toThrow(
      'PostgreSQL connection bearer token is empty or invalid',
    );
    expect(redirected).toHaveBeenCalledOnce();
  });

  test('handles URI-encoded database identities without changing their decoded values', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json(response('p/@:%', { user: 'service@identity', database: 'app data' })),
      ),
    );
    const options = await postgresConnectionOptions({
      url: 'https://app.example.com/api/lakebase/connection',
      bearerTokenFile,
    });
    expect(options.database).toBe('app data');
    expect(options.url.username).toBe('service%40identity');
    expect(options.url.pathname).toBe('/app%20data');
    expect(options.url.password).toBe('');
    expect(await options.password()).toBe('p/@:%');
  });
});
