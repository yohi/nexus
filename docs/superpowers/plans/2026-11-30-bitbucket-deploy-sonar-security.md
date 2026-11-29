# Bitbucket Deploy Sonar Security Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Resolve the Sonar lifecycle-script, unlocked-install, and on-demand `npx` findings in the Bitbucket deployment workflow without breaking validation/build behavior.

**Architecture:** Use the root package lock for the project and staged mirror installs, suppress default lifecycle scripts, and explicitly rebuild only required native packages. Keep Claude CLI in a separate workflow-only manifest/lockfile under `.github/` and invoke its local binary.

**Tech Stack:** GitHub Actions YAML, npm, Node.js 24, shell-based project tests.

**Spec:** `docs/superpowers/specs/2026-11-30-bitbucket-deploy-sonar-security-design.md`

## Global Constraints

- Keep the Claude Code CLI at exactly `2.1.197`.
- Keep project installs deterministic by using the committed root `package-lock.json` for repository and staged-mirror installs, and use the dedicated lockfile for CLI installation.
- Do not execute lifecycle scripts for unrelated dependencies.
- Preserve lint, test, standalone build, and strict plugin manifest validation.
- Do not change deployment, Bitbucket authentication, or marketplace behavior.

## Review Focus

- Native packages required by tests or standalone builds must have their install/build scripts run explicitly; verify the allowlist against package metadata and run the relevant build/test checks.
- The staged mirror must contain compatible package and lock files; verify `npm ci` succeeds inside the staged mirror.
- The validator manifest/lockfile live at `.github/claude-code-validator/` in the default-branch checkout; because that checkout is preserved under `.github-scripts/`, install and resolve it from `.github-scripts/.github/claude-code-validator/node_modules` with no `npx` invocation. It must not be added to the staged mirror.
- `npm ci --ignore-scripts` must not be followed by an unrestricted lifecycle rebuild; inspect every rebuilt package name.
- Root and validator npm lockfile metadata must remain synchronized; verify each manifest/lockfile pair independently.

---

### Task 1: Lock and locally invoke the validator

**Files:**
- Create: `.github/claude-code-validator/package.json`
- Create: `.github/claude-code-validator/package-lock.json`
- Modify: `.github/workflows/deploy-plugin-to-bitbucket.yml`

**Interfaces:**
- Produces: exact `@anthropic-ai/claude-code` dependency at `2.1.197` under `.github/claude-code-validator/`, available as that directory's local `claude` executable and absent from the staged mirror.

- [x] **Step 1: Add the exact CLI version to a workflow-only manifest and lockfile**

Create a private manifest and lockfile under `.github/claude-code-validator/` that records `@anthropic-ai/claude-code` exactly at `2.1.197`. Generate the lockfile with lifecycle scripts disabled; do not add the validator to root `package.json` or `package-lock.json`.

- [x] **Step 2: Replace on-demand validation**

In the workflow, install the validator from the default-branch checkout with `npm ci --prefix .github-scripts/.github/claude-code-validator --ignore-scripts --no-audit --no-fund`, explicitly rebuild only `@anthropic-ai/claude-code` in that prefix, and invoke `.github-scripts/.github/claude-code-validator/node_modules/.bin/claude plugin validate ./verify-build --strict`. Configure setup-node's npm cache to include this lockfile under `.github-scripts/`.

- [x] **Step 3: Verify dependency lock consistency**

Run npm's lockfile consistency check in `.github/claude-code-validator` and confirm the root dependency manifests remain unchanged.

### Task 2: Harden both workflow installs

**Files:**
- Modify: `.github/workflows/deploy-plugin-to-bitbucket.yml`

**Interfaces:**
- Consumes: locked root dependencies from Task 1.
- Produces: repeatable project and staged-mirror installs with default lifecycle scripts disabled and an explicit native rebuild allowlist that excludes the workflow-only CLI.

- [x] **Step 1: Confirm lifecycle requirements**

Inspect package metadata for the root's native dependencies and identify the exact packages whose lifecycle scripts are needed for lint/test and standalone build. Include only required native packages; install/rebuild the validator only in its workflow-only prefix.

- [x] **Step 2: Harden root installation**

Change the repository install to `npm ci --ignore-scripts`, then add an explicit `npm rebuild --foreground-scripts <allowlisted-packages...>` command for the native packages confirmed in Step 1.

- [x] **Step 3: Harden staged mirror installation**

Replace `npm install --no-audit --no-fund` with `npm ci --ignore-scripts --no-audit --no-fund`, then run the explicit native rebuild allowlist before `npm run build`. Do not include the validator in the staged mirror or its rebuild list.

- [x] **Step 4: Check the workflow security properties**

Inspect the final workflow and confirm it contains no broad install without `--ignore-scripts`, no unrestricted `npm rebuild`, no `npm install` in the staged directory, and no `npx` validator call.

### Task 3: Verify deployment workflow behavior

**Files:**
- Verify: `.github/workflows/deploy-plugin-to-bitbucket.yml`
- Verify: root and validator manifests/lockfiles
- Verify: `scripts/stage-plugin-dist.sh` output in a temporary directory

- [ ] **Step 1: Run project lint and tests**

Run `npm run lint` and `npm test`. Both must pass.

- [x] **Step 2: Verify staged mirror installation and build**

Stage the plugin into a temporary path, copy it to a separate verification directory, run `npm ci --ignore-scripts` and the explicit native rebuild allowlist there, then run `npm run build`. Confirm `dist/bin/nexus.js` exists.

- [x] **Step 3: Verify manifest validation**

Run `.github-scripts/.github/claude-code-validator/node_modules/.bin/claude plugin validate <staged-mirror> --strict` and confirm it succeeds.

- [x] **Step 4: Report evidence and remaining limitations**

Report exact commands and results. If hosted Sonar is not available locally, state that workflow source changes are prepared to address the reported rules but the hosted analysis must confirm alert closure.
