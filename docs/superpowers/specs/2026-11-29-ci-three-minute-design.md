# CIを約3分で完了させる設計

## 目的

GitHub Actionsの必須チェックを、Runner開始後おおむね3分で完了させる。GitHubのRunner割り当て待ちは制御できないため、目標時間には含めない。

## 現状と目標

- CIの最新実測は `build-and-test` が約5分39秒、E2Eが約3分23秒。各ジョブは並列実行されている。
- `build-and-test` の大部分をテスト実行が占める。実行ごとの揺れがあり、報告された `Run tests` は約3分40秒、別のActionsログでは約4分8秒だった。
- Vitestのcoverageは常時有効だが、CIはcoverageレポートを保存・公開していない。
- 全unit / integration / E2Eテスト、lint、build、license check、production audit、performance smoke、およびSonarCloud / Semgrepのチェックは維持する。テストを夜間実行へ移したり、PRから除外したりしない。
- coverage計測だけCI実行時に無効化し、ローカル実行では現在どおり有効にする。

## 採用する方針

Vitest 3.2系の `--shard=<index>/<count>` を使い、通常のVitestテストを4つの独立したRunnerへ分散する。各shardはE2Eと、ビルド済み `dist` を必要とするdashboard CLI統合テストを除外する。

品質レーンには、現在のaudit、lint、performance lint、license check、build、dashboard CLI / shell tests、performance smokeを残す。E2Eジョブは独立して維持する。coverage無効化はCI環境に限定し、すべてのVitest実行に一貫して適用する。

既存の必須チェック名 `build-and-test (24.x)` は集約ゲートとして維持し、品質レーン、4 shard、E2Eの各結果がすべて成功した場合に限り成功させる。これにより、新設するshardの失敗を含めて既存の必須チェックでマージを防げる。

shardとE2Eの依存関係インストールでは、SonarCloudの指摘に合わせてinstall時スクリプトを無効化し、テストに必要なlockfile記載済みのネイティブ依存だけを明示的に再ビルドする。ripgrepはRunnerに存在しない場合のみインストールする。

## 期待効果とトレードオフ

- 通常テストの単一ジョブでの実行時間を短縮し、品質レーンと各test shardを約3分以内に近づける。
- coverage計測と不要なripgrep再インストールを省き、E2Eレーンも約3分を目指す。
- 4 shard間でテストファイルの実行時間に偏りがあれば最長shardが律速になるため、実測に基づいてshard数を調整する。
- Runner数と `npm ci` の回数が増えるため、CIの合計実行分数は増加しうる。目標は経過時間の短縮であり、利用分数の最小化ではない。
- GitHubのqueue待ち、外部サービスの遅延、Runner性能差により、毎回3分以内を保証するものではない。

## 非目標

- テストケース、静的解析、production audit、performance smokeの削除・弱体化。
- ローカル開発時のcoverage設定変更。
- アプリケーションコードやテストの振る舞い変更。

## 検証

- 4つすべてのshardが成功し、除外したテストがdashboard CLI / E2Eの各ジョブで実行されることを確認する。
- lint、build、license check、production audit、performance smoke、SonarCloud、Semgrepの既存チェックが引き続き実行・成功することを確認する。
- GitHub Actionsで各必須ジョブの経過時間を記録し、最長ジョブが約3分に近づくかを確認する。初回の結果だけで断定せず、実行時間の変動も見る。
