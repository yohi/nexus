# Distribution

This document is the canonical human-facing guide for distributing Nexus as the internal Claude Code plugin mirror.

The current distribution path mirrors a released Nexus source snapshot from GitHub to a private Bitbucket Cloud repository and can update the internal plugin marketplace catalog.

## GitHub release preparation

The GitHub release is managed by Release Please (`.github/workflows/release.yml`).
Normal releases follow Conventional Commits. For an intentional product-generation
change without a breaking API change, use an explicit version override rather than
inventing a `BREAKING CHANGE` footer.

Prepare a pull request containing a commit with a `Release-As: <version>` footer
in its commit message. Merge the preparation PR with the footer preserved in the
commit history (for a squash merge, include it in the squash commit message).
The push to `master` runs Release Please, which generates or updates the release PR.
Verify its target version, package metadata, lockfile and changelog before merging
that release PR. Do not merge a superseded release PR with the previous target version.

Merging the generated release PR triggers the existing GitHub Release and GitHub
Packages publication flow. The Bitbucket plugin mirror remains a separate manual
deployment; a release does not authorize that deployment or an Eternal rollout.

## Distribution flow

```text
GitHub Release
  -> Deploy plugin to Bitbucket workflow
  -> validate release source
  -> stage plugin source mirror
  -> validate plugin manifest
  -> force-push Bitbucket mirror main
  -> push release tag when absent
  -> optionally update marketplace catalog
```

The workflow is `.github/workflows/deploy-plugin-to-bitbucket.yml` and is run manually with `workflow_dispatch`.

The workflow uses the latest GitHub Release as its source. If no GitHub Release exists, deployment fails.

## Required repository configuration

### Actions secrets

| Secret | Purpose |
| --- | --- |
| `BITBUCKET_API_TOKEN` | Repository write access for the Bitbucket plugin mirror. |
| `BITBUCKET_MARKETPLACE_TOKEN` | Optional write access used to update the marketplace catalog during deployment. If absent, marketplace update is skipped. |

`BITBUCKET_API_TOKEN` and `BITBUCKET_MARKETPLACE_TOKEN` are separate credentials and should remain separate.

The marketplace update workflow may also use a GitHub `GH_PAT` when it needs to read a private plugin source repository. If that source repository is public, the normal GitHub Actions token can be sufficient.

### Actions variables

The deploy workflow expects repository variables rather than hard-coded repository locations:

- `BITBUCKET_WORKSPACE_NAME`
- `BITBUCKET_PLUGIN_REPOSITORY_NAME`
- `BITBUCKET_MARKETPLACE_REPOSITORY_NAME` when marketplace updates are enabled
- `PLUGIN_NAME`
- `PLUGIN_DESCRIPTION`
- optional embedding build variables:
  - `NEXUS_EMBEDDING_REGION`
  - `NEXUS_EMBEDDING_PROFILE`
  - `NEXUS_EMBEDDING_MODEL`
  - `NEXUS_EMBEDDING_DIMENSIONS`

Do not place Bitbucket tokens or AWS credentials in tracked files.

## Bitbucket repository token

Create a repository access token for the target private Bitbucket repository with repository write permission. Store the token in GitHub Actions as `BITBUCKET_API_TOKEN`.

The workflow uses this token through `GIT_ASKPASS`; it is not embedded in the committed remote URL.

## Marketplace token

When automatic marketplace updates are required, provide `BITBUCKET_MARKETPLACE_TOKEN` with write access to the marketplace catalog repository.

If the token is not configured, the plugin mirror deployment can still succeed; the marketplace catalog update step reports that it was skipped. In that case, run the separate marketplace update workflow after configuring the required credential.

## AWS credentials for package mode

Package mode uses the AWS Bedrock embedding provider. Machines that run the packaged plugin therefore need AWS credentials resolvable by the normal AWS SDK credential chain, for example:

- environment IAM access keys;
- AWS SSO login;
- a named AWS profile;
- an attached IAM role.

See [Embedding configuration](configuration/embedding.md) and [Runtime configuration](configuration/runtime.md) for the current package-mode and Bedrock settings.

## What the deployment workflow verifies

Before pushing the Bitbucket mirror, the workflow:

1. resolves the latest GitHub Release tag;
2. checks whether the same Bitbucket tag already exists;
3. checks out that GitHub Release;
4. checks out helper scripts from the default branch;
5. uses Node.js 24;
6. installs locked dependencies with `npm ci --ignore-scripts` and explicitly rebuilds the required native packages;
7. runs `npm run lint` and `npm run test`;
8. runs `scripts/stage-plugin-dist.sh dist-staging`;
9. copies the staged mirror, uses its lockfile with lifecycle scripts disabled and the same bounded rebuild allowlist, and confirms it builds independently;
10. installs the separately locked CI validator and validates the staged Claude Code plugin manifest using its local executable;
11. pushes the staged source mirror to Bitbucket `main`;
12. pushes the release tag when it is not already present;
13. optionally updates the marketplace catalog.

If Bitbucket is already at the latest release tag, the workflow exits without redeploying.

## Dependency installation and supply-chain boundary

The [deployment workflow](../.github/workflows/deploy-plugin-to-bitbucket.yml) checks out the release tag as the source to lint, test, stage and distribute. It then checks out default-branch helpers separately under .github-scripts (in that order so release checkout cleanup cannot remove the helpers). Product source, its package manifest/lockfile and staging script belong to the release; marketplace update helper and validator installation belong to the default-branch checkout. This is intentionally two identities, not a claim that the release tag pins every CI helper.

Both the release checkout and independent staged-mirror verification use npm ci --ignore-scripts with the committed project lockfile, followed by npm rebuild --foreground-scripts for explicitly listed required native/build dependencies only. This preserves reproducibility and avoids broad automatic dependency lifecycle execution while allowing SQLite, build and parser dependencies to function. The exact allowlist is the workflow's authority; do not replace it with unrestricted rebuild or unlocked npm install. The staged copy is built and its CLI artifact checked before pushing the separate source mirror.

The CI-only Claude Code validator has an independent [manifest](../.github/claude-code-validator/package.json) and [lockfile](../.github/claude-code-validator/package-lock.json) in the helper checkout. Install with npm ci --prefix .github-scripts/.github/claude-code-validator --ignore-scripts --no-audit --no-fund, rebuild only the explicitly named validator dependency, then invoke the installed .bin/claude plugin validate ./verify-build --strict. Do not use on-demand npx acquisition: a version in an npx command alone does not lock the dependency graph. The manifest/lockfile and workflow own exact versions and rebuild selection, not this guide.

The [staging script](../scripts/stage-plugin-dist.sh) copies the release's required source/manifests and Skill; it does not copy .github-scripts, validator manifests, node_modules or CI configuration. Marketplace users therefore do not install the CI validator from the mirror. These measures reduce supply-chain exposure; explicitly rebuilt scripts still execute code and lockfiles do not prove dependencies benign. This describes the manual workflow, not authorization to run it.

## Source mirror contents

The source mirror is intentionally self-contained for plugin setup and rebuilds. It contains the plugin manifest, package metadata/lockfile, TypeScript configuration, source tree, dashboard source needed by the package, plugin setup script, the Claude Code Skill at `skills/code-search/SKILL.md`, and license/notice files. The staging script generates that Skill from the repository's single source of truth at `skills/code-search/SKILL.md`.

Development-only and repository-maintenance material is not part of the plugin source mirror, including CI configuration, tests, local build output, local Nexus state, repository documentation, and agent/specification documents other than the generated `skills/code-search/SKILL.md` plugin Skill.

The exact staging policy is implemented by `scripts/stage-plugin-dist.sh`; treat that script, not a copied file list in this guide, as the machine-executable source of truth.

## Installing from the internal marketplace

The internal marketplace repository references the Bitbucket plugin source. The exact marketplace name and repository are organization configuration rather than hard-coded Nexus documentation.

A typical Claude Code flow is:

```text
/plugin marketplace add git@bitbucket.org:<workspace>/<marketplace-repository>.git
/plugin install <plugin>@<marketplace>
/reload-plugins
```

Use the actual organization-managed marketplace/plugin names.

Because the plugin source mirror is private, the user machine must have Bitbucket Git access. The current marketplace source uses an SSH-style Bitbucket URL, so configure an SSH key/agent and `known_hosts` for `bitbucket.org` before installation.

Node.js 24 or later and the native build toolchain required by dependencies must also be available on the user machine.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| `BITBUCKET_API_TOKEN not set` | Configure the GitHub Actions secret for repository write access. |
| `No releases found` | Create the intended GitHub Release before running deployment. |
| Build fails in the staged mirror | Reproduce the workflow's locked script-disabled install, explicit rebuild allowlist and build from a clean staged copy; inspect the staging script. |
| Plugin does not appear in the marketplace | Confirm the marketplace update credential/configuration and inspect the catalog entry. |
| `terminal prompts disabled` while cloning Bitbucket | Configure non-interactive SSH or credential-helper access for the private repository. |
| Claude Code install cannot clone the source | Verify SSH access to `bitbucket.org` and the marketplace entry's source URL. |

## Related documentation

- [Setup](setup.md)
- [Configuration](configuration.md)
- [Observability](observability/README.md)
- [Current technical specification](../SPEC.md)
