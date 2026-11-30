# Release

Releases are automated with [semantic-release](https://semantic-release.gitbook.io/semantic-release/) on every push to `main`. Conventional Commits determine the next version, generate release notes and `CHANGELOG.md`, publish the package to npm, and create a GitHub Release.

## Process

1. Changes land on `main` through PRs using Conventional Commits.
2. The release workflow runs a `verify` job: checkout, Bun canary, OpenCode 2.4.2, install, typecheck, lint, format check, unit tests, build, integration tests, and artifact upload.
3. The `release` job checks out with write access, installs dependencies, downloads `dist/`, and runs `npx semantic-release`.
4. semantic-release:
   - analyses commits since the last release;
   - determines the next `MAJOR`/`MINOR`/`PATCH` version;
   - updates `CHANGELOG.md` and `package.json`;
   - publishes `dist/` to npm using trusted publishing;
   - creates the GitHub Release with generated notes;
   - commits the version bump and changelog with `[skip ci]`.

Commit messages drive versioning: `fix:` → `PATCH`, `feat:` → `MINOR`, `BREAKING CHANGE:` or `!` → `MAJOR`. Docs/test/chore commits do not trigger a release.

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

npm requires npm CLI 11.5.1+ and Node 22.14.0+. The workflow uses Node 24 and `actions/setup-node@v7` without `registry-url`; semantic-release handles npm authentication.

## Configuration

- `.releaserc.json`: branch `main` and plugin chain (`commit-analyzer`, `release-notes-generator`, `changelog`, `npm`, `git`, `github`).
- `package.json`: `files: ["dist"]`, `license`, `repository`, and `publishConfig.access: public`.
- `.github/workflows/release.yml`: verify and release jobs described above.

## Repository permissions

`GITHUB_TOKEN` is provided automatically. The release job needs `contents: write` to push the release commit and create the GitHub Release, plus `issues: write` and `pull-requests: write` for semantic-release comments. No npm secret is required.

No manual tagging is required. Do not hand-edit `CHANGELOG.md` version sections or `package.json` version for a release; semantic-release owns both.
