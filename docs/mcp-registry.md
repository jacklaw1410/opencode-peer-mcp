# MCP Registry

Publishes npm package metadata to the [MCP Registry](https://modelcontextprotocol.io/registry). The MCP Registry stores metadata and points clients at the npm package. It does not host code.

`.github/workflows/release.yml` publishes the MCP Registry record on each `v*` tag through `.github/workflows/mcp-registry.yml`. The same workflow runs manually with a release tag. Use this guide to verify the release, recover a failed publish, or publish a metadata-only update. The release order is version bump, npm publish, MCP Registry publish, verification.

## Setup

The release workflow uses GitHub OIDC and needs no secret. The following setup is only for manual recovery and metadata-only publishes. Install the publisher:

```bash
curl -fsSL "https://github.com/modelcontextprotocol/registry/releases/latest/download/mcp-publisher_$(uname -s | tr '[:upper:]' '[:lower:]')_$(uname -m | sed 's/x86_64/amd64/;s/aarch64/arm64/').tar.gz" | tar xz mcp-publisher
sudo mv mcp-publisher /usr/local/bin/
```

Authenticate once. GitHub login grants the `io.github.jacklaw1410/` namespace.

```bash
mcp-publisher login github
```

The npm side uses trusted publishing and needs no `NPM_TOKEN`. See [release.md](release.md#npm-trusted-publishing-setup).

## Publish

### 1. Version bump

Start from a clean `main` that matches `origin/main`:

```bash
git switch main
git pull --ff-only
bun install
bun run release
```

`bun run release` updates `package.json`, `CHANGELOG.md`, and the release commit and tag. The `after:bump` hook runs `scripts/sync-server-json-version.mjs` and updates `server.json` and its npm package entry.

Check the release:

```bash
git show --stat HEAD
git show HEAD:server.json
```

`server.json` must have the same version as `package.json`, and its `name` must equal `mcpName`. Check the packed artifact before pushing the tag:

```bash
npm pack
tar -tzf opencode-peer-mcp-<version>.tgz | grep -E '^package/(dist/index\.js|package\.json)$'
tar -xzOf opencode-peer-mcp-<version>.tgz package/package.json | jq -r .mcpName
```

The last command must print `io.github.jacklaw1410/opencode-peer-mcp`. Install the packed artifact and start it:

```bash
tmp="$(mktemp -d)"
npm install --prefix "$tmp" ./opencode-peer-mcp-<version>.tgz
printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"smoke-test","version":"1.0.0"}}}' \
  | "$tmp/node_modules/.bin/opencode-peer-mcp"
rm -rf "$tmp" opencode-peer-mcp-<version>.tgz
```

The server returns an `initialize` result. A warning and no servers are expected when no config file or local OpenCode server is available.

Push the release commit and annotated tag:

```bash
git push --follow-tags
```

### 2. npm publish

The tag starts `.github/workflows/release.yml`. The workflow validates the release, runs the test suite, builds `dist/`, publishes to npm, and creates the GitHub Release. The `mcp-registry` job then runs.

```bash
gh run watch
npm view "opencode-peer-mcp@<version>" version mcpName --json
```

Both values must match `server.json`. The npm publish step skips a version that is already published, and the GitHub release step reuses an existing release for the tag.

### 3. Registry publish

The `mcp-registry` job calls `.github/workflows/mcp-registry.yml`. The reusable workflow uses GitHub OIDC and needs no secret. It:

1. Validates the tag, version, annotated tag, and `main` ancestry.
2. Verifies and installs the pinned `mcp-publisher` release.
3. Polls npm for up to 15 minutes until both the version and `mcpName` are available.
4. Skips the publish when the MCP Registry record is already active and matches `server.json`.
5. Validates `server.json`, authenticates with `mcp-publisher login github-oidc`, and publishes when the version is missing.
6. Waits for the active MCP Registry record and checks it against `server.json`.

The MCP Registry reads `mcpName` from the published npm package. A missing npm version fails after 15 minutes with the package, version, and elapsed wait. A mismatched npm version fails immediately.

Run the workflow manually to recover a failed MCP Registry publish without republishing npm or recreating the GitHub release:

```bash
gh workflow run mcp-registry.yml -f tag=v<version>
gh run watch
```

Matching identifiers with different metadata fail the workflow. Published MCP Registry versions are immutable, so publish the corrected metadata under a new version.

### 4. Verify through the MCP Registry API

```bash
curl -fsS "https://registry.modelcontextprotocol.io/v0.1/servers?search=io.github.jacklaw1410%2Fopencode-peer-mcp" \
  | jq '.servers[] | {
      name: .server.name,
      version: .server.version,
      status: ._meta["io.modelcontextprotocol.registry/official"].status,
      packages: .server.packages
    }'
```

Check the exact name, released version, `active` status, npm package version, and `stdio` transport. Wait and retry if the entry is missing.

## Manual MCP Registry publish

Use the workflow dispatch first. It runs the same checks as a tag release, skips a publish when the MCP Registry record is already active, and needs no local publisher install.

```bash
gh workflow run mcp-registry.yml -f tag=v<version>
```

Use a local publish only when GitHub Actions is unavailable or for a metadata-only change. Confirm npm serves the matching package version first.

```bash
mcp-publisher validate server.json
mcp-publisher login github
mcp-publisher publish
```

## Version rules

- Each MCP Registry publication needs a version that has never been published before.
- Published metadata is immutable. Do not edit or reuse a published version.
- For a metadata-only change, use a prerelease MCP Registry version. For example, keep `packages[0].version` at `0.1.0` and set the top-level version to `0.1.0-1`. Use the manual procedure above instead of a full npm release.
- A prerelease sorts before the matching final version and is not marked latest.
- Deprecate old versions instead of editing them:

  ```bash
  mcp-publisher status --status deprecated \
    --message "Upgrade to <version>" \
    io.github.jacklaw1410/opencode-peer-mcp <old-version>
  ```

- Use `--status deleted` only for a security or safety problem. The record stays in the MCP Registry with the new status.

## Troubleshooting

| Symptom                                                | Cause                                                                   | Fix                                                                              |
| ------------------------------------------------------ | ----------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `Registry validation failed for package`               | npm does not serve `mcpName`, or the version is not published yet.      | Wait for npm. Confirm with `npm view`, then rerun the MCP Registry workflow.     |
| `Timed out after ... waiting for ... on npm`           | npm did not publish the version within 15 minutes.                      | Check the npm and release jobs, then rerun the MCP Registry workflow.            |
| `npm release conflict` or `does not match server.json` | An existing npm, GitHub, or MCP Registry record has different metadata. | Do not reuse the version. Fix the metadata and publish a new version.            |
| `You do not have permission to publish this server`    | The GitHub account does not own `io.github.jacklaw1410`.                | Run the workflow from this repository, or log in with the correct account.       |
| `Invalid or expired Registry JWT token`                | The login session expired.                                              | Run `mcp-publisher login github` again.                                          |
| npm workflow fails before publish                      | Tests, tag, or version validation failed.                               | Fix the cause and release a new version. Do not move the tag.                    |
| `mcp-registry` job fails                               | npm propagation, OIDC, or package ownership check failed.               | Confirm with `npm view`, then run `gh workflow run mcp-registry.yml -f tag=...`. |
| Registry lists an old version                          | The query matched an earlier record, or the new publish failed.         | Query by exact name and inspect the version and package entries.                 |
