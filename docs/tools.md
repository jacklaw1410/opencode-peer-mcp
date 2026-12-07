# MCP tools

Successful tool results are JSON. Errors set `isError: true` and return a plain-text message. Read-only tools never mutate OpenCode state. Write tools pass through the write gate.

The `server` parameter is optional when exactly one server is available. With multiple servers, omitting it returns an error listing the available ids. `sessions_search` is the exception: it searches every available server unless you pass `servers`.

## Server tools

| Tool           | Parameters | Description                                                                      |
| -------------- | ---------- | -------------------------------------------------------------------------------- |
| `servers_list` | none       | List available servers with id, description, url, timeout, and allowlist.        |
| `server_get`   | `server?`  | Get one server, including its description when set. Defaults to the only server. |

## Session read tools

| Tool               | Parameters                                                                                                           | Description                                                                                       |
| ------------------ | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `sessions_list`    | `server?`, `limit?`, `directory?`, `order?`, `search?`, `archived?`, `parent_id?`, `cursor?`, `project?`, `subpath?` | List sessions on one server. `limit` defaults to 50, range 1–100.                                 |
| `session_get`      | `server?`, `session_id`                                                                                              | Get a session record.                                                                             |
| `session_status`   | `server?`, `session_id`                                                                                              | Derive `busy`/`idle` from session timing data.                                                    |
| `session_messages` | `server?`, `session_id`, `limit?`, `order?`, `cursor?`, `type?`                                                      | Get messages. `limit` defaults to 50, range 1–200.                                                |
| `session_diff`     | `server?`, `session_id`, `from?`, `to?`, `context?`                                                                  | Get structured diffs for a turn range.                                                            |
| `sessions_search`  | `query`, `servers?`, `limit?`                                                                                        | Search across all available servers, or a subset. `limit` defaults to 20, per server, range 1–50. |
| `sessions_compare` | `server_a?`, `session_a`, `server_b?`, `session_b`                                                                   | Return two sessions side by side. Defaults each omitted server to the only available server.      |

## Write tools

Write tools are authorized by the global write flag and the server allowlist. No tool argument can bypass the allowlist.

| Tool                | Parameters                                                                                  | Description                                                                                                                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `session_create`    | `server?`, `directory`, `title?`, `agent?`, `model?`                                        | Create a session. `model` is `{ providerID, id, variant? }`. Allowlist token: `create` (or `*`).                                                                                                |
| `session_prompt`    | `server?`, `session_id?`, `prompt`, `wait_for?`, `directory?`, `title?`, `agent?`, `model?` | Send a prompt. Omit `session_id` to create a session and send the first prompt. `wait_for` is 1000–300000 ms. When set, returns `{ prompt, awaited, timed_out, message, session_id, created }`. |
| `session_update`    | `server?`, `session_id`, `directory?`, `model?`                                             | Move an existing session and/or switch its model without sending a prompt. Requires at least one of `directory` or `model`; move runs before model. `model` is `{ providerID, id, variant? }`.  |
| `session_interrupt` | `server?`, `session_id`                                                                     | Interrupt a session. Destructive hint is set.                                                                                                                                                   |
| `session_schedule`  | `server?`, `session_id`, `prompt`, `delay`                                                  | Send a prompt after a delay. Minimum 1 second, maximum 1 hour. Durations like `30s`, `2m30s`, or `in 5m`; also ISO timestamps. Not persistent.                                                  |

`session_prompt` can address an existing session with `session_id`, or create a new peer session and send the first prompt to it. Omit `session_id` to create; pass `directory` only to override the default directory. `title`, `agent`, and `model` are creation options. A call cannot include both `session_id` and `directory`, and creation options cannot be combined with `session_id`. The create path needs the `create` allowlist token (or `*`); that decision also authorizes the first prompt. The `create` token never authorizes an existing session. Every result includes `session_id` and `created`. Creating a session writes one `session_prompt` audit entry with `created:true`; a create failure writes `__create__` with `created:false`.

`session_update` changes an existing session without sending a prompt or creating one. Pass `directory` to move it, `model` to switch its model, or both. At least one is required. When both are present, the move runs first. Results are `{ session_id, updated }`, where `updated` is `["directory"]`, `["model"]`, or `["directory", "model"]` in applied order. It uses only the existing-session write gate: the `create` token never authorizes an update, including for a session whose id is `create`. A move failure stops the call before the model step. If the move succeeds and the model step fails, the error names the session, reports that the directory was applied, and reports the model step as failed; the call does not claim full success. Each allowed, denied, or failed call writes one `session_update` audit entry, including partial failures. A call that requests neither update throws before any record is written.

`session_prompt` and `session_schedule` append `[opencode-peer-mcp] session=<caller_session_id>` to the prompt text. The id comes from OpenCode's MCP call metadata (`_meta["ai.opencode/sessionID"]`). When OpenCode does not supply an id, only `[opencode-peer-mcp]` is appended. Scheduled prompts capture the id when scheduled. The marker is advisory, not proof of origin.

Audit records are written for allowed and denied writes. Invalid `session_schedule` delays throw before any record is written.
