# Bitbucket Deploy Sonar Security Findings

## Intent

Address Sonar security findings in `.github/workflows/deploy-plugin-to-bitbucket.yml` by preventing arbitrary dependency lifecycle scripts from running during broad installs, making installs reproducible, and removing implicit CLI acquisition.

## Goals

- Use the committed lockfile for both repository and staged-mirror installs.
- Disable lifecycle scripts during clean installs, then explicitly rebuild only dependencies required for native runtime/build behavior.
- Pin Claude Code CLI in a workflow-only package manifest under `.github/` and invoke its installed binary instead of `npx`.
- Preserve the workflow's lint, test, standalone-build, and manifest-validation behavior.

## Non-goals

- Change deployment, Bitbucket authentication, or marketplace behavior.
- Add the workflow-only validator to the staged plugin's package manifest or lockfile.
- Upgrade dependency versions except adding the exact validator version currently invoked by the workflow.

## Constraints and current behavior

- `scripts/stage-plugin-dist.sh` copies both root `package.json` and `package-lock.json` into the staged source mirror, so `npm ci` is supported there.
- The project uses native dependencies (including SQLite, LanceDB, and Tree-sitter), so disabling all lifecycle scripts without a targeted rebuild could break tests or standalone builds.
- The current validator is already version-pinned in the command (`2.1.197`) but is downloaded by `npx` on demand.

## Approaches considered

1. **Lockfile and explicit-script approach (chosen):** use `npm ci --ignore-scripts`, explicitly rebuild the native dependencies needed by the workflow, add the exact Claude Code CLI version to the lockfile, and invoke its local executable. This provides controlled script execution and deterministic installs.
2. **Minimal flags:** add `--ignore-scripts` and related flags to current commands while retaining `npx`. This is smaller, but may break native dependency setup and leaves on-demand package acquisition.
3. **Keep existing commands:** relies on lockfile behavior and a pinned CLI version, but leaves broad lifecycle execution and the `npx` acquisition path that Sonar flagged.

## Design

Update the Bitbucket deployment workflow, a dedicated validator manifest/lockfile under `.github/claude-code-validator/`, and the root dependency manifests/lockfile only as needed to preserve existing project dependencies. Since the workflow checks out the release tag at the workspace root and the current default branch under `.github-scripts/`, install and invoke the validator from `.github-scripts/.github/claude-code-validator/`. Both project installs will use `npm ci --ignore-scripts`; narrowly scoped `npm rebuild` steps will run lifecycle scripts only for native dependencies required by lint/test/build. The validator pins `@anthropic-ai/claude-code` at `2.1.197`. Keeping this tool out of root and staged manifests prevents marketplace users from installing the CI validator.

Verification will cover workflow syntax, dependency-lock consistency, the existing test/lint suite, and the standalone staged build where the local environment permits it.

## Calls left to the implementer

- Confirm the exact native dependency allowlist from package metadata and workflow needs; do not run lifecycle scripts for unrelated dependencies.
- Keep the Claude CLI pinned to the current workflow version.
