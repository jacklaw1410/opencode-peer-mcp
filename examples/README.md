# Examples

- `opencode-mcp-local.json`: MCP client registration for same-machine use. This is the entry `opencode mcp add opencode-peer -- npx -y opencode-peer-mcp` writes to the project `opencode.json`. No config file and no YAML. The bridge discovers the local OpenCode server and exposes it as `local`.
- `servers.yaml`: optional cross-machine config with Basic auth and narrow write allowlists. Secrets are referenced by environment variable name.
- `opencode-mcp.json`: MCP client registration that points at `servers.yaml`.

`servers.yaml` references `OPENCODE_LOCAL_PASSWORD` and `OPENCODE_REMOTE_PASSWORD`. Set those variables in the process that launches the MCP server; do not put secret values in either file.
