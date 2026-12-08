import { readFile } from 'node:fs/promises';
import { isIP } from 'node:net';

import { z } from 'zod';

export type PostgresConnectionEndpoint = {
  url: string;
} & (
  | { bearerToken: string; bearerTokenFile?: never }
  | { bearerToken?: never; bearerTokenFile: string }
);

const ConnectionSchema = z
  .object({
    host: z.string().min(1),
    port: z.number().int().min(1).max(65535),
    database: z.string().min(1),
    user: z.string().min(1),
    password: z.string().refine((value) => value.trim().length > 0),
    sslmode: z.enum(['verify-full', 'require', 'disable']),
    uri: z.string().min(1),
  })
  .strict();

type Connection = z.infer<typeof ConnectionSchema>;
type ConnectionIdentity = Omit<Connection, 'password' | 'uri'>;

export type PostgresConnectionOptions = {
  url: URL;
  database: string;
  password: () => Promise<string>;
};

function isLoopback(host: string): boolean {
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1';
}

function normalizedHost(host: string): string {
  return host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
}

function brokerUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new TypeError('The PostgreSQL connection endpoint must be a valid HTTP URL');
  }
  if (
    (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopback(url.hostname))) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== '/api/lakebase/connection'
  ) {
    throw new TypeError(
      'The PostgreSQL connection endpoint must use HTTPS (or loopback HTTP) and /api/lakebase/connection without credentials, query, or fragment',
    );
  }
  return url;
}

function connectionIdentity(connection: Connection): ConnectionIdentity {
  const { host, port, database, user, sslmode } = connection;
  return { host, port, database, user, sslmode };
}

function checkedConnection(value: unknown): Connection {
  const parsed = ConnectionSchema.safeParse(value);
  if (!parsed.success) throw new Error('Invalid PostgreSQL connection endpoint response');
  const connection = parsed.data;
  let uri: URL;
  try {
    uri = new URL(connection.uri);
    if (
      (uri.protocol !== 'postgres:' && uri.protocol !== 'postgresql:') ||
      normalizedHost(uri.hostname) !== normalizedHost(connection.host) ||
      Number(uri.port) !== connection.port ||
      decodeURIComponent(uri.username) !== connection.user ||
      decodeURIComponent(uri.password) !== connection.password ||
      decodeURIComponent(uri.pathname.slice(1)) !== connection.database ||
      uri.searchParams.size !== 1 ||
      uri.searchParams.get('sslmode') !== connection.sslmode ||
      uri.hash ||
      (isIP(normalizedHost(connection.host)) === 0 && !/^[a-z0-9.-]+$/i.test(connection.host))
    ) {
      throw new Error('Connection URI does not match its fields');
    }
  } catch {
    throw new Error('Invalid PostgreSQL connection endpoint response');
  }
  return connection;
}

async function connectionToken(config: PostgresConnectionEndpoint): Promise<string> {
  const token = (
    config.bearerToken !== undefined
      ? config.bearerToken
      : await readFile(config.bearerTokenFile, 'utf8')
  ).trim();
  if (!token || /[\r\n]/.test(token)) {
    throw new Error('PostgreSQL connection bearer token is empty or invalid');
  }
  return token;
}

/**
 * Get the configured identity once, then ask the broker for a password on
 * every Bun SQL connection. The broker owns OAuth refresh and caching.
 */
export async function postgresConnectionOptions(
  config: PostgresConnectionEndpoint,
): Promise<PostgresConnectionOptions> {
  const endpoint = brokerUrl(config.url);
  if ((config.bearerToken === undefined) === (config.bearerTokenFile === undefined)) {
    throw new TypeError('Specify exactly one PostgreSQL connection bearer token or token file');
  }
  if (config.bearerTokenFile !== undefined && !config.bearerTokenFile.trim()) {
    throw new TypeError('A PostgreSQL connection bearer token file path is required');
  }
  const resolveConnection = async (): Promise<Connection> => {
    const brokerToken = await connectionToken(config);
    let response: Response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${brokerToken}`,
        },
        body: '{}',
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new Error('PostgreSQL connection endpoint unavailable');
    }
    if (!response.ok) {
      throw new Error(`PostgreSQL connection endpoint returned ${response.status}`);
    }
    try {
      return checkedConnection(await response.json());
    } catch {
      throw new Error('Invalid PostgreSQL connection endpoint response');
    }
  };
  const initial = await resolveConnection();
  const identity = connectionIdentity(initial);
  const url = new URL(initial.uri);
  url.password = '';
  return {
    url,
    database: identity.database,
    password: async () => {
      const current = await resolveConnection();
      const currentIdentity = connectionIdentity(current);
      if (
        currentIdentity.host !== identity.host ||
        currentIdentity.port !== identity.port ||
        currentIdentity.database !== identity.database ||
        currentIdentity.user !== identity.user ||
        currentIdentity.sslmode !== identity.sslmode
      ) {
        throw new Error('PostgreSQL connection identity changed; restart the server');
      }
      return current.password;
    },
  };
}
