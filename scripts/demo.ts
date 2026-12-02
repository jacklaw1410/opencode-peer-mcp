import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { CallToolResultSchema } from '@modelcontextprotocol/sdk/types.js';
import {
  ROOT,
  SERVERS,
  startFixtures,
  stopFixtures,
} from '../tests/integration/fixtures.js';

const dim = '\u001b[2m';
const bold = '\u001b[1m';
const cyan = '\u001b[36m';
const reset = '\u001b[0m';

type Session = { id: string; title: string };
type SearchHit = { server: string; session: Session };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function createSession(
  title: string,
  port: number,
  password: string,
): Promise<void> {
  const response = await fetch(`http://127.0.0.1:${port}/api/session`, {
    method: 'POST',
    headers: {
      authorization: `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ directory: `${ROOT}/work`, title }),
  });
  if (!response.ok) {
    throw new Error(
      `Failed to create demo session: ${response.status} ${await response.text()}`,
    );
  }
}

function resultText(result: unknown): string {
  const parsed = CallToolResultSchema.parse(result);
  if (parsed.isError) throw new Error('Demo tool call failed');
  const content = parsed.content.find((item) => item.type === 'text');
  if (content?.type !== 'text')
    throw new Error('Demo tool call returned no text');
  return content.text;
}

async function main(): Promise<void> {
  await startFixtures();

  try {
    await Promise.all([
      createSession(
        'Billing migration: retry invoice sync',
        SERVERS.alpha.port,
        SERVERS.alpha.password,
      ),
      createSession(
        'Billing migration rollout plan',
        SERVERS.beta.port,
        SERVERS.beta.password,
      ),
    ]);

    await mkdir(ROOT, { recursive: true });
    const configPath = path.join(ROOT, 'servers.yaml');
    await writeFile(
      configPath,
      [
        'servers:',
        '  - id: laptop',
        `    url: http://127.0.0.1:${SERVERS.alpha.port}`,
        '    description: General coding and repository work',
        '    password_env: DEMO_LAPTOP_PASSWORD',
        '  - id: workstation',
        `    url: http://127.0.0.1:${SERVERS.beta.port}`,
        '    description: Data analysis, reporting, and dashboards',
        '    password_env: DEMO_WORKSTATION_PASSWORD',
        '',
      ].join('\n'),
    );

    const client = new Client({ name: 'demo', version: '0.0.0' });
    const transport = new StdioClientTransport({
      command: 'node',
      args: [path.resolve('dist/index.js')],
      env: {
        PATH: process.env.PATH ?? '',
        HOME: process.env.HOME ?? '',
        OPENCODE_PEER_MCP_CONFIG: configPath,
        DEMO_LAPTOP_PASSWORD: SERVERS.alpha.password,
        DEMO_WORKSTATION_PASSWORD: SERVERS.beta.password,
      },
      stderr: 'ignore',
    });
    await client.connect(transport);

    try {
      process.stdout.write(
        `${bold}${cyan}OpenCode Peer MCP${reset}  ${dim}two machines, one view${reset}\n\n`,
      );
      await sleep(450);

      process.stdout.write(`${bold}servers_list${reset}\n`);
      await sleep(300);

      const servers = JSON.parse(
        resultText(
          await client.callTool({ name: 'servers_list', arguments: {} }),
        ),
      ) as Array<{ id: string; description?: string; url: string }>;
      for (const server of servers) {
        process.stdout.write(
          `  ${server.id.padEnd(13)} ${dim}${server.description ?? server.url}${reset}\n`,
        );
        await sleep(120);
      }
      await sleep(400);

      process.stdout.write(
        `\n${bold}sessions_search${reset} ${dim}"billing migration"${reset}\n`,
      );
      await sleep(300);

      const hits = JSON.parse(
        resultText(
          await client.callTool({
            name: 'sessions_search',
            arguments: { query: 'billing migration' },
          }),
        ),
      ) as SearchHit[];
      for (const hit of hits) {
        process.stdout.write(
          `  ${hit.server.padEnd(13)} ${dim}${hit.session.id.slice(-8)}${reset} ${hit.session.title}\n`,
        );
        await sleep(140);
      }
      await sleep(400);

      const target =
        hits.find((hit) => hit.server === 'workstation') ?? hits[0];
      process.stdout.write(
        `\n${bold}session_get${reset} ${dim}${target.server} ${target.session.id.slice(-8)}${reset}\n`,
      );
      await sleep(300);

      const response = JSON.parse(
        resultText(
          await client.callTool({
            name: 'session_get',
            arguments: {
              server: target.server,
              session_id: target.session.id,
            },
          }),
        ),
      ) as {
        data?: { title?: string; time?: { updated?: number } };
        title?: string;
        time?: { updated?: number };
      };
      const session = response.data ?? response;
      const updated = session.time?.updated
        ? new Date(session.time.updated).toISOString().slice(11, 16)
        : 'unknown';
      process.stdout.write(`  ${dim}title${reset}        ${session.title}\n`);
      await sleep(100);
      process.stdout.write(`  ${dim}updated${reset}      ${updated}\n`);
      await sleep(850);

      process.stdout.write(
        `\n${dim}${servers.length} servers · ${hits.length} matches · opened without copying context${reset}\n`,
      );
      await sleep(900);
    } finally {
      await client.close();
    }
  } finally {
    await stopFixtures();
  }
}

await main();
