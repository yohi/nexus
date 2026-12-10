# Embedding Autotune（実験的）

[English](autotune.md)

> [!NOTE]
> この文書は [English version](autotune.md) の日本語訳です。内容に差異がある場合は英語版を正とします。

`nexus autotune` はローカルOllamaのCPU推論を合成入力で測り、現行モデルを変えずにThreadsの候補を提示します。実行時にモデルのロードやCPU・メモリ負荷が発生します。通常のNexus起動時には実行されません。既存のIndexやEmbedding Cacheは開かず、設定ファイルは読み取りますが、変更・保存しません。

## 対応環境と準備

MVPは**利用者が管理する信頼されたローカルOllamaのCPU-only推論**を対象とします。`--trust-local-ollama` は、接続先が信頼でき、モデルがローカルにあり、Cloud機能を無効にするなど外部転送されない環境で、CPU・メモリ負荷とモデルロードを許可するという利用者の宣言です。宣言なしでは推論しません。この宣言は独立した安全性の証明ではありません。

AutotuneはLoopbackへの直接HTTP接続だけを使用し、環境ProxyやRedirectを使用しません。`/api/tags` でモデルの存在と取得可能なremote情報を確認し、Cloudモデルを拒否します。モデルは自動pullしません。GPU使用が観測された場合は停止します。CPU/GPU利用が確認できない場合はUNKNOWNを出力し、利用者の宣言には依存しますが、宣言を観測結果とは扱いません。リモートOllama、OpenAI互換、Bedrockは対象外です。

Ollama公式FAQの [Cloud機能の無効化](https://github.com/ollama/ollama/blob/main/docs/faq.mdx#how-do-i-disable-ollama-cloud-features) に従い、利用者がサービス側で `OLLAMA_NO_CLOUD=1` を設定するか、`~/.ollama/server.json` に `{"disable_ollama_cloud": true}` を設定し、Ollamaを再起動してください。詳細は[認証資料](https://github.com/ollama/ollama/blob/main/docs/api/authentication.mdx)も参照してください。Autotuneは設定変更や再起動を行わず、Cloud無効化、サーバーの本人性、サーバーからの外部通信を独立検証しません。悪意あるローカルサービス、管理者、Listener差し替えへの完全な対抗は脅威モデル外です。

設定は通常のNexusと同じ設定ファイル・環境変数の優先順位で解決します。サーバー側のCPU affinity、cgroup、メモリ制限は不明として扱います。クライアント側の値だけではOllamaの安全性や最適性を保証できません。

対象Project Rootは `--project-root <path>`、`NEXUS_PROJECT_ROOT`、カレントディレクトリの順に選択します。相対パスはカレントディレクトリから解決します。

## 実行

```bash
nexus autotune --trust-local-ollama
nexus autotune --trust-local-ollama --profile eco
nexus autotune --trust-local-ollama --profile balanced --format json > autotune.json
nexus autotune --trust-local-ollama --profile fast --tune-batch --max-seconds 300
nexus autotune --trust-local-ollama --format shell
```

`eco`、`balanced`、`fast` は、検出されたクライアントCPU制約のそれぞれ25%、50%、100%をThreads候補の目安とします。いずれも使用率を強制する保証ではありません。既存の上限16を超えるThreadsは測定しません。`--tune-batch` は追加負荷があるため明示時のみ実行します。`--max-seconds` は1～3600秒、既定300秒です。

推薦が得られた場合、`--format shell` は適用候補の `export` 文を標準出力に出します。内容を確認してから、必要なものを利用するシェルで手動実行してください。推奨不能時は値を出力しません。自動適用機能はありません。

```bash
nexus autotune --trust-local-ollama --format shell > /tmp/nexus-autotune.env
cat /tmp/nexus-autotune.env
# 内容を確認した後、必要に応じて手動で実行する
```

## 測定と判断

実リポジトリではなく決定論的な合成コード32件を使用し、候補ごとにウォームアップ後3回測定します。入力の自動切り詰めは無効です。全体のDeadline、リクエストTimeout、同時数、入力数とサイズ、レスポンスサイズを制限します。Nexus共通のOllama Global Lockを取得できなければ回避しません。クライアントがキャンセルしてもOllama側の推論停止は保証されません。

失敗、未完了、不正なVectorや次元、ばらつきが大きい条件は推薦に使いません。中央値のスループットが最速の95%以上の条件では、同等なら現行値、それ以外では小さいリソースを優先します。この5%は運用ポリシーであり、統計的有意性を意味しません。高いCPU・メモリ・I/O pressureの観測時は停止します。測定は合成ワークロードの短期結果であり、実Indexing性能や検索品質を保証しません。

モデル、Dimensions、Chunk Size、Chunk Concurrency、Batch Window、Storage、Vector Store、LSPは最適化・変更しません。Threadsは既存のEmbedding Cache Identityに含まれるため、変更後は互換キーが変わりCache missが発生し得ます。Cache Identityの契約は変更しません。

## JSON Schema version 1

`--format json` は標準出力にJSONオブジェクト1件だけを出します。`schema_version`、`nexus_version`、`result`、`profile`、`trust`、`hardware`、`execution_constraints`、`current_config`、`benchmark_policy`、`benchmark_results`、`recommendation`、`decision_reasons`、`expected_effect`、`limitations`、`warnings`、`applied` を含みます。`trust.owner_attested` は利用者の宣言であり、`server_identity` と `server_egress` は `NOT_INDEPENDENTLY_VERIFIED` です。未確認のOllama側制約は `UNKNOWN`、推奨不能時の `recommendation` は `null` です。`benchmark_results` には条件、各測定秒数、中央値、最小値、最大値、inputs/sec、変動を記録します。認証情報や入力本文は含めません。`applied` は常に `false` です。

結果は `RECOMMENDED`、`KEEP_CURRENT`、`INSUFFICIENT_EVIDENCE`、`UNSUPPORTED_ENVIRONMENT`、`HOST_BUSY_STOP`、`BUDGET_EXHAUSTED`、`BENCHMARK_FAILED` に区別します。

## LLMによる追加分析

推奨値の決定にLLMは不要です。JSONを外部サービスに渡す前にモデル名やハードウェア情報の共有可否を確認してください。必要ならJSONを添付して次のように依頼できます。

> このAutotune JSONを分析し、result、測定回数、中央値とばらつき、実行制約のUNKNOWN、Cache Identityへの影響を説明してください。未測定の性能や統計的有意性を推測せず、設定適用前に確認すべき点を列挙してください。
