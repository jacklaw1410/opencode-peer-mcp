# Release

Releases are prepared locally with `release-it`, then published by a tag-triggered GitHub Actions workflow.

## Prepare a release

Run:

```bash
bun run release
```

This command:

1. Reads Conventional Commits since the last tag.
2. Recommends the next `MAJOR`/`MINOR`/`PATCH` version.
3. Updates `CHANGELOG.md` and `package.json`.
4. Commits the release notes, changelog, and version bump.
5. Creates an annotated `vX.Y.Z` tag.

It does not push. Review the result, then push the commit and tag:

```bash
git push --follow-tags
```

To set the version explicitly (for example the first release), pass it to the command:

```bash
bun run release 0.1.0
```

Commit messages drive the recommended version: `fix:` → `PATCH`, `feat:` → `MINOR`, `BREAKING CHANGE:` or `!` → `MAJOR`. Docs/test/chore commits do not trigger a release. Use `bun run release:dry` for a dry run.

## Tag workflow

Pushing a `v*` tag starts `.github/workflows/release.yml`:

1. **Validate** the tag format, `package.json` version match, annotated tag, and that the tag commit is on `main`.
2. **Verify** with Bun canary and OpenCode 2.4.2: install, typecheck, lint, format check, unit tests, build, and integration tests.
3. **Publish** `dist/` to npm with trusted publishing. If the exact version already exists on npm, the publish step is skipped.
4. **Create** a GitHub Release using the matching `CHANGELOG.md` section and upload `dist/` assets.

## Configuration

- `.release-it.json`: release preparation. Commits and tags, but does not push, publish npm, or create a GitHub Release.
- `package.json`: `files: ["dist"]`, `license`, `repository`, and `publishConfig.access: public`.
- `.github/workflows/release.yml`: tag verification, npm publish, and GitHub Release.

## npm trusted publishing setup

The release job does not use an `NPM_TOKEN`. It authenticates to npm with OpenID Connect (OIDC) trusted publishing.

On [npmjs.com](https://www.npmjs.com), open the package settings for `opencode-peer-mcp` and add a GitHub Actions trusted publisher:

| Field                | Value               |
| -------------------- | ------------------- |
| Organization or user | `jacklaw1410`       |
| Repository           | `opencode-peer-mcp` |
| Workflow filename    | `release.yml`       |
| Allowed action       | `npm publish`       |

The workflow must run on GitHub-hosted runners. The release job grants `id-token: write`, which npm exchanges for a short-lived publish token. npm also generates provenance automatically for this public package.

npm requires npm CLI 11.5.1+ and Node 22.14.0+. The workflow uses Node 24 and `actions/setup-node@v7` without `registry-url`.

## Rules

- Do not hand-edit `CHANGELOG.md` version sections or `package.json` version; `bun run release` owns both.
- Do not retag or modify a published version. Use a new version instead.
- The tag must be annotated and point at a commit on `main`.

## Bootstrap release

If version `0.1.0` was published manually before trusted publishing was configured, the tag workflow is still safe: it detects the existing npm version and skips the publish step. The GitHub Release is still created.
