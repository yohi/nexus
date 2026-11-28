# CIを約3分で完了させる Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** すべてのPRテストと品質チェックを維持したまま、GitHub ActionsのRunner開始から必須チェック完了までを約3分に近づける。

**Architecture:** CIでのみVitest coverageを無効化し、通常のVitestテストを4つのshardへ分割する。品質チェック、4 shard、E2Eは並行実行し、既存の必須チェック名 `build-and-test (24.x)` を全結果の集約ゲートとして保つ。shard / E2Eの依存インストールは共通composite actionで制限し、install scriptを抑止した後、lockfileで確認済みのネイティブ依存だけを再ビルドする。

**Tech Stack:** GitHub Actions YAML, Node.js 24, npm 11, Vitest 3.2.7, TypeScript

**Spec:** `docs/superpowers/specs/2026-11-29-ci-three-minute-design.md`

## Global Constraints

- GitHub Actionsの必須チェックを、Runner開始後おおむね3分で完了させる。GitHubのRunner割り当て待ちは制御できないため、目標時間には含めない。
- 全unit / integration / E2Eテスト、lint、build、license check、production audit、performance smoke、およびSonarCloud / Semgrepのチェックは維持する。テストを夜間実行へ移したり、PRから除外したりしない。
- coverage計測だけCI実行時に無効化し、ローカル実行では現在どおり有効にする。
- 既存の必須チェック名 `build-and-test (24.x)` は集約ゲートとして維持し、品質レーン、4 shard、E2Eの各結果がすべて成功した場合に限り成功させる。
- shardとE2Eの依存関係インストールでは、install時スクリプトを無効化し、テストに必要なlockfile記載済みのネイティブ依存だけを明示的に再ビルドする。
- GitHubのqueue待ち、外部サービスの遅延、Runner性能差により、毎回3分以内を保証するものではない。

## Review Focus

- `CI=true` のRunnerだけcoverageが無効になり、ローカルのcoverage既定値が維持されること — Task 1でCI / 非CIのVitest起動を確認する。
- shard実行からE2Eとdashboard CLI統合テストを除外し、それらを別ジョブで実行してテスト漏れを防ぐこと — Task 3で全shard、dashboard CLI、E2Eを個別に成功させる。
- shardの実行時間が均等でない場合に最長shardが3分目標を超えること — Task 4で各shardの所要時間を確認する。
- install script抑止後も必要なnative bindingsが使えること — Task 2で依存再ビルドと実際のtest / buildを確認する。
- shard、品質レーン、E2Eのいずれかが失敗またはskipなら既存の必須チェックも失敗すること — Task 4で集約ゲートの成功・失敗条件を確認する。

---

### Task 1: CI限定でVitest coverageを無効化

**Files:**
- Modify: `vitest.config.ts`

**Interfaces:**
- Consumes: GitHub Actionsが設定する `process.env.CI`
- Produces: CIでは `test.coverage.enabled === false`、通常のローカル実行では `true`

- [x] **Step 1: 非CI実行で既存coverage動作を確認する**

Run: `env -u CI npx vitest run tests/unit/bin/serve.test.ts`
Expected: テストが成功し、Vitest出力に `Coverage enabled with v8` が含まれる。

- [x] **Step 2: CI環境を模した実行で現状のcoverage動作を確認する**

Run: `CI=true npx vitest run tests/unit/bin/serve.test.ts`
Expected before change: `Coverage enabled with v8` が出力される。

- [x] **Step 3: `vitest.config.ts` のcoverage設定を環境条件付きにする**

`coverage.enabled` を `process.env.CI !== 'true'` にし、coverage reporter設定は変更しない。

- [x] **Step 4: CI / 非CIの両方でcoverage設定を検証する**

Run the two commands from Steps 1 and 2.
Expected: 非CIではcoverage有効、`CI=true` ではcoverage無効。どちらのテスト実行も成功する。

---

### Task 2: shard / E2E用の依存セットアップを共通化

**Files:**
- Create: `.github/actions/setup-nexus-ci/action.yml`
- Modify: `.github/workflows/ci.yml`

**Interfaces:**
- Consumes: 呼び出し元が設定したNode.js 24、repository rootでの実行環境、`package-lock.json`
- Produces: `npm ci --ignore-scripts` 後、下記allowlistのnative dependenciesを再ビルドした `node_modules` と、利用可能なripgrep

- [x] **Step 1: allowlistがpackage lockに存在することを確認する**

Run:
```bash
node -e 'const p=require("./package-lock.json"); const names=["better-sqlite3","esbuild","tree-sitter","tree-sitter-c","tree-sitter-c-sharp","tree-sitter-cpp","tree-sitter-go","tree-sitter-java","tree-sitter-python","tree-sitter-rust"]; for (const n of names) if (!p.packages[`node_modules/${n}`]?.hasInstallScript) throw Error(`${n} missing install script`); console.log("native install allowlist verified")'
```
Expected: `native install allowlist verified`

- [x] **Step 2: composite actionを追加する**

`npm ci --ignore-scripts` の後に `npm rebuild` で `better-sqlite3`、`esbuild`、`tree-sitter`、`tree-sitter-c`、`tree-sitter-c-sharp`、`tree-sitter-cpp`、`tree-sitter-go`、`tree-sitter-java`、`tree-sitter-python`、`tree-sitter-rust` だけを再ビルドする。ripgrepが未導入の場合だけaptでインストールし、最後に `rg --version` を実行する。各composite stepには `shell: bash` を指定する。

- [x] **Step 3: composite actionを静的検証する**

Run: `actionlint .github/workflows/ci.yml` and `ruby -e 'require "yaml"; YAML.load_file(".github/actions/setup-nexus-ci/action.yml")'`
Expected: diagnosticsなし、exit code 0。actionlintはworkflow検証用でcomposite action metadataは対象外のため、後者でYAML構文を検証する。

- [ ] **Step 4: install / native rebuildの組み合わせを一時checkoutで検証する**

Run: clean checkout内で次を実行する。
```bash
npm ci --ignore-scripts
npm rebuild better-sqlite3 esbuild tree-sitter tree-sitter-c tree-sitter-c-sharp tree-sitter-cpp tree-sitter-go tree-sitter-java tree-sitter-python tree-sitter-rust
npm run build
```
Expected: install、rebuild、buildがすべてexit code 0。元の作業ツリーの `node_modules` は変更しない。

---

### Task 3: 通常Vitest用shard scriptを追加

**Files:**
- Modify: `package.json`

**Interfaces:**
- Consumes: npmから渡されるVitest CLI options（`npm run test:ci:shard -- --shard=1/4`）
- Produces: `tests/e2e/**/*.test.ts` および `packages/dashboard/tests/integration/cli.test.ts` を除外し、coverageなしでVitest shardを実行する `test:ci:shard` script

- [x] **Step 1: 未定義scriptの失敗を確認する**

Run: `npm run test:ci:shard -- --shard=1/4`
Expected before change: npmが `Missing script: "test:ci:shard"` で失敗する。

- [x] **Step 2: package scriptを追加する**

`vitest run --exclude "tests/e2e/**/*.test.ts" --exclude packages/dashboard/tests/integration/cli.test.ts --coverage.enabled=false` を `test:ci:shard` として定義する。空shardを成功扱いしないため `--passWithNoTests` は付けず、`--shard` は呼び出し側から渡す。

- [x] **Step 3: 4 shardを個別に実行する**

Run: `npm run test:ci:shard -- --shard=1/4` から `4/4` までをそれぞれ実行する。
Expected: 各shardがexit code 0で完了し、coverage計測を開始しない。テスト収集結果を確認し、4 shard全体で通常Vitest suiteをカバーする。

---

### Task 4: workflowを並列レーンと集約ゲートに分割

**Files:**
- Modify: `.github/workflows/ci.yml`

**Interfaces:**
- Consumes: Task 2の `./.github/actions/setup-nexus-ci`、Task 3の `npm run test:ci:shard`、既存のNode.js 24 matrix
- Produces:
  - `quality-checks`: audit、lint、license、build、dashboard CLI / shell tests、performance smoke
  - `test-shards`: 1/4から4/4のVitest matrix
  - `e2e`: 既存E2E suite。Task 2のcomposite actionを使う
  - `build-and-test (24.x)`: 上記3 jobすべてが成功した時だけ成功する既存のrequired-check context

- [x] **Step 1: 現状のjob check名とstep一覧を基準として記録する**

Run: `gh pr checks 378` と `gh api repos/yohi/nexus/actions/runs/46181151814/jobs`
Expected: 既存のrequired check contextが `build-and-test (24.x)` であることを確認する。

- [x] **Step 2: 現在のbuild-and-testの静的・配布検証を `quality-checks` に分ける**

audit、lint、performance lint、license check、build、performance smoke、artifact uploadを維持する。`npm test` の代わりにbuild後のdashboard CLI統合テストと2つのshell testsを実行する。

- [x] **Step 3: 4つのVitest shard jobを並列追加する**

`test-shards` のmatrixにshard番号 `1, 2, 3, 4` を設定し、各jobでNode.js 24、npm cache、Task 2 composite actionを使う。実行コマンドは `npm run test:ci:shard -- --shard=${{ matrix.shard }}/4` とする。

- [x] **Step 4: E2Eを共通セットアップに切り替える**

`e2e` jobでTask 2 composite actionを使用し、既存の `npm run test:e2e` は維持する。coverageはCI設定で無効になる。ripgrepがRunnerに既にある場合にapt installを実行しないことを確認する。

- [x] **Step 5: 元の必須check contextを集約ゲートとして維持する**

job id `build-and-test` とmatrix `node-version: [24.x]` を残し、`quality-checks`、`test-shards`、`e2e` に `needs` で依存させる。`if: always()` で実行し、3つの `needs.*.result` がすべて `success` の場合だけ成功させる。いずれかが `failure` / `cancelled` / `skipped` なら失敗させる。

- [x] **Step 6: workflow全体を検証する**

Run: `actionlint .github/workflows/ci.yml`、composite action YAML parse、`git diff --check`。
Expected: すべてexit code 0。既存の `build-and-test (24.x)` 名が変わっていない。

---

### Task 5: PR上で全suiteと所要時間を検証

**Files:**
- Test: `.github/workflows/ci.yml`, `.github/actions/setup-nexus-ci/action.yml`, `package.json`, `vitest.config.ts`

**Interfaces:**
- Consumes: Task 4の各jobおよびmatrix結果
- Produces: 全チェック結果とjobごとの実測時間

- [x] **Step 1: 最終差分とローカル静的検証を行う**

Run: `git diff --check`、`actionlint .github/workflows/ci.yml`、composite action YAML parse。
Expected: diagnosticsなし、exit code 0。

- [ ] **Step 2: PR branchへpushして全チェック完了を待つ**

Run: `git push`、続けて `gh pr checks <PR番号> --watch --interval 30`。
Expected: `quality-checks`、4つの `test-shards`、`e2e`、SonarCloud、Semgrepがすべて成功。`build-and-test (24.x)` も成功し、matrixの失敗を集約している。

- [ ] **Step 3: 経過時間を評価する**

Run: `gh api repos/yohi/nexus/actions/runs/<run-id>/jobs`。
Expected: queue待ちを除く最長必須jobが約3分に近づく。目標超過時は失敗・省略なしで、最長jobのstep timingを基に次の変更を提案する。

---

## Execution Notes

- 4 shardsと並行E2EでRunner利用分数が増える点をPR説明に記載する。
- unit / integrationのテストケースは削除しない。dashboard CLI、shell、E2Eは専用jobで引き続き実行する。
- 失敗時は集約ゲートを先に弱めず、失敗した具体的job / testを修正する。
