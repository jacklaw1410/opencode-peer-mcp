# MCP Registry runbook

This runbook publishes the npm package and its [MCP Registry](https://modelcontextprotocol.io/registry) metadata. The npm package ships the code. The registry publishes a `server.json` record that points at the npm package. The registry does not host code.

The runbook does not publish anything by itself. Run each step deliberately.

## One-time setup

Install the publisher CLI:

```bash
curl -fsSL "https://github.com/modelcontextprotocol/registry/releases/latest/download/mcp-publisher_$(uname -s | tr '[:upper:]' '[:lower:]')_$(uname -m | sed 's/x86_64/amd64/;s/aarch64/arm64/').tar.gz" | tar xz mcp-publisher
sudo mv mcp-publisher /usr/local/bin/
```

Check the CLI:

```bash
mcp-publisher --help
```

Authenticate once with GitHub. Ownership uses the `io.github.jacklaw1410/` namespace:

```bash
mcp-publisher login github
```

The command prints a device code. Enter it at the URL it prints. The session is reused by later `publish` and `status` commands.

The npm side uses GitHub Actions trusted publishing. No `NPM_TOKEN` is needed. The setup is in [release.md](release.md#npm-trusted-publishing-setup).

## Release sequence

Run the steps in this order. Do not publish registry metadata before npm serves the matching package version.

### 1. Version bump

Start from a clean `main` that matches `origin/main`:

```bash
git switch main
git pull --ff-only
bun install
bun run release
```

`bun run release` updates `package.json`, `CHANGELOG.md`, and the release commit and tag. The `after:bump` hook runs `scripts/sync-server-json-version.mjs`, which copies the new version into `server.json` and its npm package entry. Review all of it:

```bash
git show --stat HEAD
git show HEAD:server.json
```

The `version` at the top of `server.json` and `packages[0].version` must equal the `package.json` version. The `name` in `server.json` must equal `mcpName` in `package.json`.

Before pushing the tag, check the packed artifact:

```bash
npm pack
tar -tzf opencode-peer-mcp-<version>.tgz | grep -E '^package/(dist/index\.js|package\.json)$'
tar -xzOf opencode-peer-mcp-<version>.tgz package/package.json | jq -r .mcpName
```

The last command must print `io.github.jacklaw1410/opencode-peer-mcp`. Then install the packed artifact in a temporary directory and start it:

```bash
tmp="$(mktemp -d)"
npm install --prefix "$tmp" "./opencode-peer-mcp-<version>.tgz"
printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"smoke-test","version":"1.0.0"}}}' \
  | "$tmp/node_modules/.bin/opencode-peer-mcp"
```

The server responds with an `initialize` result. Without a config file or a running OpenCode server, it also logs a warning and starts with no servers. Both behaviors are expected. Remove the tarball before continuing:

```bash
rm opencode-peer-mcp-<version>.tgz
```

Push the release commit and annotated tag:

```bash
git push --follow-tags
```

### 2. npm publish

The pushed tag starts `.github/workflows/release.yml`. The workflow validates the tag and version, runs the test suite, builds `dist/`, publishes to npm, and creates the GitHub Release.

Watch the run:

```bash
gh run watch
```

After it succeeds, confirm npm serves the package version and the ownership marker:

```bash
npm view "opencode-peer-mcp@<version>" version mcpName --json
```

Both values must match `server.json`. Do not continue if npm does not serve this exact version.

### 3. Registry publish

Validate the metadata:

```bash
mcp-publisher validate server.json
```

Publish it:

```bash
mcp-publisher login github
mcp-publisher publish
```

The registry reads `mcpName` from the published npm package. A missing or stale npm version fails this step. Fix npm first, then publish the registry record.

### 4. Verify through the registry API

Query the registry by the exact server name:

```bash
curl -fsS "https://registry.modelcontextprotocol.io/v0.1/servers?search=io.github.jacklaw1410%2Fopencode-peer-mcp" \
  | jq '.servers[] | {
      name: .server.name,
      version: .server.version,
      status: ._meta["io.modelcontextprotocol.registry/official"].status,
      packages: .server.packages
    }'
```

Check that the result has:

- The exact name `io.github.jacklaw1410/opencode-peer-mcp`.
- The released version.
- Status `active`.
- An npm package entry for `opencode-peer-mcp` at the same version.
- A `stdio` transport.

If the search returns no entry, wait and retry.

## Version rules

- Every registry publication needs a version string that has never been published before.
- Published metadata is immutable. Do not edit or reuse a published version.
- To fix metadata after publication, publish a new version.
- To change only registry metadata, use a prerelease registry version. For example, keep `packages[0].version` at `0.1.0` and set the top-level `version` to `0.1.0-1`. Do not run `bun run release` for this case because no npm release is needed. Validate and publish `server.json` directly.
- A prerelease sorts before the matching final version. The registry does not mark it as latest.
- To retire an old version, mark it deprecated instead of editing it:

  ```bash
  mcp-publisher status --status deprecated \
    --message "Upgrade to <version>" \
    io.github.jacklaw1410/opencode-peer-mcp <old-version>
  ```

- Use `--status deleted` only for a security or safety problem. The record stays in the registry with the new status.

## Troubleshooting

| Symptom                                             | Cause                                                                  | Fix                                                                                   |
| --------------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `Registry validation failed for package`            | npm does not serve `mcpName`, or the version is not published yet.     | Wait for the npm release. Confirm with `npm view`. Publish the registry record again. |
| `You do not have permission to publish this server` | The authenticated GitHub account does not own `io.github.jacklaw1410`. | Run `mcp-publisher login github` with the correct account.                            |
| `Invalid or expired Registry JWT token`             | The login session expired.                                             | Run `mcp-publisher login github` again.                                               |
| npm workflow fails before publish                   | Tests, tag, or version validation failed.                              | Fix the cause and release a new version. Do not move the tag.                         |
| Registry lists an old version                       | The query matched a previous record, or the new publish failed.        | Query by exact name, then inspect the returned version and package entries.           |
