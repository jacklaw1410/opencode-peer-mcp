# Evals

Evals are scenario-based model evaluations. They are different from unit and integration tests: a host model calls the MCP tools under test, and a judge model scores the result. Run them with `bun run evals`.

## Prerequisites

- Built output (`bun run build` is part of the script).
- `opencode` on `PATH`.
- Host provider key: `DEEPSEEK_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, or `GOOGLE_API_KEY`, matching `MCP_EVAL_PROVIDER`.
- Judge provider key when the judge is Anthropic or Google: `ANTHROPIC_API_KEY` or `GOOGLE_API_KEY`, unless overridden by `MCP_EVAL_JUDGE_API_KEY_ENV`. An OpenAI judge uses `OPENAI_API_KEY`.

## Process

1. Playwright global setup starts three fixture OpenCode servers on ports `49431` (alpha), `49432` (beta), and `49434` (write), plus a fixture model server on `49433`.
2. Global setup writes a local OpenCode service registration under `${OPENCODE_PEER_MCP_EVAL_ROOT}/discovery-state` for the zero-config project. The `opencode-peer-mcp-local-evals` Playwright project starts the MCP server without a config file, so it discovers that registration as the implicit `local` server.
3. If the host provider is `openai` and `OPENAI_BASE_URL` is not set, a local OpenCode proxy routes inference through `OPENCODE_GO_API_KEY`. Otherwise no model proxy is started. The proxy uses an optional `x-opencode-session` request header: if present, that value becomes the OpenCode session; if absent, the proxy creates a fresh OpenCode session for the request. Proxy logs record the session id for each exchange.
4. Each eval case sends a natural-language scenario to the host model via the MCP server tester.
5. A judge scores correctness and/or completeness against a 0.7 threshold.
6. Results are written under `.mcp-test-results/`; candidates under `.mcp-test-results/candidate/`; baselines under `.mcp-test-results/baseline/`.

Write cases mutate fixture state and run once. Read cases run `MCP_EVAL_ITERATIONS` times (default 10). The `opencode-peer-mcp-evals` project covers config-file and explicit multi-server behaviour. The `opencode-peer-mcp-local-evals` project covers zero-config discovery, including reads that omit the `server` argument when only one server is available.

## Environment variables

| Variable                                            | Purpose                                                                                                                                                                                             |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MCP_EVAL_PROVIDER`                                 | Host provider: `deepseek`, `openai`, `anthropic`, or `google`. Default `openai`.                                                                                                                    |
| `MCP_EVAL_MODEL`                                    | Host model id. With the default `openai` provider, the OpenCode Go model id `deepseek-v4.1-flash` is used; set this explicitly when using a custom `OPENAI_BASE_URL`. Required for other providers. |
| `MCP_EVAL_JUDGE_PROVIDER`                           | Judge provider: `openai`, `anthropic`, or `google`. Defaults to the host provider when valid; falls back to `openai` when the host provider is not a valid judge (for example `deepseek`).          |
| `MCP_EVAL_JUDGE_MODEL`                              | Judge model id. Required when judge provider differs from host provider.                                                                                                                            |
| `MCP_EVAL_JUDGE_REPS`                               | Global default judge calls per trial is `1`; the two judged cases use `3` when unset.                                                                                                               |
| `MCP_EVAL_JUDGE_API_KEY_ENV`                        | Env var holding the judge key for `anthropic`/`google`. OpenAI judge uses `OPENAI_API_KEY`.                                                                                                         |
| `MCP_EVAL_ITERATIONS`                               | Trials per read case. Default `10`.                                                                                                                                                                 |
| `MCP_EVAL_UPDATE_BASELINE`                          | Set to `1` to write candidate baselines from passing runs.                                                                                                                                          |
| `MCP_EVAL_COMPARE_BASELINE`                         | Set to `1` to compare against committed baselines.                                                                                                                                                  |
| `OPENCODE_GO_API_KEY`                               | Required for the local OpenCode proxy.                                                                                                                                                              |
| `OPENAI_BASE_URL`                                   | Set to use a custom endpoint instead of the OpenCode proxy.                                                                                                                                         |
| `MCP_EVAL_PROXY_LOG`                                | Optional path for proxy exchange logs.                                                                                                                                                              |
| `OPENCODE_PEER_MCP_EVAL_ROOT`                       | Fixture root. Default `/tmp/opencode-peer-mcp-evals`. Must be under `/tmp` or `os.tmpdir()` and is deleted recursively before and after each run.                                                   |
| `OPENCODE_ALPHA_PASSWORD`, `OPENCODE_BETA_PASSWORD` | Fixture server passwords. Defaults `alpha-pass`, `beta-pass`.                                                                                                                                       |

## Baseline workflow

- Run `MCP_EVAL_UPDATE_BASELINE=1 bun run evals` to create candidates. A candidate replaces the baseline only when every trial passes and no outage markers appear.
- Run `MCP_EVAL_COMPARE_BASELINE=1 bun run evals` to compare a run against committed baselines. A pass-rate drop greater than `0.1` is treated as a regression.
- Do not set both update and compare flags in one run.

Infrastructure errors (503s, rate limits, connection errors) are excluded from pass-rate comparison, but any case with an outage still fails via the outage assertion.
