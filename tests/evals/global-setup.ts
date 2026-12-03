import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  SERVERS,
  startFixtures,
  stopFixtures,
} from '../integration/fixtures.js';
import { startOpenCodeProxy, type OpenCodeProxy } from './opencode-proxy.js';
import { EVAL_LAYOUT } from './layout.js';

async function writeLocalRegistration(): Promise<void> {
  const registrationDir = join(EVAL_LAYOUT.root, 'discovery-state', 'opencode');
  await mkdir(registrationDir, { recursive: true });
  await writeFile(
    join(registrationDir, 'service.json'),
    JSON.stringify({
      id: 'eval-fixture-service',
      version: '0.0.0',
      url: `http://127.0.0.1:${EVAL_LAYOUT.alphaPort}`,
      pid: 1,
      password: SERVERS.alpha.password,
    }),
    'utf8',
  );
}

// Playwright runs the returned function as global teardown.
export default async function globalSetup(): Promise<() => Promise<void>> {
  const routeToGo =
    (process.env.MCP_EVAL_PROVIDER ?? 'openai') === 'openai' &&
    !process.env.OPENAI_BASE_URL;
  const apiKey = process.env.OPENCODE_GO_API_KEY;
  if (routeToGo && !apiKey) {
    throw new Error(
      'OPENCODE_GO_API_KEY is required to run evals through OpenCode Go. Set OPENAI_BASE_URL to use another endpoint.',
    );
  }

  await startFixtures(EVAL_LAYOUT);
  let proxy: OpenCodeProxy | undefined;
  try {
    await writeLocalRegistration();
    if (routeToGo && apiKey) {
      const clientToken = randomBytes(24).toString('hex');
      proxy = await startOpenCodeProxy({
        apiKey,
        clientToken,
        logFile: process.env.MCP_EVAL_PROXY_LOG,
      });
      process.env.OPENAI_BASE_URL = proxy.baseUrl;
      process.env.OPENAI_API_KEY = clientToken;
    }
  } catch (error) {
    await stopFixtures(EVAL_LAYOUT).catch(() => undefined);
    throw error;
  }

  return async () => {
    try {
      await proxy?.close();
    } finally {
      await stopFixtures(EVAL_LAYOUT);
    }
  };
}
