import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test';
import { HttpClient } from '../../src/http.js';
import { Logger } from '../../src/logger.js';
import { createMcpServer } from '../../src/server.js';
import { PeerService } from '../../src/service.js';
import type { ResolvedServer } from '../../src/types.js';

let httpServer: Server;
let server: ResolvedServer;
let auditDir: string;
let auditPath: string;
let failCreate = false;

beforeAll(async () => {
  httpServer = createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.method === 'POST' && req.url === '/api/session') {
      if (failCreate) {
        res.statusCode = 500;
        res.end('create failed');
        return;
      }
      res.end(JSON.stringify({ data: { id: 'created-session' } }));
      return;
    }
    if (
      req.method === 'POST' &&
      req.url === '/api/session/created-session/prompt'
    ) {
      res.statusCode = 500;
      res.end('prompt failed');
      return;
    }
    res.statusCode = 404;
    res.end('not found');
  });
  await new Promise<void>((resolve) => {
    httpServer.listen(0, '127.0.0.1', resolve);
  });
  const { port } = httpServer.address() as AddressInfo;
  server = {
    id: 'fake',
    url: `http://127.0.0.1:${port}/`,
    username: '',
    password: '',
    timeoutMs: 5000,
    allowlist: ['create'],
  };
  auditDir = await mkdtemp(path.join(tmpdir(), 'peer-mcp-prompt-failure-'));
  auditPath = path.join(auditDir, 'audit.log');
});

beforeEach(async () => {
  failCreate = false;
  await writeFile(auditPath, '');
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => {
    httpServer.close((error) => (error ? reject(error) : resolve()));
  });
  await rm(auditDir, { recursive: true, force: true });
});

test('a prompt failure after create includes the created session id and logs created:true', async () => {
  const service = new PeerService({
    servers: [server],
    http: new HttpClient(),
    writable: true,
    logger: new Logger(auditPath),
  });
  const mcp = createMcpServer(service);
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await mcp.connect(serverTransport);
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(clientTransport);

  const result = await client.callTool({
    name: 'session_prompt',
    arguments: { server: 'fake', prompt: 'hello' },
  });

  expect(result.isError).toBe(true);
  const text = (result.content as Array<{ text: string }>)
    .map((item) => item.text)
    .join('');
  expect(text).toContain('Prompt failed for created session created-session');

  const entries = (await readFile(auditPath, 'utf8'))
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as Record<string, unknown>);
  expect(entries).toHaveLength(1);
  expect(entries[0]).toMatchObject({
    server: 'fake',
    session: 'created-session',
    tool: 'session_prompt',
    created: true,
  });
  expect(entries[0]?.session).not.toBe('__create__');

  await client.close();
  await mcp.close();
});

test('a create HTTP failure logs __create__ with created:false', async () => {
  failCreate = true;
  const service = new PeerService({
    servers: [server],
    http: new HttpClient(),
    writable: true,
    logger: new Logger(auditPath),
  });
  const mcp = createMcpServer(service);
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await mcp.connect(serverTransport);
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(clientTransport);

  const result = await client.callTool({
    name: 'session_prompt',
    arguments: { server: 'fake', prompt: 'hello' },
  });

  expect(result.isError).toBe(true);
  const text = (result.content as Array<{ text: string }>)
    .map((item) => item.text)
    .join('');
  expect(text).toContain('create failed');

  const entries = (await readFile(auditPath, 'utf8'))
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as Record<string, unknown>);
  expect(entries).toHaveLength(1);
  expect(entries[0]).toMatchObject({
    server: 'fake',
    session: '__create__',
    tool: 'session_prompt',
    created: false,
    result: expect.stringContaining('create failed'),
  });

  await client.close();
  await mcp.close();
});
