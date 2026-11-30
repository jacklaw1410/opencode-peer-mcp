import { describe, expect, it } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startOpenCodeProxy } from './evals/opencode-proxy.js';
import {
  chatToResponses,
  responsesToChat,
  type ItemStore,
  type JsonObject,
} from './evals/responses-translate.js';

const servers = {
  name: 'servers_list',
  description: 'List configured OpenCode servers.',
  parameters: { type: 'object', properties: {}, additionalProperties: false },
};

function chatReply(message: JsonObject): JsonObject {
  return {
    created: 1,
    model: 'beam-free',
    choices: [{ index: 0, finish_reason: 'stop', message }],
    usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 },
  };
}

describe('responsesToChat', () => {
  it('sends a plain string input as one user message with instructions', () => {
    const items: ItemStore = new Map();
    const chat = responsesToChat(
      { model: 'm', instructions: 'be brief', input: 'hi' },
      items,
    );
    expect(chat.messages).toEqual([
      { role: 'system', content: 'be brief' },
      { role: 'user', content: 'hi' },
    ]);
  });

  it('turns a tool call round trip into chat tool messages with null content', () => {
    const items: ItemStore = new Map();
    const chat = responsesToChat(
      {
        model: 'm',
        input: [
          { role: 'user', content: [{ type: 'input_text', text: 'list' }] },
          {
            type: 'function_call',
            call_id: 'call_1',
            name: 'servers_list',
            arguments: '{}',
          },
          {
            type: 'function_call_output',
            call_id: 'call_1',
            output: '{"servers":["alpha"]}',
          },
        ],
        tools: [{ type: 'function', ...servers }],
      },
      items,
    );
    expect(chat.messages).toEqual([
      { role: 'user', content: 'list' },
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            id: 'call_1',
            type: 'function',
            function: { name: 'servers_list', arguments: '{}' },
          },
        ],
      },
      {
        role: 'tool',
        tool_call_id: 'call_1',
        content: '{"servers":["alpha"]}',
      },
    ]);
    expect(chat.tools).toEqual([{ type: 'function', function: servers }]);
  });

  it('resolves item_reference to the item returned earlier', () => {
    const items: ItemStore = new Map();
    const first = chatToResponses(
      chatReply({
        content: null,
        reasoning_content: 'need the list',
        tool_calls: [
          {
            id: 'call_1',
            type: 'function',
            function: { name: 'servers_list', arguments: '{}' },
          },
        ],
      }),
      items,
    );
    const output = first.output as JsonObject[];
    const replayed = responsesToChat(
      {
        model: 'm',
        input: [
          { role: 'user', content: 'list' },
          { type: 'item_reference', id: output[0]?.id },
          { type: 'item_reference', id: output[1]?.id },
          { type: 'function_call_output', call_id: 'call_1', output: 'ok' },
        ],
      },
      items,
    );
    expect(replayed.messages).toEqual([
      { role: 'user', content: 'list' },
      {
        role: 'assistant',
        content: null,
        reasoning_content: 'need the list',
        tool_calls: [
          {
            id: 'call_1',
            type: 'function',
            function: { name: 'servers_list', arguments: '{}' },
          },
        ],
      },
      { role: 'tool', tool_call_id: 'call_1', content: 'ok' },
    ]);
  });

  it('rejects references it cannot resolve and unsupported input', () => {
    const items: ItemStore = new Map();
    expect(() =>
      responsesToChat(
        { model: 'm', input: [{ type: 'item_reference', id: 'fc_x' }] },
        items,
      ),
    ).toThrow('item_reference fc_x is not known');
    expect(() =>
      responsesToChat(
        { model: 'm', input: [{ type: 'web_search_call', id: 'ws_1' }] },
        items,
      ),
    ).toThrow('unsupported input item type: web_search_call');
    expect(() =>
      responsesToChat({ model: 'm', input: 'x', stream: true }, items),
    ).toThrow('streaming is not supported');
  });

  it('rejects non-function tools', () => {
    expect(() =>
      responsesToChat(
        { model: 'm', input: 'x', tools: [{ type: 'web_search' }] },
        new Map(),
      ),
    ).toThrow('unsupported tool type: web_search');
  });
});

describe('chatToResponses', () => {
  it('builds Responses output items and usage from a chat reply', () => {
    const items: ItemStore = new Map();
    const response = chatToResponses(
      chatReply({ content: 'Hi!', reasoning_content: 'greet' }),
      items,
    );
    const output = response.output as JsonObject[];
    expect(output.map((o) => o.type)).toEqual(['reasoning', 'message']);
    expect(response.status).toBe('completed');
    expect(response.usage).toEqual({
      input_tokens: 3,
      output_tokens: 2,
      total_tokens: 5,
    });
    expect(items.size).toBe(2);
  });

  it('marks a length-truncated reply incomplete', () => {
    const response = chatToResponses(
      {
        choices: [
          {
            finish_reason: 'length',
            message: { content: 'partial' },
          },
        ],
      },
      new Map(),
    );
    expect(response.status).toBe('incomplete');
    expect(response.incomplete_details).toEqual({
      reason: 'max_output_tokens',
    });
  });
});

describe('startOpenCodeProxy translation', () => {
  it('sends /v1/responses upstream as chat and returns a Responses body', async () => {
    const seen: { path?: string; body?: JsonObject; auth?: string } = {};
    const upstream = createServer((req, res) => {
      let raw = '';
      req.on('data', (chunk) => (raw += chunk));
      req.on('end', () => {
        seen.path = req.url;
        seen.body = JSON.parse(raw) as JsonObject;
        seen.auth = req.headers.authorization;
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(chatReply({ content: 'Hi!' })));
      });
    });
    await new Promise<void>((resolve) =>
      upstream.listen(0, '127.0.0.1', () => resolve()),
    );
    const port = (upstream.address() as { port: number }).port;
    const proxy = await startOpenCodeProxy({
      apiKey: 'GO-KEY',
      clientToken: 'TOKEN',
      upstream: `http://127.0.0.1:${port}/v1`,
    });
    try {
      const res = await fetch(`${proxy.baseUrl}/responses`, {
        method: 'POST',
        headers: {
          authorization: 'Bearer TOKEN',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ model: 'm', input: 'hi' }),
      });
      const body = (await res.json()) as JsonObject;
      expect(res.status).toBe(200);
      expect(body.object).toBe('response');
      expect((body.output as JsonObject[])[0]?.type).toBe('message');
      expect(seen.path).toBe('/v1/chat/completions');
      expect(seen.body?.messages).toEqual([{ role: 'user', content: 'hi' }]);
      expect(seen.auth).toBe('Bearer GO-KEY');
    } finally {
      await proxy.close();
      upstream.close();
    }
  });
});

describe('startOpenCodeProxy sessions', () => {
  async function recorder() {
    const sessions: string[] = [];
    const upstream = createServer((req, res) => {
      let raw = '';
      req.on('data', (chunk) => (raw += chunk));
      req.on('end', () => {
        sessions.push(String(req.headers['x-opencode-session']));
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(chatReply({ content: 'ok' })));
      });
    });
    await new Promise<void>((resolve) =>
      upstream.listen(0, '127.0.0.1', resolve),
    );
    const port = (upstream.address() as { port: number }).port;
    const proxy = await startOpenCodeProxy({
      apiKey: 'GO-KEY',
      clientToken: 'TOKEN',
      upstream: `http://127.0.0.1:${port}/v1`,
    });
    return {
      sessions,
      proxy,
      close: async () => {
        await proxy.close();
        upstream.close();
      },
    };
  }

  function post(
    proxy: Awaited<ReturnType<typeof startOpenCodeProxy>>,
    path: string,
    body: JsonObject,
    session?: string,
  ) {
    return fetch(`${proxy.baseUrl}${path}`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer TOKEN',
        'content-type': 'application/json',
        ...(session ? { 'x-opencode-session': session } : {}),
      },
      body: JSON.stringify(body),
    });
  }

  it('creates a fresh OpenCode session when no id is supplied', async () => {
    const { sessions, proxy, close } = await recorder();
    try {
      expect(
        (
          await post(proxy, '/chat/completions', {
            model: 'm',
            messages: [{ role: 'user', content: 'case one' }],
          })
        ).status,
      ).toBe(200);
      expect(
        (
          await post(proxy, '/chat/completions', {
            model: 'm',
            messages: [{ role: 'user', content: 'case two' }],
          })
        ).status,
      ).toBe(200);
      expect(sessions).toHaveLength(2);
      expect(sessions[0]).toMatch(/^ses_/);
      expect(sessions[1]).toMatch(/^ses_/);
      expect(sessions[1]).not.toBe(sessions[0]);
    } finally {
      await close();
    }
  });

  it('uses an explicit OpenCode session and scopes item references to it', async () => {
    const { sessions, proxy, close } = await recorder();
    try {
      const first = await post(
        proxy,
        '/responses',
        { model: 'm', input: 'case one' },
        'ses_case_one',
      );
      const firstBody = (await first.json()) as JsonObject;
      const itemId = String((firstBody.output as JsonObject[])[0]?.id);
      expect(
        (
          await post(
            proxy,
            '/responses',
            {
              model: 'm',
              input: [
                { type: 'message', role: 'user', content: 'go on' },
                { type: 'item_reference', id: itemId },
              ],
            },
            'ses_case_one',
          )
        ).status,
      ).toBe(200);
      expect(
        (
          await post(
            proxy,
            '/responses',
            {
              model: 'm',
              input: [{ type: 'item_reference', id: itemId }],
            },
            'ses_case_two',
          )
        ).status,
      ).toBe(400);
      expect(sessions).toEqual(['ses_case_one', 'ses_case_one']);
    } finally {
      await close();
    }
  });

  it('translates Responses continuations without an explicit session', async () => {
    const { sessions, proxy, close } = await recorder();
    try {
      const first = await post(proxy, '/responses', {
        model: 'm',
        input: 'case one',
      });
      const firstBody = (await first.json()) as JsonObject;
      const itemId = String((firstBody.output as JsonObject[])[0]?.id);
      expect(
        (
          await post(proxy, '/responses', {
            model: 'm',
            input: [
              { type: 'message', role: 'user', content: 'go on' },
              { type: 'item_reference', id: itemId },
            ],
          })
        ).status,
      ).toBe(200);
      expect(sessions).toHaveLength(2);
      expect(sessions[1]).not.toBe(sessions[0]);
    } finally {
      await close();
    }
  });

  it('logs the OpenCode session for each request', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'opencode-proxy-log-'));
    const logFile = join(dir, 'proxy.log');
    const sessions: string[] = [];
    const upstream = createServer((req, res) => {
      req.resume();
      req.on('end', () => {
        sessions.push(String(req.headers['x-opencode-session']));
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(chatReply({ content: 'ok' })));
      });
    });
    await new Promise<void>((resolve) =>
      upstream.listen(0, '127.0.0.1', () => resolve()),
    );
    const port = (upstream.address() as { port: number }).port;
    const proxy = await startOpenCodeProxy({
      apiKey: 'GO-KEY',
      clientToken: 'TOKEN',
      upstream: `http://127.0.0.1:${port}/v1`,
      logFile,
    });
    try {
      expect(
        (
          await post(
            proxy,
            '/chat/completions',
            {
              model: 'm',
              messages: [{ role: 'user', content: 'case one' }],
            },
            'ses_logged',
          )
        ).status,
      ).toBe(200);
      expect(sessions).toEqual(['ses_logged']);
      const [line] = readFileSync(logFile, 'utf8').trim().split('\n');
      expect(JSON.parse(line).session).toBe('ses_logged');
    } finally {
      await proxy.close();
      upstream.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
