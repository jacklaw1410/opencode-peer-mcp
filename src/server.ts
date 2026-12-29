import { readFileSync } from 'node:fs';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  hasSessionUpdateFields,
  SESSION_UPDATE_REQUIRED_MESSAGE,
  type PeerService,
} from './service.js';

const { version } = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
) as { version: string };

const serverArg = z
  .string()
  .min(1)
  .optional()
  .describe('Server id. Omit when exactly one server is available.');

const modelArg = z
  .object({
    providerID: z.string().min(1).describe('Provider id (e.g. opencode-go).'),
    id: z.string().min(1).describe('Model id (e.g. beam-free).'),
    variant: z.string().optional().describe('Model variant.'),
  })
  .optional();

const sessionUpdateArg = z
  .object({
    server: serverArg,
    session_id: z.string().min(1).describe('Session id on that server.'),
    directory: z
      .string()
      .min(1)
      .optional()
      .describe('New working directory for the session.'),
    title: z.string().min(1).optional().describe('New session title.'),
    archived: z
      .boolean()
      .optional()
      .describe('Archive the session with true or restore it with false.'),
    model: modelArg.describe('New model for the session.'),
  })
  .describe('Provide directory, title, archived, model, or a combination.');

export function createMcpServer(service: PeerService): McpServer {
  const server = new McpServer({ name: 'opencode-peer-mcp', version });

  server.tool(
    'servers_list',
    'List available OpenCode servers. Without a config file, the local server on this machine is discovered automatically.',
    {},
    { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    async () => {
      return jsonResult(service.listServers());
    },
  );

  server.tool(
    'server_get',
    'Get one OpenCode server, including its description when configured. Omit the server argument when exactly one server is available.',
    {
      server: serverArg,
    },
    { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    async ({ server: serverId }) => {
      try {
        return jsonResult(service.getServer(serverId));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.tool(
    'sessions_list',
    'List sessions on one server. Use this for a single server, including filtered listings; sessions_search is for searches across servers. Omit the server argument when exactly one server is available.',
    {
      server: serverArg,
      limit: z
        .number()
        .int()
        .positive()
        .max(100)
        .optional()
        .describe('Max sessions to return.'),
      directory: z.string().optional().describe('Filter by working directory.'),
      order: z
        .enum(['asc', 'desc'])
        .optional()
        .describe('Sort order by updated time.'),
      search: z
        .string()
        .optional()
        .describe('Substring to match in the session title.'),
      archived: z.boolean().optional().describe('Include archived sessions.'),
      parent_id: z.string().optional().describe('Filter by parent session id.'),
      cursor: z
        .string()
        .optional()
        .describe('Pagination cursor from previous page.'),
      project: z.string().optional().describe('Filter by project id.'),
      subpath: z.string().optional().describe('Filter by subpath.'),
    },
    { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    async ({
      server,
      limit,
      directory,
      order,
      archived,
      parent_id,
      cursor,
      project,
      subpath,
      search,
    }) => {
      try {
        return jsonResult(
          await service.listSessions(server, {
            limit,
            directory,
            order,
            search,
            archived,
            parentId: parent_id,
            cursor,
            project,
            subpath,
          }),
        );
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.tool(
    'session_get',
    'Get a session by ID from one server. Omit the server argument when exactly one server is available.',
    {
      server: serverArg,
      session_id: z.string().min(1).describe('Session id on that server.'),
    },
    { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    async ({ server, session_id }) => {
      try {
        return jsonResult(await service.getSession(server, session_id));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.tool(
    'session_status',
    'Get the derived run status (busy or idle) for a session and its session record. Use this to check whether a session is still running; use session_get for session details, session_messages for message content, and session_diff for file changes. Reads the session and derives status as busy when session time.busy > time.idle, otherwise idle (including equal or missing timing). Read-only. Returns { status: "busy" | "idle", session: <session_get response> }. Omit the server argument when exactly one server is available.',
    {
      server: serverArg,
      session_id: z
        .string()
        .min(1)
        .describe('Session whose run status to read.'),
    },
    { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    async ({ server, session_id }) => {
      try {
        return jsonResult(await service.getSessionStatus(server, session_id));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.tool(
    'session_messages',
    'Get messages for a session. Returns only the message list; does not fetch session details or status.',
    {
      server: serverArg,
      session_id: z.string().min(1).describe('Session id on that server.'),
      limit: z
        .number()
        .int()
        .positive()
        .max(200)
        .optional()
        .describe('Max messages to return.'),
      order: z
        .enum(['asc', 'desc'])
        .optional()
        .describe('Sort order by updated time.'),
      cursor: z
        .string()
        .optional()
        .describe('Pagination cursor from previous page.'),
      type: z.string().optional().describe('Filter by message type.'),
    },
    { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    async ({ server, session_id, limit, order, cursor, type }) => {
      try {
        return jsonResult(
          await service.getSessionMessages(server, session_id, {
            limit,
            order,
            cursor,
            type,
          }),
        );
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.tool(
    'session_diff',
    'Get structured diffs for a session turn. Returns only the diff; does not fetch messages or session details.',
    {
      server: serverArg,
      session_id: z.string().min(1).describe('Session id on that server.'),
      from: z.string().optional().describe('Starting turn id.'),
      to: z.string().optional().describe('Ending turn id.'),
      context: z
        .number()
        .int()
        .nonnegative()
        .optional()
        .describe('Lines of context around changes.'),
    },
    { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    async ({ server, session_id, from, to, context }) => {
      try {
        return jsonResult(
          await service.getSessionDiff(server, session_id, {
            from,
            to,
            context,
          }),
        );
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.tool(
    'sessions_search',
    'Search sessions across all available servers. Returns matching sessions with their ids, titles, and time.updated; no follow-up calls are needed for topic or recency questions. Omit the servers parameter to search every server; do not call servers_list first.',
    {
      servers: z
        .array(z.string().min(1))
        .optional()
        .describe(
          'Server ids to search. Omit to search all available servers.',
        ),
      query: z.string().min(1).describe('Search query.'),
      limit: z
        .number()
        .int()
        .positive()
        .max(50)
        .optional()
        .describe('Max results per server.'),
    },
    { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    async ({ servers, query, limit }) => {
      try {
        return jsonResult(await service.searchSessions(servers, query, limit));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.tool(
    'sessions_compare',
    'Compare two sessions. Returns both sessions side by side; does not fetch messages or diffs. Omit a server argument when exactly one server is available.',
    {
      server_a: serverArg.describe(
        'First server id. Omit when exactly one server is available.',
      ),
      session_a: z.string().min(1).describe('First session id.'),
      server_b: serverArg.describe(
        'Second server id. Omit when exactly one server is available.',
      ),
      session_b: z.string().min(1).describe('Second session id.'),
    },
    { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    async ({ server_a, session_a, server_b, session_b }) => {
      try {
        return jsonResult(
          await service.compareSessions(
            server_a,
            session_a,
            server_b,
            session_b,
          ),
        );
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.tool(
    'session_prompt',
    'Prompt a session on one server. Omit session_id to create a session and send the first prompt to it. Omit the server argument when exactly one server is available.',
    {
      server: serverArg,
      session_id: z
        .string()
        .min(1)
        .optional()
        .describe('Session id on that server. Omit to create a new session.'),
      prompt: z.string().min(1).describe('Prompt text to send.'),
      wait_for: z
        .number()
        .int()
        .min(1000)
        .max(300000)
        .optional()
        .describe(
          'Wait up to this many milliseconds for the remote session to complete, then return its response. Null/omitted returns immediately.',
        ),
      directory: z
        .string()
        .min(1)
        .optional()
        .describe(
          'Working directory for a new session. Cannot be combined with session_id. Omit for the server default.',
        ),
      title: z
        .string()
        .optional()
        .describe(
          'Title for a new session. Cannot be combined with session_id.',
        ),
      agent: z
        .string()
        .optional()
        .describe(
          'Agent name for a new session. Cannot be combined with session_id.',
        ),
      model: modelArg.describe(
        'Model for a new session. Cannot be combined with session_id.',
      ),
    },
    {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    async (
      { server, session_id, prompt, wait_for, directory, title, agent, model },
      extra,
    ) => {
      try {
        return jsonResult(
          await service.promptSession(server, session_id, prompt, {
            waitFor: wait_for ?? null,
            callerSessionId: readCallerSessionId(extra._meta),
            directory,
            title,
            agent,
            model,
          }),
        );
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'session_update',
    {
      description:
        'Move an existing session, change its title or archive state, and/or switch its model without sending a prompt. Requires at least one of directory, title, archived, or model. After the write gate, reads the session, compares each requested field, and writes only fields that differ; already-matching fields are returned as unchanged. Retry-safe: repeated calls and retries after partial failure skip fields already at the requested value. Uses the existing-session write gate; the create token does not apply.',
      inputSchema: sessionUpdateArg,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ server, session_id, directory, title, archived, model }) => {
      if (!hasSessionUpdateFields({ directory, title, archived, model })) {
        return errorResult(new Error(SESSION_UPDATE_REQUIRED_MESSAGE));
      }
      try {
        return jsonResult(
          await service.updateSession(server, session_id, {
            directory,
            title,
            archived,
            model,
          }),
        );
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.tool(
    'session_interrupt',
    'Stop the current running prompt or generation for a session on one server. Use this to cancel slow or unwanted work; use session_update to archive, move, rename, or change a session model. Requires write access and an allowlisted session id, "*", or the create token; create authorizes interrupts. Denied calls fail with "Write denied: <reason>". Allowed and denied write attempts are audited. Returns the server action response as JSON, or null when the server sends an empty body. It stops in-flight work without deleting the session. Omit the server argument when exactly one server is available.',
    {
      server: serverArg,
      session_id: z
        .string()
        .min(1)
        .describe('Session whose running prompt or generation to stop.'),
    },
    {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
    async ({ server, session_id }) => {
      try {
        return jsonResult(await service.interruptSession(server, session_id));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.tool(
    'session_schedule',
    'Schedule a message on a session after a delay. Fire-and-forget: does not survive server restart. For recurring checks, use OpenCode built-in automations.',
    {
      server: serverArg,
      session_id: z.string().min(1).describe('Session id on that server.'),
      prompt: z
        .string()
        .min(1)
        .describe('Prompt text to send when the timer fires.'),
      delay: z
        .string()
        .min(1)
        .describe(
          'When to fire: a duration like "30s", "5m", "1h", "90s", "2m30s" or an ISO timestamp like "2026-11-22T13:00:00". Max 1 hour.',
        ),
    },
    {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    async ({ server, session_id, prompt, delay }, extra) => {
      try {
        return jsonResult(
          await service.schedulePrompt(server, session_id, prompt, delay, {
            callerSessionId: readCallerSessionId(extra._meta),
          }),
        );
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  return server;
}

function jsonResult(data: unknown) {
  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(data ?? null, null, 2),
      },
    ],
  };
}

function readCallerSessionId(meta: unknown): string | undefined {
  if (!meta || typeof meta !== 'object') return undefined;
  const value = (meta as Record<string, unknown>)['ai.opencode/sessionID'];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function errorResult(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return {
    isError: true,
    content: [{ type: 'text' as const, text: message }],
  };
}
