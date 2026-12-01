import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'bun:test';
import { loadConfig } from '../src/config.js';

const dirs: string[] = [];

afterEach(async () => {
  await Promise.all(
    dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
  delete process.env.TEST_PASSWORD;
});

async function writeConfig(contents: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'opm-'));
  dirs.push(dir);
  const file = join(dir, 'servers.yaml');
  await writeFile(file, contents);
  return file;
}

describe('loadConfig', () => {
  it('returns undefined when the file is missing', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'opm-'));
    dirs.push(dir);
    expect(await loadConfig(join(dir, 'missing.yaml'))).toBeUndefined();
  });

  it('parses servers and resolves basic auth from env', async () => {
    process.env.TEST_PASSWORD = 'secret';
    const file = await writeConfig(
      'servers:\n  - id: local\n    description: Local coding server\n    url: http://127.0.0.1:49374\n    password_env: TEST_PASSWORD\n    auth: basic\n',
    );
    const servers = await loadConfig(file);
    expect(servers).toHaveLength(1);
    expect(servers?.[0]).toMatchObject({
      id: 'local',
      description: 'Local coding server',
      auth: 'basic',
      username: 'opencode',
      password: 'secret',
    });
  });

  it('leaves description undefined when omitted', async () => {
    const file = await writeConfig(
      'servers:\n  - id: local\n    url: http://127.0.0.1:49374\n    auth: none\n',
    );
    const servers = await loadConfig(file);
    expect(servers?.[0]?.description).toBeUndefined();
  });

  it('rejects a server entry without auth', async () => {
    const file = await writeConfig(
      'servers:\n  - id: local\n    url: http://127.0.0.1:49374\n    password_env: TEST_PASSWORD\n',
    );
    await expect(loadConfig(file)).rejects.toThrow(/auth/);
  });

  it('rejects duplicate server ids', async () => {
    const file = await writeConfig(
      'servers:\n  - id: local\n    url: http://127.0.0.1:49374\n    auth: none\n  - id: local\n    url: http://127.0.0.1:49375\n    auth: none\n',
    );
    await expect(loadConfig(file)).rejects.toThrow(/Duplicate server id/);
  });

  it('rejects bearer auth with a clear validation error', async () => {
    const file = await writeConfig(
      'servers:\n  - id: remote\n    url: http://127.0.0.1:49374\n    password_env: TEST_PASSWORD\n    auth: bearer\n',
    );
    await expect(loadConfig(file)).rejects.toThrow(
      /Bearer auth is not supported by OpenCode/,
    );
  });

  it('rejects token_env with a clear validation error', async () => {
    const file = await writeConfig(
      'servers:\n  - id: remote\n    url: http://127.0.0.1:49374\n    token_env: TEST_TOKEN\n    auth: none\n',
    );
    await expect(loadConfig(file)).rejects.toThrow(
      /Bearer tokens are not supported/,
    );
  });

  it('rejects unknown server fields', async () => {
    const file = await writeConfig(
      'servers:\n  - id: local\n    url: http://127.0.0.1:49374\n    auth: none\n    username: someone\n',
    );
    await expect(loadConfig(file)).rejects.toThrow(/username/);
  });
});
