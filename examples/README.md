# Examples

- `opencode-plugin.json`: OpenCode V2 plugin registration. Equivalent to running `opencode plugin add opencode-peer-mcp`, with options set explicitly. Do not combine the plugin with a manual MCP entry for the bridge.
- `opencode-mcp-local.json`: MCP client registration for same-machine use. No config file and no YAML. The bridge discovers the local OpenCode server and exposes it as `local`.
- `servers.yaml`: optional cross-machine config with Basic auth and narrow write allowlists. Secrets are referenced by environment variable name.
- `opencode-mcp.json`: MCP client registration that points at `servers.yaml`.

`servers.yaml` references `OPENCODE_LOCAL_PASSWORD` and `OPENCODE_REMOTE_PASSWORD`. Set those variables in the process that launches the MCP server; do not put secret values in either file.
