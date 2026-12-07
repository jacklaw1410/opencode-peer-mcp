import type { ZodType } from 'zod';
import type { ResolvedServer } from './types.js';
import { HttpClient, type HttpRequestOptions } from './http.js';
import { Logger, type LogEntry, type LogLevel } from './logger.js';
import { evaluatePermission, type PermissionResult } from './permission.js';
import { signPrompt } from './signature.js';
import {
  actionResponseSchema,
  type ActionResponse,
  diffListResponseSchema,
  type DiffListResponse,
  messageListResponseSchema,
  type Message,
  type MessageListResponse,
  type Session,
  type SessionListResponse,
  sessionListResponseSchema,
  type SessionResponse,
  sessionResponseSchema,
} from './responses.js';

export interface AwaitedPrompt {
  prompt: ActionResponse;
  awaited: true;
  timed_out: boolean;
  message: Message | null;
  session_id: string;
  created: boolean;
}

export type PromptResult = Record<string, unknown> & {
  session_id: string;
  created: boolean;
};

export interface PeerServiceOptions {
  servers: ResolvedServer[];
  http: HttpClient;
  writable?: boolean;
  logger?: Logger;
}

export interface ServerSummary {
  id: string;
  description?: string;
  url: string;
  timeoutMs: number;
  allowlist: string[];
}

export interface SessionListOptions {
  limit?: number;
  directory?: string;
  order?: 'asc' | 'desc';
  search?: string;
  archived?: boolean;
  parentId?: string;
  cursor?: string;
  project?: string;
  subpath?: string;
}

export interface SessionMessageOptions {
  limit?: number;
  order?: 'asc' | 'desc';
  cursor?: string;
  type?: string;
}

export interface SessionDiffOptions {
  from?: string;
  to?: string;
  context?: number;
}

export interface SessionUpdateOptions {
  directory?: string;
  title?: string;
  archived?: boolean;
  model?: { providerID: string; id: string; variant?: string };
}

export type SessionUpdateKind = 'directory' | 'title' | 'archived' | 'model';

type SessionUpdateStep = 'directory' | 'metadata' | 'model';

type SessionMetadataField = Extract<SessionUpdateKind, 'title' | 'archived'>;

const SESSION_UPDATE_STEP_DETAIL: Record<SessionUpdateStep, string> = {
  directory: 'directory update failed',
  metadata: 'metadata update failed',
  model: 'model update failed',
};

interface SessionUpdateState {
  server: ResolvedServer;
  sessionId: string;
  allowlistDecision: string;
  planned: SessionUpdateKind[];
  unchanged: SessionUpdateKind[];
  applied: SessionUpdateKind[];
}

export const SESSION_UPDATE_REQUIRED_MESSAGE =
  'session_update requires at least one of directory, title, archived, or model.';

export function hasSessionUpdateFields(options: SessionUpdateOptions): boolean {
  return (
    options.directory !== undefined ||
    options.title !== undefined ||
    options.archived !== undefined ||
    options.model !== undefined
  );
}

export interface SessionUpdateResult {
  session_id: string;
  updated: SessionUpdateKind[];
  unchanged: SessionUpdateKind[];
}

export interface PromptSignatureOptions {
  callerSessionId?: string;
}

export interface PromptOptions extends PromptSignatureOptions {
  waitFor?: number | null;
  directory?: string;
  title?: string;
  agent?: string;
  model?: Record<string, unknown>;
}

export class PeerService {
  private readonly writable: boolean;
  private readonly logger: Logger;

  constructor(private readonly options: PeerServiceOptions) {
    this.writable =
      options.writable ??
      process.env.OPENCODE_PEER_MCP_WRITE_ENABLED === 'true';
    this.logger = options.logger ?? new Logger();
  }

  listServers(): ServerSummary[] {
    return this.options.servers.map((server) => this.serverSummary(server));
  }

  getServer(id?: string): ServerSummary {
    return this.serverSummary(this.resolveServer(id));
  }

  private serverSummary(server: ResolvedServer): ServerSummary {
    return {
      id: server.id,
      ...(server.description === undefined
        ? {}
        : { description: server.description }),
      url: server.url,
      timeoutMs: server.timeoutMs,
      allowlist: server.allowlist,
    };
  }

  private resolveServer(
    id: string | undefined,
    argName = 'server',
  ): ResolvedServer {
    if (id !== undefined) {
      const server = this.options.servers.find((item) => item.id === id);
      if (!server) throw new Error(`Unknown server: ${id}`);
      return server;
    }
    const available = this.options.servers;
    if (available.length === 0) {
      throw new Error(
        'No servers are available. Start OpenCode with `opencode serve --service`, or create a config file.',
      );
    }
    if (available.length === 1) return available[0]!;
    const ids = available.map((server) => server.id).join(', ');
    throw new Error(
      `Multiple servers are available: ${ids}. Pass the "${argName}" argument to choose one.`,
    );
  }

  private writeGate(
    server: ResolvedServer,
    allowlistEntry: string,
    kind: 'create' | 'session' = 'session',
  ): PermissionResult {
    const allowlisted =
      kind === 'create'
        ? server.allowlist.includes('*') || server.allowlist.includes('create')
        : server.allowlist.includes('*') ||
          (allowlistEntry !== 'create' &&
            server.allowlist.includes(allowlistEntry));
    return evaluatePermission({
      globalEnabled: this.writable,
      allowlisted,
    });
  }

  private async parsed<T>(
    schema: ZodType<T>,
    server: ResolvedServer,
    path: string,
    ...options: [HttpRequestOptions?]
  ): Promise<T> {
    return schema.parse(
      await this.options.http.request(server, path, ...options),
    );
  }

  async listSessions(
    serverId: string | undefined,
    params: SessionListOptions = {},
  ): Promise<SessionListResponse> {
    const server = this.resolveServer(serverId);
    const limit = Math.min(Math.max(params.limit ?? 50, 1), 100);
    const query: Record<string, string | number | undefined> = {
      limit,
    };
    if (params.directory) query.directory = params.directory;
    if (params.order) query.order = params.order;
    if (params.search) query.search = params.search;
    if (params.archived !== undefined) query.archived = String(params.archived);
    if (params.parentId) query.parentID = params.parentId;
    if (params.cursor) query.cursor = params.cursor;
    if (params.project) query.project = params.project;
    if (params.subpath) query.subpath = params.subpath;
    return this.parsed(sessionListResponseSchema, server, '/api/session', {
      query,
    });
  }

  async getSession(
    serverId: string | undefined,
    sessionId: string,
  ): Promise<SessionResponse> {
    const server = this.resolveServer(serverId);
    return this.parsed(
      sessionResponseSchema,
      server,
      `/api/session/${encodeURIComponent(sessionId)}`,
    );
  }

  async schedulePrompt(
    serverId: string | undefined,
    sessionId: string,
    prompt: string,
    delay: string,
    options: PromptSignatureOptions = {},
  ): Promise<{ scheduled: boolean; fires_at: string; delay_ms: number }> {
    const server = this.resolveServer(serverId);
    const gate = this.writeGate(server, sessionId);
    if (!gate.allowed) {
      await this.log(
        server.id,
        sessionId,
        'session_schedule',
        gate.decision,
        'warn',
        'denied',
      );
      throw new Error(`Write denied: ${gate.decision}`);
    }

    const fireIn = parseDelay(delay);

    const fireAt = new Date(Date.now() + fireIn).toISOString();
    const text = signPrompt(prompt, options.callerSessionId);

    setTimeout(async () => {
      try {
        await this.options.http.request(
          server,
          `/api/session/${encodeURIComponent(sessionId)}/prompt`,
          {
            method: 'POST',
            body: { text },
          },
        );
        await this.log(
          server.id,
          sessionId,
          'session_schedule',
          gate.decision,
          'info',
          'success',
        );
      } catch (error) {
        const msg = errorMessage(error);
        await this.log(
          server.id,
          sessionId,
          'session_schedule',
          gate.decision,
          'error',
          `error: ${msg}`,
        );
      }
    }, fireIn);

    await this.log(
      server.id,
      sessionId,
      'session_schedule',
      gate.decision,
      'info',
      'scheduled',
    );
    return { scheduled: true, fires_at: fireAt, delay_ms: fireIn };
  }

  async getSessionStatus(
    serverId: string | undefined,
    sessionId: string,
  ): Promise<{ status: 'busy' | 'idle'; session: SessionResponse }> {
    const session = await this.getSession(serverId, sessionId);
    const busy = session.data.time?.busy ?? 0;
    const idle = session.data.time?.idle ?? 0;
    const status = busy > idle ? 'busy' : 'idle';
    return { status, session };
  }

  async getSessionMessages(
    serverId: string | undefined,
    sessionId: string,
    params: SessionMessageOptions = {},
  ): Promise<MessageListResponse> {
    const server = this.resolveServer(serverId);
    const limit = Math.min(Math.max(params.limit ?? 50, 1), 200);
    const query: Record<string, string | number | undefined> = { limit };
    if (params.order) query.order = params.order;
    if (params.cursor) query.cursor = params.cursor;
    if (params.type) query.type = params.type;
    return this.parsed(
      messageListResponseSchema,
      server,
      `/api/session/${encodeURIComponent(sessionId)}/message`,
      { query },
    );
  }

  async getSessionDiff(
    serverId: string | undefined,
    sessionId: string,
    params: SessionDiffOptions = {},
  ): Promise<DiffListResponse> {
    const server = this.resolveServer(serverId);
    const query: Record<string, string | number | undefined> = {};
    if (params.from) query.from = params.from;
    if (params.to) query.to = params.to;
    if (params.context !== undefined) query.context = params.context;
    return this.parsed(
      diffListResponseSchema,
      server,
      `/api/session/${encodeURIComponent(sessionId)}/diff`,
      { query },
    );
  }

  async searchSessions(
    serverIds: string[] | undefined,
    query: string,
    limit = 20,
  ): Promise<Array<{ server: string; session: Session }>> {
    const targets =
      serverIds && serverIds.length > 0
        ? serverIds.map((id) => this.resolveServer(id, 'servers'))
        : this.options.servers;
    const perServerLimit = Math.min(Math.max(limit, 1), 50);
    const results = await Promise.all(
      targets.map(async (server) => {
        const response = await this.parsed(
          sessionListResponseSchema,
          server,
          '/api/session',
          {
            query: { limit: perServerLimit, search: query },
          },
        );
        return response.data.map((item) => ({
          server: server.id,
          session: item,
        }));
      }),
    );
    return results.flat();
  }

  async compareSessions(
    serverA: string | undefined,
    sessionA: string,
    serverB: string | undefined,
    sessionB: string,
  ): Promise<{
    a: { server: string; session: SessionResponse };
    b: { server: string; session: SessionResponse };
  }> {
    const aServer = this.resolveServer(serverA, 'server_a');
    const bServer = this.resolveServer(serverB, 'server_b');
    const [a, b] = await Promise.all([
      this.getSession(aServer.id, sessionA),
      this.getSession(bServer.id, sessionB),
    ]);
    return {
      a: { server: aServer.id, session: a },
      b: { server: bServer.id, session: b },
    };
  }

  private createRemoteSession(
    server: ResolvedServer,
    params: Record<string, unknown>,
  ): Promise<SessionResponse> {
    const { directory, ...rest } = params;
    // The session API places sessions by location.directory; a top-level
    // directory field is ignored and the session lands in the server cwd.
    const body =
      directory === undefined ? rest : { ...rest, location: { directory } };
    return this.parsed(sessionResponseSchema, server, '/api/session', {
      method: 'POST',
      body,
    });
  }

  async createSession(
    serverId: string | undefined,
    params: Record<string, unknown>,
  ): Promise<SessionResponse> {
    const server = this.resolveServer(serverId);
    const gate = this.writeGate(server, 'create', 'create');
    if (!gate.allowed) {
      await this.log(
        server.id,
        '__create__',
        'session_create',
        gate.decision,
        'warn',
        'denied',
      );
      throw new Error(`Write denied: ${gate.decision}`);
    }
    let response: SessionResponse;
    try {
      response = await this.createRemoteSession(server, params);
    } catch (error) {
      const result = describeError(error);
      await this.log(
        server.id,
        '__create__',
        'session_create',
        gate.decision,
        'error',
        result,
      );
      throw error;
    }
    await this.log(
      server.id,
      response.data.id ?? '__create__',
      'session_create',
      gate.decision,
      'info',
      'success',
    );
    return response;
  }

  async updateSession(
    serverId: string | undefined,
    sessionId: string,
    options: SessionUpdateOptions,
  ): Promise<SessionUpdateResult> {
    if (!hasSessionUpdateFields(options)) {
      throw new Error(SESSION_UPDATE_REQUIRED_MESSAGE);
    }
    const server = this.resolveServer(serverId);
    const gate = this.writeGate(server, sessionId);
    if (!gate.allowed) {
      await this.log(
        server.id,
        sessionId,
        'session_update',
        gate.decision,
        'warn',
        'denied',
      );
      throw new Error(`Write denied: ${gate.decision}`);
    }

    const sessionPath = `/api/session/${encodeURIComponent(sessionId)}`;
    const planned: SessionUpdateKind[] = [];
    if (options.directory !== undefined) planned.push('directory');
    if (options.title !== undefined) planned.push('title');
    if (options.archived !== undefined) planned.push('archived');
    if (options.model !== undefined) planned.push('model');

    let current: SessionResponse;
    try {
      current = await this.parsed(sessionResponseSchema, server, sessionPath);
    } catch (error) {
      const detail = errorMessage(error);
      const plannedText = listOrNone(planned);
      await this.log(
        server.id,
        sessionId,
        'session_update',
        gate.decision,
        'error',
        `error: read failed; applied=none; unchanged=none; not_attempted=${plannedText}; no writes were attempted; retrying is safe: ${detail}`,
      );
      throw new Error(
        `Session ${sessionId} read failed; applied: none; unchanged: none; not attempted: ${plannedText}; no writes were attempted; retrying is safe: ${detail}`,
        { cause: error },
      );
    }

    const unchanged: SessionUpdateKind[] = [];
    const currentDirectory = current.data.location?.directory;
    if (
      options.directory !== undefined &&
      currentDirectory !== undefined &&
      normalizeDirectoryForComparison(currentDirectory) ===
        normalizeDirectoryForComparison(options.directory)
    ) {
      unchanged.push('directory');
    }
    if (options.title !== undefined && current.data.title === options.title) {
      unchanged.push('title');
    }
    if (
      options.archived !== undefined &&
      (typeof current.data.time?.archived === 'number') === options.archived
    ) {
      unchanged.push('archived');
    }
    if (options.model !== undefined) {
      const currentModel = current.data.model;
      const sameModel =
        currentModel?.providerID === options.model.providerID &&
        currentModel?.id === options.model.id &&
        (options.model.variant === undefined ||
          currentModel?.variant === options.model.variant);
      if (sameModel) unchanged.push('model');
    }

    const state: SessionUpdateState = {
      server,
      sessionId,
      allowlistDecision: gate.decision,
      planned,
      unchanged,
      applied: [],
    };

    if (options.directory !== undefined && !unchanged.includes('directory')) {
      const directory = options.directory;
      await this.applySessionUpdateStep(state, 'directory', ['directory'], () =>
        this.options.http.request(server, `${sessionPath}/move`, {
          method: 'POST',
          body: { directory },
        }),
      );
    }

    const metadataFields: SessionMetadataField[] = [];
    if (options.title !== undefined && !unchanged.includes('title')) {
      metadataFields.push('title');
    }
    if (options.archived !== undefined && !unchanged.includes('archived')) {
      metadataFields.push('archived');
    }
    if (metadataFields.length > 0) {
      const body: { title?: string; archived?: boolean } = {};
      if (metadataFields.includes('title')) body.title = options.title;
      if (metadataFields.includes('archived')) body.archived = options.archived;
      await this.applySessionUpdateStep(state, 'metadata', metadataFields, () =>
        this.options.http.request(server, sessionPath, {
          method: 'PATCH',
          body,
        }),
      );
    }

    if (options.model !== undefined && !unchanged.includes('model')) {
      const model = options.model;
      await this.applySessionUpdateStep(state, 'model', ['model'], () =>
        this.options.http.request(server, `${sessionPath}/model`, {
          method: 'POST',
          body: { model },
        }),
      );
    }

    await this.log(
      server.id,
      sessionId,
      'session_update',
      gate.decision,
      'info',
      `success: applied=${listOrNone(state.applied)}; unchanged=${listOrNone(state.unchanged)}`,
    );
    return {
      session_id: sessionId,
      updated: state.applied,
      unchanged: state.unchanged,
    };
  }

  private async applySessionUpdateStep(
    state: SessionUpdateState,
    step: SessionUpdateStep,
    fields: SessionUpdateKind[],
    request: () => Promise<unknown>,
  ): Promise<void> {
    try {
      await request();
    } catch (error) {
      await this.failSessionUpdate(
        state,
        step,
        fields,
        `${SESSION_UPDATE_STEP_DETAIL[step]}: ${errorMessage(error)}`,
        error,
      );
    }
    state.applied.push(...fields);
  }

  private async failSessionUpdate(
    state: SessionUpdateState,
    failedStep: SessionUpdateStep,
    failedFields: SessionUpdateKind[],
    detail: string,
    cause: unknown,
  ): Promise<never> {
    const notAttempted = state.planned.filter(
      (field) =>
        !state.applied.includes(field) &&
        !state.unchanged.includes(field) &&
        !failedFields.includes(field),
    );
    const appliedText = listOrNone(state.applied);
    const unchangedText = listOrNone(state.unchanged);
    const failedText = listOrNone(failedFields);
    const notAttemptedText = listOrNone(notAttempted);
    const result = `${state.applied.length > 0 ? 'partial' : 'error'}: failed=${failedText}; applied=${appliedText}; unchanged=${unchangedText}; not_attempted=${notAttemptedText}; ${detail}`;
    await this.log(
      state.server.id,
      state.sessionId,
      'session_update',
      state.allowlistDecision,
      'error',
      result,
    );
    throw new Error(
      `Session ${state.sessionId} update failed at ${failedStep}; failed fields: ${failedText}; applied: ${appliedText}; unchanged: ${unchangedText}; not attempted: ${notAttemptedText}; no rollback was performed; retrying is safe because fields already at the requested value are skipped: ${detail}`,
      { cause },
    );
  }

  private validatePromptArguments(
    sessionId: string | undefined,
    options: PromptOptions,
  ): void {
    if (sessionId !== undefined && options.directory !== undefined) {
      throw new Error(
        'session_id and directory cannot be used together; directory creates a new session.',
      );
    }
    if (
      sessionId !== undefined &&
      (options.title !== undefined ||
        options.agent !== undefined ||
        options.model !== undefined)
    ) {
      throw new Error(
        'title, agent, and model create a new session; omit session_id to use them.',
      );
    }
  }

  async promptSession(
    serverId: string | undefined,
    sessionId: string | undefined,
    prompt: string,
    options: PromptOptions = {},
  ): Promise<PromptResult | AwaitedPrompt> {
    this.validatePromptArguments(sessionId, options);
    const server = this.resolveServer(serverId);
    const created = sessionId === undefined;
    let targetSessionId: string;
    let gate: PermissionResult;

    if (created) {
      gate = this.writeGate(server, 'create', 'create');
      if (!gate.allowed) {
        await this.logPromptAttempt(
          server.id,
          '__create__',
          gate.decision,
          'warn',
          'denied',
          false,
        );
        throw new Error(`Write denied: ${gate.decision}`);
      }
      let sessionResponse: SessionResponse;
      try {
        sessionResponse = await this.createRemoteSession(server, {
          directory: options.directory,
          title: options.title,
          agent: options.agent,
          model: options.model,
        });
      } catch (error) {
        await this.logPromptAttempt(
          server.id,
          '__create__',
          gate.decision,
          'error',
          describeError(error),
          false,
        );
        throw error;
      }
      if (!sessionResponse.data.id) {
        const error = new Error(
          'Session creation response did not include an id',
        );
        await this.logPromptAttempt(
          server.id,
          '__create__',
          gate.decision,
          'error',
          describeError(error),
          false,
        );
        throw error;
      }
      targetSessionId = sessionResponse.data.id;
    } else {
      targetSessionId = sessionId;
      gate = this.writeGate(server, targetSessionId);
      if (!gate.allowed) {
        await this.logPromptAttempt(
          server.id,
          targetSessionId,
          gate.decision,
          'warn',
          'denied',
          false,
        );
        throw new Error(`Write denied: ${gate.decision}`);
      }
    }

    let response: ActionResponse;
    try {
      const text = signPrompt(prompt, options.callerSessionId);
      response = await this.parsed(
        actionResponseSchema,
        server,
        `/api/session/${encodeURIComponent(targetSessionId)}/prompt`,
        { method: 'POST', body: { text } },
      );
    } catch (error) {
      const result = describeError(error);
      await this.logPromptAttempt(
        server.id,
        targetSessionId,
        gate.decision,
        'error',
        result,
        created,
      );
      if (created) {
        throw new Error(
          `Prompt failed for created session ${targetSessionId}: ${result}`,
          { cause: error },
        );
      }
      throw error;
    }

    // Await mode: poll until idle or timeout
    const waitFor = options.waitFor;
    if (waitFor && waitFor > 0) {
      try {
        const { timedOut, message } = await this.waitForPrompt(
          serverId,
          targetSessionId,
          waitFor,
        );
        await this.logPromptAttempt(
          server.id,
          targetSessionId,
          gate.decision,
          'info',
          'success',
          created,
        );
        return {
          prompt: response,
          awaited: true,
          timed_out: timedOut,
          message,
          session_id: targetSessionId,
          created,
        };
      } catch (error) {
        const message = created
          ? `Created session ${targetSessionId}, but waiting failed: ${describeError(error)}`
          : `Waiting for session ${targetSessionId} failed: ${describeError(error)}`;
        await this.logPromptAttempt(
          server.id,
          targetSessionId,
          gate.decision,
          'error',
          message,
          created,
        );
        throw new Error(message, { cause: error });
      }
    }

    await this.logPromptAttempt(
      server.id,
      targetSessionId,
      gate.decision,
      'info',
      'success',
      created,
    );
    return { ...response, session_id: targetSessionId, created };
  }

  private async waitForPrompt(
    serverId: string | undefined,
    sessionId: string,
    waitFor: number,
  ): Promise<{ timedOut: boolean; message: Message | null }> {
    const timeoutMs = Math.min(Math.max(waitFor, 1000), 300000);
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const status = await this.getSessionStatus(serverId, sessionId);
      if (status.status === 'idle') break;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    // Fetch latest messages
    const messages = await this.getSessionMessages(serverId, sessionId, {
      limit: 5,
      order: 'desc',
    });
    const assistantMsg = messages.data.find((m) => m.type === 'assistant');
    return { timedOut: Date.now() >= deadline, message: assistantMsg ?? null };
  }

  private logPromptAttempt(
    server: string,
    session: string,
    allowlistDecision: string,
    level: LogLevel,
    result: string,
    created: boolean,
  ): Promise<void> {
    return this.log(
      server,
      session,
      'session_prompt',
      allowlistDecision,
      level,
      result,
      created,
    );
  }

  async interruptSession(
    serverId: string | undefined,
    sessionId: string,
  ): Promise<ActionResponse> {
    const server = this.resolveServer(serverId);
    const gate = this.writeGate(server, sessionId);
    let result = 'denied';
    if (gate.allowed) {
      try {
        const response = await this.parsed(
          actionResponseSchema,
          server,
          `/api/session/${encodeURIComponent(sessionId)}/interrupt`,
          { method: 'POST' },
        );
        result = 'success';
        await this.log(
          server.id,
          sessionId,
          'session_interrupt',
          gate.decision,
          'info',
          result,
        );
        return response;
      } catch (error) {
        result = describeError(error);
        await this.log(
          server.id,
          sessionId,
          'session_interrupt',
          gate.decision,
          'error',
          result,
        );
        throw error;
      }
    }
    await this.log(
      server.id,
      sessionId,
      'session_interrupt',
      gate.decision,
      'warn',
      result,
    );
    throw new Error(`Write denied: ${gate.decision}`);
  }

  private async log(
    server: string,
    session: string,
    tool: string,
    allowlistDecision: string,
    level: LogLevel,
    result: string,
    created?: boolean,
  ): Promise<void> {
    const entry: LogEntry = {
      timestamp: new Date().toISOString(),
      level,
      server,
      session,
      tool,
      allowlistDecision,
      result,
      ...(created === undefined ? {} : { created }),
    };
    await this.logger.log(entry);
  }
}

function listOrNone(values: readonly string[]): string {
  return values.length === 0 ? 'none' : values.join(', ');
}

// Equality ignores trailing separators only. The caller's original value is
// still sent to the server; this never resolves symlinks, "..", or rewrites.
function normalizeDirectoryForComparison(value: string): string {
  if (value === '') return '';
  const trimmed = value.replace(/\/+$/, '');
  return trimmed === '' ? '/' : trimmed;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function describeError(error: unknown): string {
  return `error: ${errorMessage(error)}`;
}

function parseDelay(input: string): number {
  const parsed = Date.parse(input);
  if (!isNaN(parsed)) {
    const delay = parsed - Date.now();
    const clamped = delay < 0 ? 0 : delay;
    if (clamped > 60 * 60 * 1000)
      throw new Error(
        `Delay exceeds 1 hour: ${input}. Use OpenCode built-in automations for longer waits.`,
      );
    if (clamped < 1000)
      throw new Error(`Delay must be at least 1 second: ${input}.`);
    return clamped;
  }
  const cleaned = input.replace(/^in\s+/i, '').trim();
  const match = cleaned.match(
    /^(\d+)\s*(s|sec|seconds?|m|min|minutes?|h|hr|hours?)$/i,
  );
  if (match) {
    const n = parseInt(match[1], 10);
    const unit = match[2].toLowerCase();
    let ms = 0;
    if (unit.startsWith('s')) ms = n * 1000;
    else if (unit.startsWith('m')) ms = n * 60 * 1000;
    else if (unit.startsWith('h')) ms = n * 60 * 60 * 1000;
    if (ms > 60 * 60 * 1000)
      throw new Error(
        `Delay exceeds 1 hour: ${input}. Use OpenCode built-in automations for longer waits.`,
      );
    if (ms < 1000)
      throw new Error(`Delay must be at least 1 second: ${input}.`);
    return ms;
  }
  const parts = cleaned.match(/(\d+)\s*(h|m|s)/gi);
  if (parts && parts.length > 1) {
    let total = 0;
    for (const part of parts) {
      const m = part.match(/(\d+)\s*(h|m|s)/i);
      if (m) {
        const n = parseInt(m[1], 10);
        const u = m[2].toLowerCase();
        if (u === 'h') total += n * 3600000;
        else if (u === 'm') total += n * 60000;
        else if (u === 's') total += n * 1000;
      }
    }
    if (total > 60 * 60 * 1000)
      throw new Error(
        `Delay exceeds 1 hour: ${input}. Use OpenCode built-in automations for longer waits.`,
      );
    if (total < 1000 || total <= 0)
      throw new Error(`Delay must be at least 1 second: ${input}.`);
    return total;
  }
  throw new Error(
    `Cannot parse delay: ${input}. Use a duration like "30s", "5m", "1h" or an ISO timestamp like "2026-11-22T13:00:00".`,
  );
}
