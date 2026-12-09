import { describe, expect, test } from 'bun:test';
import { fileURLToPath } from 'node:url';

import { createServerCommand, SERVER_ENV } from '../src/cli.ts';
import type { ServerCliOptions } from '../src/cli.ts';

const uri = 'postgresql://127.0.0.1:5432/slides';
const endpoint = 'http://127.0.0.1:8000/api/lakebase/connection';
const tokenFile = '/run/secrets/lakebase-broker';

async function parse(args: string[] = [], env: NodeJS.ProcessEnv = {}): Promise<ServerCliOptions> {
  const previous = process.env;
  process.env = env;
  try {
    let parsed: ServerCliOptions | undefined;
    const command = createServerCommand((options) => {
      parsed = options;
    });
    await command.parseAsync(args, { from: 'user' });
    if (parsed === undefined) throw new Error('The command handler did not run');
    return parsed;
  } finally {
    process.env = previous;
  }
}

describe('Fireargs server CLI', () => {
  test('defaults to local files without PostgreSQL options', async () => {
    expect(await parse()).toEqual({ port: 4321 });
  });

  test.each([
    ['headerStyle', '--header-style', 'body { color: inherit; }'],
    ['headerStyleFile', '--header-style-file', './styles with spaces.css'],
    ['headerScript', '--header-script', 'window.headerReady = true;'],
    ['headerScriptFile', '--header-script-file', './scripts with spaces.js'],
  ] as const)('accepts one, many and repeated values for %s', async (key, flag, value) => {
    expect(await parse([flag, value])).toEqual({ port: 4321, [key]: [value] });
    expect(await parse([flag, value, value, flag, value])).toEqual({
      port: 4321,
      [key]: [value, value, value],
    });
    expect(await parse([], { [SERVER_ENV[key]]: value })).toEqual({
      port: 4321,
      [key]: [value],
    });
    expect(await parse([flag, value], { [SERVER_ENV[key]]: 'ignored' })).toEqual({
      port: 4321,
      [key]: [value],
    });
    await expect(parse([flag])).rejects.toThrow();
  });

  test('accepts a host-selected PostgreSQL schema from CLI or environment', async () => {
    expect(await parse(['--postgres-schema', 'presentation_storage'])).toEqual({
      port: 4321,
      postgresSchema: 'presentation_storage',
    });
    expect(await parse([], { [SERVER_ENV.postgresSchema]: 'presentation_storage' })).toEqual({
      port: 4321,
      postgresSchema: 'presentation_storage',
    });
    for (const value of ['public.table', '', 'unsafe;schema', 'x'.repeat(64)]) {
      await expect(parse(['--postgres-schema', value])).rejects.toThrow();
    }
  });

  test('file actions can be disabled from CLI or environment without PostgreSQL', async () => {
    expect(await parse(['--disable-file-actions'])).toEqual({
      port: 4321,
      disableFileActions: true,
    });
    expect(await parse([], { [SERVER_ENV.disableFileActions]: 'true' })).toEqual({
      port: 4321,
      disableFileActions: true,
    });
    expect(await parse([], { [SERVER_ENV.disableFileActions]: 'false' })).toEqual({
      port: 4321,
      disableFileActions: false,
    });
  });

  test('accepts a normalized same-origin browser mount from CLI or environment', async () => {
    expect(await parse(['--base-path', '/api/slides/host/'])).toEqual({
      port: 4321,
      basePath: '/api/slides/host/',
    });
    expect(await parse([], { [SERVER_ENV.basePath]: '/api/slides/host' })).toEqual({
      port: 4321,
      basePath: '/api/slides/host',
    });
    for (const value of ['api/slides', '//other.invalid/path', '/api/../slides', '/api?q=1']) {
      await expect(parse(['--base-path', value])).rejects.toThrow();
    }
  });

  test('binds every server option to a DBX_SLIDES environment variable', async () => {
    expect(
      await parse([], {
        [SERVER_ENV.deck]: '/presentations/brand',
        [SERVER_ENV.port]: '0',
        [SERVER_ENV.postgresConnectionUri]: uri,
      }),
    ).toEqual({ deck: '/presentations/brand', port: 0, postgresConnectionUri: uri });
    expect(
      await parse([], {
        [SERVER_ENV.postgresConnectionEndpoint]: endpoint,
        [SERVER_ENV.postgresConnectionBearerToken]: 'parent-token',
      }),
    ).toEqual({
      port: 4321,
      postgresConnectionEndpoint: endpoint,
      postgresConnectionBearerToken: 'parent-token',
    });
    expect(
      await parse([], {
        [SERVER_ENV.postgresConnectionEndpoint]: endpoint,
        [SERVER_ENV.postgresConnectionBearerTokenFile]: tokenFile,
      }),
    ).toEqual({
      port: 4321,
      postgresConnectionEndpoint: endpoint,
      postgresConnectionBearerTokenFile: tokenFile,
    });
  });

  test('accepts the exact URI and endpoint flags', async () => {
    expect(await parse(['--postgres-connection-uri', uri])).toEqual({
      port: 4321,
      postgresConnectionUri: uri,
    });
    expect(
      await parse([
        '--postgres-connection-endpoint',
        endpoint,
        '--postgres-connection-bearer-token-file',
        tokenFile,
      ]),
    ).toEqual({
      port: 4321,
      postgresConnectionEndpoint: endpoint,
      postgresConnectionBearerTokenFile: tokenFile,
    });
  });

  test('gives CLI values priority over their environment variables', async () => {
    expect(
      await parse(['--deck', '/cli/deck', '--port', '4322', '--postgres-connection-uri', uri], {
        [SERVER_ENV.deck]: '/env/deck',
        [SERVER_ENV.port]: 'not-a-number',
        [SERVER_ENV.postgresConnectionUri]: 'postgresql://environment/slides',
      }),
    ).toEqual({ deck: '/cli/deck', port: 4322, postgresConnectionUri: uri });
    expect(
      await parse(
        [
          '--postgres-connection-endpoint',
          endpoint,
          '--postgres-connection-bearer-token',
          'cli-token',
        ],
        {
          [SERVER_ENV.postgresConnectionEndpoint]: 'http://127.0.0.1:9000/other',
          [SERVER_ENV.postgresConnectionBearerToken]: 'env-token',
        },
      ),
    ).toEqual({
      port: 4321,
      postgresConnectionEndpoint: endpoint,
      postgresConnectionBearerToken: 'cli-token',
    });
  });

  test('lets explicit CLI sources replace environment alternatives', async () => {
    expect(
      await parse(['--postgres-connection-uri', uri], {
        [SERVER_ENV.postgresConnectionEndpoint]: endpoint,
        [SERVER_ENV.postgresConnectionBearerToken]: 'env-token',
      }),
    ).toEqual({ port: 4321, postgresConnectionUri: uri });
    expect(
      await parse(['--postgres-connection-endpoint', endpoint], {
        [SERVER_ENV.postgresConnectionUri]: uri,
        [SERVER_ENV.postgresConnectionBearerToken]: 'env-token',
      }),
    ).toEqual({
      port: 4321,
      postgresConnectionEndpoint: endpoint,
      postgresConnectionBearerToken: 'env-token',
    });
    expect(
      await parse(['--postgres-connection-bearer-token-file', tokenFile], {
        [SERVER_ENV.postgresConnectionEndpoint]: endpoint,
        [SERVER_ENV.postgresConnectionBearerToken]: 'env-token',
      }),
    ).toEqual({
      port: 4321,
      postgresConnectionEndpoint: endpoint,
      postgresConnectionBearerTokenFile: tokenFile,
    });
    expect(
      await parse(['--postgres-connection-bearer-token', 'cli-token'], {
        [SERVER_ENV.postgresConnectionEndpoint]: endpoint,
        [SERVER_ENV.postgresConnectionBearerTokenFile]: tokenFile,
      }),
    ).toEqual({
      port: 4321,
      postgresConnectionEndpoint: endpoint,
      postgresConnectionBearerToken: 'cli-token',
    });
  });

  test('rejects ambiguous connection or credential sources', async () => {
    await expect(
      parse(['--postgres-connection-uri', uri, '--postgres-connection-endpoint', endpoint], {
        [SERVER_ENV.postgresConnectionBearerToken]: 'env-token',
      }),
    ).rejects.toThrow('mutually exclusive');
    await expect(
      parse([], {
        [SERVER_ENV.postgresConnectionUri]: uri,
        [SERVER_ENV.postgresConnectionEndpoint]: endpoint,
        [SERVER_ENV.postgresConnectionBearerToken]: 'env-token',
      }),
    ).rejects.toThrow('mutually exclusive');
    await expect(
      parse([
        '--postgres-connection-endpoint',
        endpoint,
        '--postgres-connection-bearer-token',
        'cli-token',
        '--postgres-connection-bearer-token-file',
        tokenFile,
      ]),
    ).rejects.toThrow('mutually exclusive');
    await expect(
      parse([], {
        [SERVER_ENV.postgresConnectionEndpoint]: endpoint,
        [SERVER_ENV.postgresConnectionBearerToken]: 'env-token',
        [SERVER_ENV.postgresConnectionBearerTokenFile]: tokenFile,
      }),
    ).rejects.toThrow('mutually exclusive');
  });

  test('requires endpoint authentication and rejects explicit tokens without an endpoint', async () => {
    await expect(parse(['--postgres-connection-endpoint', endpoint])).rejects.toThrow(
      'requires --postgres-connection-bearer-token',
    );
    await expect(parse([], { [SERVER_ENV.postgresConnectionEndpoint]: endpoint })).rejects.toThrow(
      'requires --postgres-connection-bearer-token',
    );
    await expect(parse(['--postgres-connection-bearer-token-file', tokenFile])).rejects.toThrow(
      'token options require --postgres-connection-endpoint',
    );
    await expect(parse(['--postgres-connection-bearer-token', 'cli-token'])).rejects.toThrow(
      'token options require --postgres-connection-endpoint',
    );
    expect(
      await parse([], {
        [SERVER_ENV.postgresConnectionBearerToken]: 'unused-env-token',
        [SERVER_ENV.postgresConnectionBearerTokenFile]: tokenFile,
      }),
    ).toEqual({ port: 4321 });
  });

  test('does not accept the old TURBOSLIDE environment names', async () => {
    expect(
      await parse([], {
        TURBOSLIDE_PORT: '4322',
        TURBOSLIDE_POSTGRES_CONNECTION_URI: uri,
        TURBOSLIDE_POSTGRES_CONNECTION_ENDPOINT: endpoint,
        TURBOSLIDE_POSTGRES_CONNECTION_BEARER_TOKEN: 'old-token',
      }),
    ).toEqual({ port: 4321 });
  });

  test.each([
    '--postgres-url',
    '--postgres',
    '--postgresConnectionUri',
    '--postgres-connection-platform-token-file',
    '--embed',
    '--json',
    '--llms',
  ])('rejects unsupported flag %s', async (flag) => {
    await expect(parse([flag, 'unused'])).rejects.toThrow(`unknown option '${flag}'`);
  });

  test.each(['-1', '65536', '1.5', 'not-a-number', ''])(
    'validates the port from CLI and environment: %s',
    async (port) => {
      await expect(parse(['--port', port])).rejects.toThrow();
      await expect(parse([], { [SERVER_ENV.port]: port })).rejects.toThrow();
    },
  );

  test('prints generated help without opening a database or exposing environment secrets', async () => {
    const child = Bun.spawn(
      [
        process.execPath,
        fileURLToPath(new URL('../bin/dbx-slides-server.mjs', import.meta.url)),
        '--help',
      ],
      {
        env: {
          ...process.env,
          [SERVER_ENV.deck]: '/does/not/exist',
          [SERVER_ENV.postgresConnectionUri]: uri,
          [SERVER_ENV.postgresConnectionEndpoint]: endpoint,
          [SERVER_ENV.postgresConnectionBearerToken]: 'secret-parent-token',
          [SERVER_ENV.postgresConnectionBearerTokenFile]: '/does/not/exist/token',
          [SERVER_ENV.headerStyleFile]: '/does/not/exist/styles.css',
          [SERVER_ENV.headerScriptFile]: '/does/not/exist/scripts.js',
        },
        stdout: 'pipe',
        stderr: 'pipe',
      },
    );
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    expect(exitCode).toBe(0);
    expect(stderr).toBe('');
    for (const name of Object.values(SERVER_ENV)) expect(stdout).toContain(name);
    expect(stdout).not.toContain(uri);
    expect(stdout).not.toContain('secret-parent-token');
    expect(stdout).not.toContain('TURBOSLIDE_');
  });
});

test('pinned GitHub skills use CLI or env with full immutable commit validation', async () => {
  const commit = 'a'.repeat(40);
  expect(
    await parse(['--skills-commit', commit, '--skills-cache-dir', './cache'], {
      [SERVER_ENV.skillsCommit]: 'b'.repeat(40),
    }),
  ).toEqual({ port: 4321, skillsCommit: commit, skillsCacheDir: './cache' });
  expect(
    await parse([], {
      [SERVER_ENV.skillsCommit]: commit,
      [SERVER_ENV.skillsRepository]: 'example/slides',
      [SERVER_ENV.skillsCacheDir]: './cache',
    }),
  ).toEqual({
    port: 4321,
    skillsCommit: commit,
    skillsRepository: 'example/slides',
    skillsCacheDir: './cache',
  });
  for (const value of ['main', 'v1', 'abcdef0', '../escape'])
    await expect(parse(['--skills-commit', value])).rejects.toThrow();
  await expect(parse(['--skills-repository', 'https://other.invalid/repo'])).rejects.toThrow();
});
